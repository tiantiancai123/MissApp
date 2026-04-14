import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';
import { loadMyMatches, loadMessages, sendMessage, type Match, type Message } from '../lib/matchApi';

const C = { bg: '#FFF1F5', card: '#fff', primary: '#DB2777', text: '#1C1917', muted: '#8B6B78', border: '#FBCFE8', inputBg: '#FFF5F9' };

type Props = {
  userId: string;
  onBack: () => void;
};

export function MatchesScreen({ userId, onBack }: Props) {
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeMatch, setActiveMatch] = useState<Match | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const flatRef = useRef<FlatList>(null);

  const loadMatches = useCallback(async () => {
    const { matches: list } = await loadMyMatches(supabase, userId);
    setMatches(list);
  }, [userId]);

  useEffect(() => {
    loadMatches().then(() => setLoading(false));
  }, [loadMatches]);

  async function openChat(match: Match) {
    setActiveMatch(match);
    setMsgLoading(true);
    const { messages: list } = await loadMessages(supabase, match.id);
    setMessages(list);
    setMsgLoading(false);

    // 订阅 Realtime
    supabase
      .channel(`match-${match.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `match_id=eq.${match.id}` },
        async () => {
          const { messages: updated } = await loadMessages(supabase, match.id);
          setMessages(updated);
          setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
        }
      )
      .subscribe();
  }

  function closeChat() {
    if (activeMatch) supabase.channel(`match-${activeMatch.id}`).unsubscribe();
    setActiveMatch(null);
    setMessages([]);
  }

  async function onSend() {
    if (!activeMatch || !input.trim()) return;
    setSending(true);
    await sendMessage(supabase, activeMatch.id, userId, input);
    setInput('');
    setSending(false);
    const { messages: updated } = await loadMessages(supabase, activeMatch.id);
    setMessages(updated);
    setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
  }

  // 聊天界面
  if (activeMatch) {
    return (
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
        <View style={styles.topBar}>
          <Pressable onPress={closeChat} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <Text style={styles.backText}>‹ 返回</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{activeMatch.other_user_name}</Text>
            <Text style={styles.dateText}>在 {activeMatch.match_date} 去过相同地方 🌸</Text>
          </View>
        </View>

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
              </View>
            }
            renderItem={({ item }) => {
              const isMine = item.sender_id === userId;
              return (
                <View style={[styles.bubbleWrap, isMine && styles.bubbleWrapMine]}>
                  {!isMine && <Text style={styles.senderName}>{item.sender_name}</Text>}
                  <View style={[styles.bubble, isMine && styles.bubbleMine]}>
                    <Text style={[styles.bubbleText, isMine && styles.bubbleTextMine]}>{item.body}</Text>
                  </View>
                  <Text style={styles.bubbleTime}>
                    {new Date(item.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                  </Text>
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
  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <Text style={styles.title}>心动匹配</Text>
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={C.primary} /></View>
      ) : matches.length === 0 ? (
        <View style={styles.center}>
          <Text style={{ fontSize: 32, marginBottom: 16 }}>🌸</Text>
          <Text style={styles.emptyTitle}>还没有匹配</Text>
          <Text style={styles.emptySub}>完成今日路线打卡后{'\n'}系统会为你寻找去过相同地方的人</Text>
        </View>
      ) : (
        <FlatList
          data={matches}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          renderItem={({ item }) => (
            <Pressable onPress={() => openChat(item)} style={({ pressed }) => [styles.matchCard, pressed && styles.pressed]}>
              <View style={styles.matchAvatar}>
                <Text style={styles.matchAvatarText}>{(item.other_user_name || '?').slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.matchName}>{item.other_user_name || '用户'}</Text>
                <Text style={styles.matchSub}>今天和你去过同样的地方 · {item.match_date}</Text>
              </View>
              <Text style={styles.arrowText}>›</Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  topBar: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 12, gap: 8 },
  backBtn: { paddingRight: 8, paddingVertical: 4 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  title: { fontSize: 18, fontWeight: '700', color: C.text },
  dateText: { fontSize: 12, color: C.muted, marginTop: 2 },
  matchCard: { backgroundColor: C.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'center', gap: 12 },
  matchAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#FBCFE8', alignItems: 'center', justifyContent: 'center' },
  matchAvatarText: { fontSize: 18, fontWeight: '700', color: C.primary },
  matchName: { fontSize: 16, fontWeight: '700', color: C.text },
  matchSub: { fontSize: 12, color: C.muted, marginTop: 3 },
  arrowText: { fontSize: 22, color: C.muted },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: C.text, marginBottom: 8, textAlign: 'center' },
  emptySub: { fontSize: 14, color: C.muted, textAlign: 'center', lineHeight: 22 },
  msgList: { padding: 16, paddingBottom: 8 },
  bubbleWrap: { marginBottom: 12, alignItems: 'flex-start', maxWidth: '80%' },
  bubbleWrapMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  senderName: { fontSize: 12, color: C.muted, marginBottom: 4, marginLeft: 4 },
  bubble: { backgroundColor: C.card, borderRadius: 16, borderBottomLeftRadius: 4, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: C.border },
  bubbleMine: { backgroundColor: C.primary, borderColor: C.primary, borderBottomLeftRadius: 16, borderBottomRightRadius: 4 },
  bubbleText: { fontSize: 15, color: C.text, lineHeight: 22 },
  bubbleTextMine: { color: '#fff' },
  bubbleTime: { fontSize: 11, color: C.muted, marginTop: 4, marginHorizontal: 4 },
  inputBar: { flexDirection: 'row', padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.card },
  msgInput: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 10 : 8, fontSize: 15, color: C.text, backgroundColor: C.inputBg },
  sendBtn: { backgroundColor: C.primary, paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center' },
  sendBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  emptyChat: { alignItems: 'center', paddingTop: 80 },
  emptyChatTitle: { fontSize: 18, fontWeight: '700', color: C.text, marginBottom: 8 },
  emptyChatSub: { fontSize: 14, color: C.muted },
  pressed: { opacity: 0.85 },
});
