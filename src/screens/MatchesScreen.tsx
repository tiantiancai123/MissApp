import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Image } from 'expo-image';
import { supabase } from '../lib/supabase';
import {
  loadMyMatches, loadMessages, sendMessage, markMatchRead, loadMatchTimeline,
  deleteMatch, type Match, type Message,
} from '../lib/matchApi';
import { UserProfileScreen } from './UserProfileScreen';

const C = { bg: '#FFF1F5', card: '#fff', primary: '#DB2777', text: '#1C1917', muted: '#8B6B78', border: '#FBCFE8', inputBg: '#FFF5F9' };

type Props = {
  userId: string;
  onBack: () => void;
  /** 从外部打开某个特定 match（可选） */
  initialMatchId?: string | null;
  /** 当未读总数变化时上报给父层（让首页红点实时刷新） */
  onUnreadChange?: (total: number) => void;
};

type TimelineRow = { place_name: string; lat: number; lng: number; my_at: string; their_at: string };

export function MatchesScreen({ userId, onBack, initialMatchId, onUnreadChange }: Props) {
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'received' | 'initiated'>('received');

  const [activeMatch, setActiveMatch] = useState<Match | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [timeline, setTimeline] = useState<TimelineRow[]>([]);
  const [showTimeline, setShowTimeline] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const flatRef = useRef<FlatList>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  const loadMatches = useCallback(async () => {
    const { matches: list } = await loadMyMatches(supabase, userId);
    setMatches(list);
    return list;
  }, [userId]);

  // 只要本地 matches 变了，就把未读总数冒给父层
  useEffect(() => {
    if (!onUnreadChange) return;
    const total = matches.reduce((s, m) => s + m.unread, 0);
    onUnreadChange(total);
  }, [matches, onUnreadChange]);

  useEffect(() => {
    loadMatches().then(async (list) => {
      setLoading(false);
      if (initialMatchId) {
        const target = list.find((m) => m.id === initialMatchId);
        if (target) await openChat(target);
      }
    });
  }, [loadMatches, initialMatchId]);

  async function openChat(match: Match) {
    setActiveMatch(match);
    setMsgLoading(true);
    const { messages: list } = await loadMessages(supabase, match.id);
    setMessages(list);
    setMsgLoading(false);

    // 标记已读
    await markMatchRead(supabase, match.id, userId);
    setMatches((prev) => prev.map((m) => m.id === match.id ? { ...m, unread: 0 } : m));

    // 加载 timeline
    loadMatchTimeline(supabase, match).then(setTimeline);

    // Realtime 订阅
    const ch = supabase
      .channel(`match-${match.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `match_id=eq.${match.id}` },
        async () => {
          const { messages: updated } = await loadMessages(supabase, match.id);
          setMessages(updated);
          // 如果是别人发的，标记已读
          await markMatchRead(supabase, match.id, userId);
          setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
        },
      )
      .subscribe();
    channelRef.current = ch;
  }

  function closeChat() {
    if (channelRef.current) {
      channelRef.current.unsubscribe();
      channelRef.current = null;
    }
    setActiveMatch(null);
    setMessages([]);
    setTimeline([]);
    setShowTimeline(false);
    // 回到列表时重新加载（刷新未读数）
    loadMatches();
  }

  function onDeleteMatch(match: Match) {
    const name = match.other_profile?.user_name || '这位用户';
    Alert.alert(
      '删除匹配？',
      `确认删除与 ${name} 的匹配吗？聊天记录也会一起删除。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: async () => {
            // 本地乐观删除
            setMatches((prev) => prev.filter((m) => m.id !== match.id));
            const { error } = await deleteMatch(supabase, match.id);
            if (error) {
              Alert.alert('删除失败', error.message);
              // 失败再拉回
              await loadMatches();
            }
          },
        },
      ],
    );
  }

  async function onSend() {
    if (!activeMatch || !input.trim()) return;
    setSending(true);
    const body = input;
    setInput('');
    await sendMessage(supabase, activeMatch.id, userId, body);
    setSending(false);
    // 乐观更新：本地先加一条
    const { messages: updated } = await loadMessages(supabase, activeMatch.id);
    setMessages(updated);
    setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
  }

  // 看对方主页
  if (viewingProfileId) {
    return <UserProfileScreen userId={viewingProfileId} currentUserId={userId} onBack={() => setViewingProfileId(null)} />;
  }

  // 聊天界面
  if (activeMatch) {
    const other = activeMatch.other_profile;
    return (
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
        <View style={styles.topBar}>
          <Pressable onPress={closeChat} hitSlop={8} style={({ pressed }) => [pressed && styles.pressed]}>
            <Text style={styles.backText}>‹ 返回</Text>
          </Pressable>
          <Pressable
            onPress={() => setViewingProfileId(activeMatch.other_user_id)}
            style={styles.chatHeaderInner}
          >
            {other?.avatar_url
              ? <Image source={{ uri: other.avatar_url }} style={styles.chatHeaderAvatar} />
              : <View style={styles.chatHeaderAvatarPlaceholder}>
                  <Text style={styles.chatHeaderAvatarText}>
                    {(other?.user_name || '?').slice(0, 1).toUpperCase()}
                  </Text>
                </View>}
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{other?.user_name || '用户'}</Text>
              <Text style={styles.dateText}>在 {activeMatch.match_date} 去过相同地方 🌸</Text>
            </View>
          </Pressable>
          <Pressable onPress={() => setShowTimeline((v) => !v)} hitSlop={8} style={({ pressed }) => [pressed && styles.pressed]}>
            <Text style={styles.headerActionText}>{showTimeline ? '收起' : '共同足迹'}</Text>
          </Pressable>
        </View>

        {showTimeline && (
          <View style={styles.timelineBox}>
            <Text style={styles.timelineTitle}>📍 你们都去过的地方（近 7 天）</Text>
            <ScrollView style={{ maxHeight: 160 }}>
              {timeline.length === 0 ? (
                <Text style={styles.timelineEmpty}>暂无共同足迹</Text>
              ) : timeline.map((t, i) => (
                <View key={i} style={styles.timelineRow}>
                  <Text style={styles.timelinePlace}>{t.place_name}</Text>
                  <Text style={styles.timelineTime}>
                    你 {new Date(t.my_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    {'  ·  '}
                    TA {new Date(t.their_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {msgLoading ? (
          <View style={styles.center}><ActivityIndicator color={C.primary} /></View>
        ) : (
          <FlatList
            ref={flatRef}
            data={messages}
            keyExtractor={(m) => m.id}
            contentContainerStyle={styles.msgList}
            onContentSizeChange={() => flatRef.current?.scrollToEnd()}
            ListEmptyComponent={
              <View style={styles.emptyChat}>
                <Text style={styles.emptyChatTitle}>今天你们去过同样的地方 ✨</Text>
                <Text style={styles.emptyChatSub}>打个招呼吧～</Text>
                <View style={{ height: 16 }} />
                {['原来你也喜欢这家店', '今天好巧呀', '你常来这里吗？'].map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => setInput(t)}
                    style={({ pressed }) => [styles.quickReply, pressed && styles.pressed]}
                  >
                    <Text style={styles.quickReplyText}>{t}</Text>
                  </Pressable>
                ))}
              </View>
            }
            renderItem={({ item }) => {
              const isMine = item.sender_id === userId;
              const avatar = item.sender_avatar
                ? <Image source={{ uri: item.sender_avatar }} style={styles.msgAvatar} />
                : <View style={styles.msgAvatarPlaceholder}>
                    <Text style={styles.msgAvatarText}>
                      {(item.sender_name || '?').slice(0, 1).toUpperCase()}
                    </Text>
                  </View>;
              return (
                <View style={[styles.msgRow, isMine && styles.msgRowMine]}>
                  {!isMine && (
                    <Pressable onPress={() => setViewingProfileId(item.sender_id)}>{avatar}</Pressable>
                  )}
                  <View style={[styles.bubbleWrap, isMine && styles.bubbleWrapMine]}>
                    <View style={[styles.bubble, isMine && styles.bubbleMine]}>
                      <Text style={[styles.bubbleText, isMine && styles.bubbleTextMine]}>{item.body}</Text>
                    </View>
                    <Text style={styles.bubbleTime}>
                      {new Date(item.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                  {isMine && avatar}
                </View>
              );
            }}
          />
        )}

        <View style={styles.inputBar}>
          <TextInput
            style={styles.msgInput}
            placeholder="说点什么…"
            placeholderTextColor={C.muted}
            value={input}
            onChangeText={setInput}
            onSubmitEditing={onSend}
            returnKeyType="send"
          />
          <Pressable onPress={onSend} disabled={sending} style={({ pressed }) => [styles.sendBtn, pressed && styles.pressed]}>
            {sending ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.sendBtnText}>发送</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    );
  }

  // 匹配列表界面
  const filtered = matches.filter((m) => m.direction === tab);
  const receivedUnread = matches.filter((m) => m.direction === 'received').reduce((s, m) => s + m.unread, 0);
  const initiatedUnread = matches.filter((m) => m.direction === 'initiated').reduce((s, m) => s + m.unread, 0);

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} hitSlop={8} style={({ pressed }) => [pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <Text style={styles.title}>心动匹配</Text>
        <View style={{ width: 50 }} />
      </View>

      {/* Tabs */}
      <View style={styles.tabBar}>
        <Pressable onPress={() => setTab('received')} style={[styles.tab, tab === 'received' && styles.tabActive]}>
          <Text style={[styles.tabText, tab === 'received' && styles.tabTextActive]}>匹配到我的</Text>
          {receivedUnread > 0 && <View style={styles.tabDot}><Text style={styles.tabDotText}>{receivedUnread}</Text></View>}
        </Pressable>
        <Pressable onPress={() => setTab('initiated')} style={[styles.tab, tab === 'initiated' && styles.tabActive]}>
          <Text style={[styles.tabText, tab === 'initiated' && styles.tabTextActive]}>被我匹配的</Text>
          {initiatedUnread > 0 && <View style={styles.tabDot}><Text style={styles.tabDotText}>{initiatedUnread}</Text></View>}
        </Pressable>
      </View>

      {loading ? (
        <View style={{ padding: 16, gap: 12 }}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.matchCard, styles.skeletonCard]}>
              <View style={styles.skeletonAvatar} />
              <View style={{ flex: 1, gap: 8 }}>
                <View style={[styles.skeletonLine, { width: '40%' }]} />
                <View style={[styles.skeletonLine, { width: '70%', height: 10 }]} />
              </View>
            </View>
          ))}
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.center}>
          <Text style={{ fontSize: 32, marginBottom: 16 }}>🌸</Text>
          <Text style={styles.emptyTitle}>
            {tab === 'received' ? '还没有人匹配到你' : '你还没发起过匹配'}
          </Text>
          <Text style={styles.emptySub}>
            {tab === 'received'
              ? '耐心等等～有人去过你的同款地点时\n这里会出现 TA'
              : '完成今日路线打卡后\n点「开始匹配」就会帮你找人'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          renderItem={({ item }) => {
            const p = item.other_profile;
            return (
              <Pressable
                onPress={() => openChat(item)}
                onLongPress={() => onDeleteMatch(item)}
                delayLongPress={350}
                style={({ pressed }) => [styles.matchCard, pressed && styles.pressed]}
              >
                {p?.avatar_url
                  ? <Image source={{ uri: p.avatar_url }} style={styles.matchAvatarImg} />
                  : <View style={styles.matchAvatar}>
                      <Text style={styles.matchAvatarText}>{(p?.user_name || '?').slice(0, 1).toUpperCase()}</Text>
                    </View>}
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.matchName}>{p?.user_name || '用户'}</Text>
                    {item.match_date === today && (
                      <View style={styles.todayBadge}>
                        <Text style={styles.todayBadgeText}>今日</Text>
                      </View>
                    )}
                  </View>
                  {item.last_message ? (
                    <Text style={styles.matchSub} numberOfLines={1}>
                      {item.last_message.sender_id === userId ? '你：' : ''}{item.last_message.body}
                    </Text>
                  ) : (
                    <Text style={styles.matchSub}>
                      {p?.bio ? p.bio : '和你去过同样的地方 · ' + item.match_date}
                    </Text>
                  )}
                </View>
                {item.unread > 0 && (
                  <View style={styles.unreadBadge}>
                    <Text style={styles.unreadBadgeText}>{item.unread}</Text>
                  </View>
                )}
                <Pressable
                  onPress={() => onDeleteMatch(item)}
                  hitSlop={10}
                  style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.deleteBtnText}>⋯</Text>
                </Pressable>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, paddingTop: 12 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  title: { fontSize: 16, fontWeight: '700', color: C.text },
  dateText: { fontSize: 11, color: C.muted, marginTop: 2 },
  headerActionText: { fontSize: 13, color: C.primary, fontWeight: '600' },
  chatHeaderInner: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginHorizontal: 12 },
  chatHeaderAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F3E8FF' },
  chatHeaderAvatarPlaceholder: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FBCFE8', alignItems: 'center', justifyContent: 'center' },
  chatHeaderAvatarText: { color: C.primary, fontWeight: '700' },

  tabBar: { flexDirection: 'row', marginHorizontal: 16, marginBottom: 8, backgroundColor: C.inputBg, borderRadius: 12, padding: 4 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 9, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  tabActive: { backgroundColor: C.card, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 },
  tabText: { fontSize: 14, fontWeight: '600', color: C.muted },
  tabTextActive: { color: C.primary },
  tabDot: { minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.primary, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  tabDotText: { color: '#fff', fontSize: 10, fontWeight: '700' },

  matchCard: { backgroundColor: C.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'center', gap: 12 },
  matchAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#FBCFE8', alignItems: 'center', justifyContent: 'center' },
  matchAvatarImg: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#F3E8FF' },
  matchAvatarText: { fontSize: 18, fontWeight: '700', color: C.primary },
  matchName: { fontSize: 16, fontWeight: '700', color: C.text },
  matchSub: { fontSize: 12, color: C.muted, marginTop: 4 },
  arrowText: { fontSize: 22, color: C.muted },
  unreadBadge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  unreadBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  deleteBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginLeft: 4 },
  deleteBtnText: { fontSize: 18, color: C.muted, fontWeight: '700', lineHeight: 18 },
  skeletonCard: { backgroundColor: '#FFF5F9' },
  skeletonAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#FCE7F3' },
  skeletonLine: { height: 14, borderRadius: 4, backgroundColor: '#FCE7F3' },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: C.text, marginBottom: 8, textAlign: 'center' },
  emptySub: { fontSize: 14, color: C.muted, textAlign: 'center', lineHeight: 22 },

  msgList: { padding: 16, paddingBottom: 8 },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 12, gap: 8 },
  msgRowMine: { justifyContent: 'flex-end' },
  msgAvatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#F3E8FF' },
  msgAvatarPlaceholder: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#FBCFE8', alignItems: 'center', justifyContent: 'center' },
  msgAvatarText: { color: C.primary, fontSize: 13, fontWeight: '700' },
  bubbleWrap: { alignItems: 'flex-start', maxWidth: '75%' },
  bubbleWrapMine: { alignItems: 'flex-end' },
  bubble: { backgroundColor: C.card, borderRadius: 16, borderBottomLeftRadius: 4, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: C.border },
  bubbleMine: { backgroundColor: C.primary, borderColor: C.primary, borderBottomLeftRadius: 16, borderBottomRightRadius: 4 },
  bubbleText: { fontSize: 15, color: C.text, lineHeight: 22 },
  bubbleTextMine: { color: '#fff' },
  bubbleTime: { fontSize: 11, color: C.muted, marginTop: 4, marginHorizontal: 4 },

  inputBar: { flexDirection: 'row', padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.card },
  msgInput: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 10 : 8, fontSize: 15, color: C.text, backgroundColor: C.inputBg },
  sendBtn: { backgroundColor: C.primary, paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center' },
  sendBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },

  emptyChat: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 20 },
  emptyChatTitle: { fontSize: 18, fontWeight: '700', color: C.text, marginBottom: 8 },
  emptyChatSub: { fontSize: 14, color: C.muted },
  quickReply: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 8 },
  quickReplyText: { fontSize: 14, color: C.text },

  timelineBox: { backgroundColor: C.card, marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border },
  timelineTitle: { fontSize: 13, fontWeight: '700', color: C.text, marginBottom: 8 },
  timelineEmpty: { fontSize: 12, color: C.muted, textAlign: 'center', paddingVertical: 8 },
  timelineRow: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#FCE7F3' },
  timelinePlace: { fontSize: 13, fontWeight: '600', color: C.primary },
  timelineTime: { fontSize: 11, color: C.muted, marginTop: 2 },

  todayBadge: { backgroundColor: '#FCE7F3', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  todayBadgeText: { fontSize: 11, fontWeight: '700', color: C.primary },

  pressed: { opacity: 0.85 },
});
