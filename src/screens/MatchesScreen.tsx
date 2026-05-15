import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Image } from '../components/CachedImage';
import { supabase } from '../lib/supabase';
import {
  loadMessages, loadOneMessageWithSender, sendMessage, markMatchRead, loadMatchTimeline,
  deleteMatch, deleteChatForMe, loadMatchUserSettings, updateChatBackgroundPreset, sendCompanionInvite, parseCompanionInvite,
  searchProfilesByName, getOrCreateMatchWith,
  acceptFriendRequest, declineFriendRequest,
  type Match, type Message,
} from '../lib/matchApi';
import { getStaleMatchesCache, prewarmMatches, prewarmChatMessages } from '../lib/matchesCache';
import { getMessagesCacheEntry, setMessagesCache } from '../lib/messagesCache';
import type { Profile, ProfileHeroPrefetch } from '../lib/profileApi';

function isChatBackgroundPreset(value: string | null | undefined): value is ChatBackgroundPreset {
  return !!value && Object.prototype.hasOwnProperty.call(CHAT_BACKGROUND_PRESETS, value);
}

function matchProfileToHero(p: Profile | null | undefined): ProfileHeroPrefetch | undefined {
  if (!p) return undefined;
  return {
    user_name: p.user_name,
    avatar_url: p.avatar_url,
    bio: p.bio,
    ip_location: p.ip_location,
    visibility: p.visibility,
  };
}
import { loadTodayPlan, type SavedPlan } from '../lib/plansApi';
import { UserProfileScreen } from './UserProfileScreen';
import { ModerationActionsModal } from '../components/ModerationActionsModal';
import { ChatActionsModal } from '../components/ChatActionsModal';
import { ChatHistoryModal } from '../components/ChatHistoryModal';
import { ChatBackgroundModal, CHAT_BACKGROUND_PRESETS, type ChatBackgroundPreset } from '../components/ChatBackgroundModal';
import { blockUser, isUserBlocked, unblockUser } from '../lib/moderationApi';
import { C } from '../lib/theme';

type Props = {
  userId: string;
  onBack: () => void;
  /** 从外部打开某个特定 match（可选） */
  initialMatchId?: string | null;
  /** 当未读总数变化时上报给父层（让首页红点实时刷新） */
  onUnreadChange?: (total: number) => void;
  /**
   * 入口模式：
   *   - 'full'        从首页"💖 我的伯乐"按钮进入：完整 UI，含「心动匹配」+「通讯录」主 Tab
   *   - 'todayMatch'  从今日打卡完成弹窗 / 今日总结进入：只显示**今天**自动匹配到的所有人，
   *                   合并 received / initiated 为一份列表，无主 Tab、无通讯录、无子 Tab。
   *                   "今日匹配"模式下"+ 加好友"按钮也隐藏（避免引导跳出当前心流）。
   */
  mode?: 'full' | 'todayMatch';
};

type TimelineRow = { place_name: string; lat: number; lng: number; my_at: string; their_at: string };

export function MatchesScreen({ userId, onBack, initialMatchId, onUnreadChange, mode = 'full' }: Props) {
  // 优先使用 App.tsx 在认证后预热的内存缓存：
  //   - 缓存命中（用户从 Hub 进来的常见路径）→ 直接渲染真实列表，
  //     loading=false，跳过骨架屏，体感"秒开"。
  //   - 缓存未命中（冷启动直接拉起这屏的极少情况）→ 走原来的 loading 流程。
  const cachedAtMount = getStaleMatchesCache(userId);
  const [matches, setMatches] = useState<Match[]>(cachedAtMount?.matches ?? []);
  const [loading, setLoading] = useState(!cachedAtMount);
  /**
   * 主 Tab：
   *   - 'romance'  心动匹配（仅自动匹配产生的，分 received/initiated 子 tab）
   *   - 'contacts' 通讯录（朋友 / 匹配到的人 / 被匹配到的人 三段分组，可折叠）
   */
  const [mainTab, setMainTab] = useState<'romance' | 'contacts'>('romance');
  const [tab, setTab] = useState<'received' | 'initiated'>('received');
  /**
   * 通讯录里每个分组的展开/折叠状态。
   *   - "好友请求" requests 默认 **展开**（用户进来一眼能看到等他处理的事）
   *   - 其它分组默认 **折叠**，点标题展开（按需求 #3）
   */
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    requests: true, outgoing: false, friends: false, received: false, initiated: false,
  });
  const toggleGroup = (k: string) => setOpenGroups((s) => ({ ...s, [k]: !s[k] }));
  /** 接受/拒绝好友请求时被点的那条 match 的 id（用于禁用按钮 + spinner）*/
  const [actingRequestId, setActingRequestId] = useState<string | null>(null);

  const [activeMatch, setActiveMatch] = useState<Match | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [timeline, setTimeline] = useState<TimelineRow[]>([]);
  const [showTimeline, setShowTimeline] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const [viewingProfileHero, setViewingProfileHero] = useState<ProfileHeroPrefetch | null>(null);
  const [chatActionsOpen, setChatActionsOpen] = useState(false);
  const [chatModerationOpen, setChatModerationOpen] = useState(false);
  const [chatHistoryOpen, setChatHistoryOpen] = useState(false);
  const [chatBackgroundOpen, setChatBackgroundOpen] = useState(false);
  const [activeChatBlocked, setActiveChatBlocked] = useState(false);
  const [chatBackgroundPreset, setChatBackgroundPreset] = useState<ChatBackgroundPreset>('default');

  const openUserProfile = (targetId: string, hero?: ProfileHeroPrefetch | null) => {
    setViewingProfileId(targetId);
    setViewingProfileHero(hero ?? null);
  };
  const closeUserProfile = () => {
    setViewingProfileId(null);
    setViewingProfileHero(null);
  };
  const flatRef = useRef<FlatList>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  // ===== 「➕ 加好友」Modal 状态 =====
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [addFriendQuery, setAddFriendQuery] = useState('');
  const [addFriendResults, setAddFriendResults] = useState<Profile[]>([]);
  const [addFriendSearching, setAddFriendSearching] = useState(false);
  const [addFriendActing, setAddFriendActing] = useState<string | null>(null);

  // ===== 「📅 今日同行」邀请 Modal 状态 =====
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSending, setInviteSending] = useState(false);
  const [myTodayPlan, setMyTodayPlan] = useState<SavedPlan | null>(null);
  const [invitePlace, setInvitePlace] = useState('');
  const [inviteTime, setInviteTime] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [inviteCoords, setInviteCoords] = useState<{ lat: number; lng: number; planLocationId?: string | null } | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  const loadMatches = useCallback(async () => {
    const fresh = await prewarmMatches(userId, { force: true });
    const list = fresh?.matches ?? [];
    setMatches(list);
    // 下拉刷新后列表变化（新对话/消息顺序变），重新预取 Top5 聊天记录；
    // prewarmChatMessages 内部会跳过已缓存的 matchId，只补缺口，不重复拉。
    prewarmChatMessages(list).catch(() => {});
    return list;
  }, [userId]);

  // 只要本地 matches 变了，就把未读总数冒给父层
  useEffect(() => {
    if (!onUnreadChange) return;
    const total = matches.reduce((s, m) => s + m.unread, 0);
    onUnreadChange(total);
  }, [matches, onUnreadChange]);

  useEffect(() => {
    let cancelled = false;
    loadMatches().then(async (list) => {
      if (cancelled) return;
      setLoading(false);
      if (initialMatchId) {
        const target = list.find((m) => m.id === initialMatchId);
        if (target) await openChat(target);
      }
    });
    return () => { cancelled = true; };
  }, [loadMatches, initialMatchId]);

  async function openChat(match: Match) {
    // 待审核的好友请求不允许进入聊天界面
    if (match.friend_status === 'pending') {
      const isMine = match.initiated_by === userId;
      Alert.alert(
        isMine ? '等待对方同意' : '需要先接受这条好友请求',
        isMine
          ? `已经向 ${match.other_profile?.user_name || 'TA'} 发送了好友请求，等 TA 同意后就可以聊天啦～`
          : `${match.other_profile?.user_name || 'TA'} 想加你为好友。请先在"通讯录 → 好友请求"里接受。`,
      );
      return;
    }
    setActiveMatch(match);
    const preset = match.user_settings?.background_preset;
    setChatBackgroundPreset(isChatBackgroundPreset(preset) ? preset : 'default');
    loadMatchUserSettings(supabase, match.id, userId).then(({ settings }) => {
      const nextPreset = settings?.background_preset;
      setChatBackgroundPreset(isChatBackgroundPreset(nextPreset) ? nextPreset : 'default');
    });
    setActiveChatBlocked(!!match.is_blocked_by_me);
    isUserBlocked(supabase, userId, match.other_user_id).then(setActiveChatBlocked);

    // ---- 1. 先吃内存缓存（含新鲜度信息）
    const cacheEntry = getMessagesCacheEntry(match.id);
    if (cacheEntry) {
      // 命中：立刻渲染，0ms 出消息列表（预取命中路径，体感同微信）
      setMessages(cacheEntry.messages);
      setMsgLoading(false);
    } else {
      // 未命中：走正常 loading 流程（首次且预取还没完成的极少路径）
      setMessages([]);
      setMsgLoading(true);
    }

    // ---- 2. 标记已读：本地 unread 立刻清零（乐观更新），网络写入 fire-and-forget
    setMatches((prev) => prev.map((m) => m.id === match.id ? { ...m, unread: 0 } : m));
    markMatchRead(supabase, match.id, userId).catch(() => {});

    // ---- 3. 后台拉最新消息：
    //   - 缓存"新鲜"（30s 内预取的）→ 跳过 reload，省一个 RTT；Realtime 会推增量
    //   - 缓存"陈旧" / 无缓存 → 后台静默更新一次保持最终一致性
    if (!cacheEntry || !cacheEntry.fresh) {
      loadMessages(supabase, match.id).then(({ messages: list }) => {
        setMessages(list);
        setMessagesCache(match.id, list);
        setMsgLoading(false);
      });
    }
    loadMatchTimeline(supabase, match).then(setTimeline);

    // ---- 4. Realtime 增量追加（兼容乐观 UI）：
    //         - 自己刚发的消息：找到对应的 local- 占位用真实记录原地替换
    //         - 对方发来的消息：直接 append + mark read
    const ch = supabase
      .channel(`match-${match.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `match_id=eq.${match.id}` },
        async (payload) => {
          const newRow = payload.new as { id: string };
          const msg = await loadOneMessageWithSender(supabase, newRow.id);
          if (!msg) return;
          setMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            let next: Message[];
            if (msg.sender_id === userId) {
              // 自己的消息：找最早的同 body 占位替换；找不到说明是别端发的，append
              const idx = prev.findIndex((m) =>
                m.id.startsWith('local-') && m.sender_id === userId && m.body === msg.body
              );
              if (idx >= 0) {
                next = prev.slice();
                next[idx] = msg;
              } else {
                next = [...prev, msg];
              }
            } else {
              next = [...prev, msg];
            }
            setMessagesCache(match.id, next);
            return next;
          });
          if (msg.sender_id !== userId) {
            // 只在收到对方消息时刷新已读时间；fire-and-forget 不阻塞 UI
            markMatchRead(supabase, match.id, userId).catch(() => {});
            setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
          }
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
    setActiveChatBlocked(false);
    // 回到列表时重新加载（刷新未读数）
    loadMatches();
  }

  async function setChatBlocked(nextBlocked: boolean) {
    if (!activeMatch) return;
    setActiveChatBlocked(nextBlocked);
    const action = nextBlocked
      ? blockUser(supabase, userId, activeMatch.other_user_id)
      : unblockUser(supabase, userId, activeMatch.other_user_id);
    const { error } = await action;
    if (error) {
      setActiveChatBlocked(!nextBlocked);
      Alert.alert(nextBlocked ? '拉黑失败' : '取消拉黑失败', error.message);
      return;
    }
    setMatches((prev) => prev.map((m) => m.id === activeMatch.id ? { ...m, is_blocked_by_me: nextBlocked } : m));
  }

  function onDeleteChatFromMenu(match: Match) {
    const name = match.other_profile?.user_name || '这位用户';
    setChatActionsOpen(false);
    Alert.alert(
      '删除聊天？',
      `只会从你的列表中删除与 ${name} 的聊天，对方不会受影响。对方之后发来新消息时会话会重新出现。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: async () => {
            setMatches((prev) => prev.filter((m) => m.id !== match.id));
            closeChat();
            const { error } = await deleteChatForMe(supabase, match.id, userId);
            if (error) {
              Alert.alert('删除失败', error.message);
              await loadMatches();
            }
          },
        },
      ],
    );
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
    const matchId = activeMatch.id;
    const body = input.trim();

    // ---- 1. 乐观更新：本地立刻 push 一条带 local- 前缀的占位消息，
    //         用户按发送的瞬间就看见自己气泡出现，无网络等待。
    const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimistic: Message = {
      id: localId,
      match_id: matchId,
      sender_id: userId,
      sender_name: '我',
      sender_avatar: null,
      body,
      created_at: new Date().toISOString(),
      localStatus: 'sending',
    };
    setMessages((prev) => {
      const next = [...prev, optimistic];
      setMessagesCache(matchId, next);
      return next;
    });
    setInput('');
    setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 50);

    setSending(true);
    const { error } = await sendMessage(supabase, matchId, userId, body);
    setSending(false);

    if (error) {
      setMessages((prev) => {
        const next = prev.map((m) => m.id === localId ? { ...m, localStatus: 'failed' as const, localError: error.message || '发送失败' } : m);
        setMessagesCache(matchId, next);
        return next;
      });
      return;
    }

    // ---- 3. 成功：Realtime 会推回带真实 uuid 的同一条消息，
    //         那边的 INSERT handler 会找到 local- 占位替换掉它。
    //         这里再后台 reload 一遍做最终一致性兜底（Realtime 偶尔丢包不致命）。
    loadMessages(supabase, matchId).then(({ messages: updated }) => {
      setMessages(updated);
      setMessagesCache(matchId, updated);
    });
  }

  // ===== 「📅 今日同行」邀请相关 =====

  async function openInviteModal() {
    if (!activeMatch) return;
    const today = new Date().toISOString().slice(0, 10);
    const { plan } = await loadTodayPlan(supabase, userId, today);
    if (!plan || plan.locations.length === 0) {
      Alert.alert(
        '先准备一份今日计划吧',
        '邀请同行需要先有今日计划的具体地点。请先回到首页生成今日计划，并添加至少一个地点。',
      );
      return;
    }
    setMyTodayPlan(plan);
    // 默认选中第一个地点
    const first = plan.locations[0];
    setInvitePlace(first.name);
    setInviteCoords({ lat: first.lat, lng: first.lng, planLocationId: first.id });
    setInviteTime('');
    setInviteNote('');
    setInviteOpen(true);
  }

  async function submitInvite() {
    if (!activeMatch || !inviteCoords || inviteSending) return;
    if (!invitePlace.trim()) { Alert.alert('请选择地点'); return; }
    setInviteSending(true);
    try {
      const { error } = await sendCompanionInvite(supabase, activeMatch.id, userId, {
        placeName: invitePlace.trim(),
        lat: inviteCoords.lat,
        lng: inviteCoords.lng,
        time: inviteTime.trim(),
        note: inviteNote.trim(),
        planLocationId: inviteCoords.planLocationId ?? null,
      });
      if (error) { Alert.alert('发送失败', error.message); return; }
      setInviteOpen(false);
      const matchId = activeMatch.id;
      const { messages: updated } = await loadMessages(supabase, matchId);
      setMessages(updated);
      setMessagesCache(matchId, updated);
      setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
    } finally {
      setInviteSending(false);
    }
  }

  /** 加好友 Modal 内：搜索昵称（调用方手动按"搜索"，不做 onChange 自动搜避免请求过多） */
  async function runFriendSearch() {
    const q = addFriendQuery.trim();
    if (!q) {
      setAddFriendResults([]);
      return;
    }
    setAddFriendSearching(true);
    const { profiles, error } = await searchProfilesByName(supabase, q, userId);
    setAddFriendSearching(false);
    if (error) { Alert.alert('搜索失败', error.message); return; }
    setAddFriendResults(profiles);
  }

  /**
   * 加好友：点搜索结果里的某条 → 发送好友请求（friend_status='pending'），等对方接受。
   * 不再直接进聊天 —— 只有对方"同意"之后双方才能聊天（参见 acceptRequest）。
   */
  async function addFriendAndOpen(profile: Profile) {
    if (addFriendActing) return;
    setAddFriendActing(profile.id);
    try {
      const { match, isNew, error } = await getOrCreateMatchWith(supabase, userId, profile.id, today);
      if (error || !match) { Alert.alert('添加失败', error?.message || '请稍后再试'); return; }

      setAddFriendOpen(false);
      setAddFriendQuery('');
      setAddFriendResults([]);
      await loadMatches();

      if (match.friend_status === 'pending') {
        // 我的请求 → 显示在"我发出的请求"分组（通讯录里），等对方同意
        Alert.alert(
          isNew ? '好友请求已发送 🌸' : '已重新发送请求',
          `等 ${profile.user_name || 'TA'} 同意后，你们就可以开始聊天了～`,
        );
      } else {
        // 已经是已确认的朋友（比如之前接受过、或之前自动匹配过）→ 直接进聊天
        await openChat(match);
        if (!isNew) {
          setTimeout(() => Alert.alert('提示', `${profile.user_name || 'TA'} 已经在你的伯乐列表里了。`), 400);
        }
      }
    } finally {
      setAddFriendActing(null);
    }
  }

  /** 接受对方发来的好友请求 → 状态置 null → 自动打开聊天 */
  async function acceptRequest(m: Match) {
    if (actingRequestId) return;
    setActingRequestId(m.id);
    try {
      const r = await acceptFriendRequest(supabase, m.id);
      if (r.error) { Alert.alert('操作失败', r.error.message); return; }
      const fresh = await loadMatches();
      const updated = fresh.find((x) => x.id === m.id);
      if (updated) await openChat(updated);
    } finally {
      setActingRequestId(null);
    }
  }

  /** 拒绝对方发来的好友请求 → 直接删除该 match */
  async function declineRequest(m: Match) {
    if (actingRequestId) return;
    Alert.alert(
      '拒绝好友请求',
      `要拒绝 ${m.other_profile?.user_name || 'TA'} 的好友请求吗？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '拒绝',
          style: 'destructive',
          onPress: async () => {
            setActingRequestId(m.id);
            try {
              const r = await declineFriendRequest(supabase, m.id);
              if (r.error) { Alert.alert('操作失败', r.error.message); return; }
              await loadMatches();
            } finally {
              setActingRequestId(null);
            }
          },
        },
      ],
    );
  }

  /** 收到邀请的人点击"我也想去"：直接发一条普通消息 */
  async function acceptInvite(invite: ReturnType<typeof parseCompanionInvite>) {
    if (!activeMatch || !invite) return;
    const reply = `🌷 我也想去「${invite.placeName}」！${invite.time ? `${invite.time} 见～` : ''}`.trim();
    const matchId = activeMatch.id;
    await sendMessage(supabase, matchId, userId, reply);
    const { messages: updated } = await loadMessages(supabase, matchId);
    setMessages(updated);
    setMessagesCache(matchId, updated);
  }

  // 看对方主页
  if (viewingProfileId) {
    return (
      <UserProfileScreen
        userId={viewingProfileId}
        currentUserId={userId}
        initialHero={viewingProfileHero ?? undefined}
        onBack={closeUserProfile}
      />
    );
  }

  // 聊天界面
  if (activeMatch) {
    const other = activeMatch.other_profile;
    return (
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
        <View style={styles.topBar}>
          <Pressable onPress={closeChat} hitSlop={8} style={({ pressed }) => [pressed && styles.pressed]}>
            <Text style={styles.backText}>{'<'}</Text>
          </Pressable>
          <Pressable
            onPress={() => openUserProfile(activeMatch.other_user_id, matchProfileToHero(other))}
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
          <View style={styles.chatHeaderActions}>
            <Pressable onPress={() => setShowTimeline((v) => !v)} hitSlop={8} style={({ pressed }) => [pressed && styles.pressed]}>
              <Text style={styles.headerActionText}>{showTimeline ? '收起' : '共同足迹'}</Text>
            </Pressable>
            <Pressable
              onPress={() => setChatActionsOpen(true)}
              hitSlop={10}
              accessibilityLabel="举报或屏蔽该用户"
              style={({ pressed }) => [pressed && styles.pressed, styles.chatHeaderMore]}
            >
              <Text style={styles.chatHeaderMoreText}>⋯</Text>
            </Pressable>
          </View>
        </View>

        <ChatActionsModal
          visible={chatActionsOpen}
          targetName={other?.user_name || '该用户'}
          onClose={() => setChatActionsOpen(false)}
          onOpenHistory={() => { setChatActionsOpen(false); setChatHistoryOpen(true); }}
          onOpenBackground={() => { setChatActionsOpen(false); setChatBackgroundOpen(true); }}
          onOpenReport={() => { setChatActionsOpen(false); setChatModerationOpen(true); }}
          blocked={activeChatBlocked}
          onBlockedChange={setChatBlocked}
          onDeleteChat={() => onDeleteChatFromMenu(activeMatch)}
        />
        <ChatHistoryModal
          visible={chatHistoryOpen}
          messages={messages}
          onClose={() => setChatHistoryOpen(false)}
        />
        <ChatBackgroundModal
          visible={chatBackgroundOpen}
          value={chatBackgroundPreset}
          onClose={() => setChatBackgroundOpen(false)}
          onSelect={(preset) => {
            setChatBackgroundPreset(preset);
            setChatBackgroundOpen(false);
            if (activeMatch) {
              updateChatBackgroundPreset(supabase, activeMatch.id, userId, preset).then(({ error }) => {
                if (error) Alert.alert('保存失败', error.message);
              });
            }
          }}
        />
        <ModerationActionsModal
          visible={chatModerationOpen}
          currentUserId={userId}
          targetUserId={activeMatch.other_user_id}
          targetName={other?.user_name || '该用户'}
          reportTarget={{ type: 'user', id: activeMatch.other_user_id }}
          onClose={() => setChatModerationOpen(false)}
          onBlocked={() => {
            setChatModerationOpen(false);
            closeChat();
            loadMatches().catch(() => {});
          }}
        />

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
          <View style={[styles.center, { backgroundColor: CHAT_BACKGROUND_PRESETS[chatBackgroundPreset] }]}><ActivityIndicator color={C.primary} /></View>
        ) : (
          <FlatList
            ref={flatRef}
            data={messages}
            style={{ backgroundColor: CHAT_BACKGROUND_PRESETS[chatBackgroundPreset] }}
            keyExtractor={(m) => m.id}
            contentContainerStyle={styles.msgList}
            removeClippedSubviews
            initialNumToRender={18}
            maxToRenderPerBatch={14}
            windowSize={9}
            updateCellsBatchingPeriod={16}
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
              const invite = parseCompanionInvite(item.body);
              const avatar = item.sender_avatar
                ? <Image source={{ uri: item.sender_avatar }} style={styles.msgAvatar} />
                : <View style={styles.msgAvatarPlaceholder}>
                    <Text style={styles.msgAvatarText}>
                      {(item.sender_name || '?').slice(0, 1).toUpperCase()}
                    </Text>
                  </View>;

              // 邀请同行：渲染特殊卡片，对方可点"我也想去"
              if (invite) {
                return (
                  <View style={[styles.msgRow, isMine && styles.msgRowMine]}>
                    {!isMine && (
                      <Pressable
                        onPress={() => openUserProfile(item.sender_id, {
                          user_name: item.sender_name,
                          avatar_url: item.sender_avatar,
                        })}
                      >{avatar}</Pressable>
                    )}
                    <View style={[styles.bubbleWrap, isMine && styles.bubbleWrapMine, { maxWidth: '80%' }]}>
                      <View style={styles.inviteCard}>
                        <Text style={styles.inviteCardLabel}>📅 今日同行邀请</Text>
                        <Text style={styles.inviteCardPlace}>📍 {invite.placeName}</Text>
                        {invite.time ? <Text style={styles.inviteCardTime}>⏰ {invite.time}</Text> : null}
                        {invite.note ? <Text style={styles.inviteCardNote}>"{invite.note}"</Text> : null}
                        {!isMine ? (
                          <Pressable
                            onPress={() => acceptInvite(invite)}
                            style={({ pressed }) => [styles.inviteAcceptBtn, pressed && styles.pressed]}
                          >
                            <Text style={styles.inviteAcceptBtnText}>🌷 我也想去</Text>
                          </Pressable>
                        ) : (
                          <Text style={styles.inviteSentTip}>已发送邀请，等 TA 回应～</Text>
                        )}
                      </View>
                      <Text style={styles.bubbleTime}>
                        {item.localStatus === 'failed' ? item.localError || '发送失败' : new Date(item.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    </View>
                    {isMine && (
                      <Pressable onPress={() => openUserProfile(userId, null)} hitSlop={6}>
                        {avatar}
                      </Pressable>
                    )}
                  </View>
                );
              }

              return (
                <View style={[styles.msgRow, isMine && styles.msgRowMine]}>
                  {!isMine && (
                    <Pressable
                      onPress={() => openUserProfile(item.sender_id, {
                        user_name: item.sender_name,
                        avatar_url: item.sender_avatar,
                      })}
                    >{avatar}</Pressable>
                  )}
                  <View style={[styles.bubbleWrap, isMine && styles.bubbleWrapMine]}>
                    <View style={styles.mineBubbleLine}>
                      {isMine && item.localStatus === 'failed' ? <Text style={styles.sendFailedMark}>!</Text> : null}
                      <View style={[styles.bubble, isMine && styles.bubbleMine, item.localStatus === 'failed' && styles.bubbleFailed]}>
                        <Text style={[styles.bubbleText, isMine && styles.bubbleTextMine]}>{item.body}</Text>
                      </View>
                    </View>
                    <Text style={styles.bubbleTime}>
                      {new Date(item.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                  {isMine && (
                      <Pressable onPress={() => openUserProfile(userId, null)} hitSlop={6}>
                        {avatar}
                      </Pressable>
                    )}
                </View>
              );
            }}
          />
        )}

        <View style={styles.inputBar}>
          <Pressable
            onPress={openInviteModal}
            style={({ pressed }) => [styles.inviteIconBtn, pressed && styles.pressed]}
            hitSlop={6}
          >
            <Text style={styles.inviteIconBtnText}>📅</Text>
          </Pressable>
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

        {/* 📅 邀请同行 Modal */}
        <Modal visible={inviteOpen} transparent animationType="slide" onRequestClose={() => !inviteSending && setInviteOpen(false)}>
          <View style={styles.inviteModalRoot}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => !inviteSending && setInviteOpen(false)} />
            <View style={styles.inviteModalCard}>
              <Text style={styles.inviteModalTitle}>📅 邀请 TA 一起出现在同一个地方</Text>
              <Text style={styles.inviteModalSub}>从你今日计划的地点里选一个</Text>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 12 }}>
                {(myTodayPlan?.locations || []).map((loc) => {
                  const selected = inviteCoords?.planLocationId === loc.id;
                  return (
                    <Pressable
                      key={loc.id}
                      onPress={() => {
                        setInvitePlace(loc.name);
                        setInviteCoords({ lat: loc.lat, lng: loc.lng, planLocationId: loc.id });
                      }}
                      style={({ pressed }) => [
                        styles.inviteLocChip,
                        selected && styles.inviteLocChipActive,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.inviteLocChipText, selected && styles.inviteLocChipTextActive]}>
                        📍 {loc.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Text style={styles.inviteFieldLabel}>大概几点？（可选）</Text>
              <TextInput
                style={styles.inviteFieldInput}
                placeholder="例如：15:00"
                placeholderTextColor={C.muted}
                value={inviteTime}
                onChangeText={setInviteTime}
                maxLength={20}
              />

              <Text style={styles.inviteFieldLabel}>想说的话（可选）</Text>
              <TextInput
                style={[styles.inviteFieldInput, { minHeight: 60 }]}
                placeholder="例如：下午一起去散步呀～"
                placeholderTextColor={C.muted}
                value={inviteNote}
                onChangeText={setInviteNote}
                multiline
                maxLength={140}
              />

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <Pressable
                  onPress={() => setInviteOpen(false)}
                  disabled={inviteSending}
                  style={({ pressed }) => [styles.inviteCancelBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.inviteCancelBtnText}>取消</Text>
                </Pressable>
                <Pressable
                  onPress={submitInvite}
                  disabled={inviteSending}
                  style={({ pressed }) => [styles.inviteSubmitBtn, pressed && styles.pressed, inviteSending && { opacity: 0.6 }]}
                >
                  {inviteSending
                    ? <ActivityIndicator color="#fff" size="small" />
                    : <Text style={styles.inviteSubmitBtnText}>📤 发送邀请</Text>}
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    );
  }

  // ===== 列表数据切片 =====
  // 待审核的好友请求：分两类——别人发给我的（要决定接受/拒绝）和我发出去的（等对方同意）
  const incomingRequests = matches.filter((m) => m.friend_status === 'pending' && m.initiated_by !== userId);
  const outgoingRequests = matches.filter((m) => m.friend_status === 'pending' && m.initiated_by === userId);
  /** 已生效的朋友（非 pending），才进"朋友"分组 */
  const friendList = matches.filter((m) => m.kind === 'friend' && m.friend_status === null);
  const receivedList = matches.filter((m) => m.kind === 'received');
  const initiatedList = matches.filter((m) => m.kind === 'initiated');
  const friendUnread = friendList.reduce((s, m) => s + m.unread, 0);
  const receivedUnread = receivedList.reduce((s, m) => s + m.unread, 0);
  const initiatedUnread = initiatedList.reduce((s, m) => s + m.unread, 0);

  // 心动匹配（仅自动匹配产生的，朋友被排除）当前选中的子 tab 列表
  const romanceList = tab === 'received' ? receivedList : initiatedList;

  /** 通讯录里点头像 → 看对方主页（足迹），点行其它区域 → 进聊天 */
  function renderMatchRow(item: Match, opts?: { headTapOpensProfile?: boolean }) {
    const p = item.other_profile;
    const headTapOpensProfile = !!opts?.headTapOpensProfile;
    const Avatar = (
      <View>
        {p?.avatar_url
          ? <Image source={{ uri: p.avatar_url }} style={styles.matchAvatarImg} />
          : <View style={styles.matchAvatar}>
              <Text style={styles.matchAvatarText}>{(p?.user_name || '?').slice(0, 1).toUpperCase()}</Text>
            </View>}
      </View>
    );
    return (
      <Pressable
        onPress={() => openChat(item)}
        onLongPress={() => onDeleteMatch(item)}
        delayLongPress={350}
        style={({ pressed }) => [styles.matchCard, pressed && styles.pressed]}
      >
        {headTapOpensProfile ? (
          <Pressable
            onPress={() => openUserProfile(item.other_user_id, matchProfileToHero(p))}
            hitSlop={6}
          >
            {Avatar}
          </Pressable>
        ) : Avatar}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.matchName}>{p?.user_name || '用户'}</Text>
            {item.match_date === today && !item.is_friend && (
              <View style={styles.todayBadge}>
                <Text style={styles.todayBadgeText}>今日</Text>
              </View>
            )}
          </View>
          {item.is_blocked_by_me ? (
            <Text style={styles.matchSub} numberOfLines={1}>已拉黑 · 对方不能给你发消息</Text>
          ) : item.last_message ? (
            <Text style={styles.matchSub} numberOfLines={1}>
              {item.last_message.sender_id === userId ? '你：' : ''}{item.last_message.body}
            </Text>
          ) : (
            <Text style={styles.matchSub}>
              {item.is_friend
                ? (p?.bio ? p.bio : '通讯录里加的好友')
                : (p?.bio ? p.bio : '和你去过同样的地方 · ' + item.match_date)}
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
  }

  /**
   * 通讯录里的一个分组（朋友 / 匹配到的人 / 被匹配到的人）——
   * 标题可点击折叠 + 标题处展示该组未读总数红点（折叠状态下也能看见）。
   *
   * unreadOverride：某些分组（如"好友请求"）红点不来自 unread 而来自 list.length，
   * 这时调用方传一个数字进来覆盖默认行为。
   */
  function renderContactGroup(
    key: string,
    label: string,
    list: Match[],
    emptyHint: string,
    rowRenderer?: (m: Match) => React.ReactNode,
    unreadOverride?: number,
  ) {
    const open = openGroups[key] !== false;
    const groupUnread = unreadOverride !== undefined
      ? unreadOverride
      : list.reduce((s, m) => s + m.unread, 0);
    return (
      <View style={{ marginBottom: 14 }}>
        <Pressable
          onPress={() => toggleGroup(key)}
          style={({ pressed }) => [styles.groupHeader, pressed && styles.pressed]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={styles.groupChevron}>{open ? '▾' : '▸'}</Text>
            <Text style={styles.groupLabel}>{label}</Text>
            {groupUnread > 0 && (
              <View style={styles.groupDot}>
                <Text style={styles.groupDotText}>{groupUnread > 99 ? '99+' : groupUnread}</Text>
              </View>
            )}
          </View>
          <Text style={styles.groupCount}>{list.length}</Text>
        </Pressable>
        {open && (
          list.length === 0 ? (
            <Text style={styles.groupEmpty}>{emptyHint}</Text>
          ) : (
            <View style={{ gap: 10 }}>
              {list.map((m) => (
                <View key={m.id}>
                  {rowRenderer ? rowRenderer(m) : renderMatchRow(m, { headTapOpensProfile: true })}
                </View>
              ))}
            </View>
          )
        )}
      </View>
    );
  }

  /** 收到的好友请求行：左头像 + 名字 + 接受/拒绝两个按钮 */
  function renderIncomingRequest(m: Match) {
    const p = m.other_profile;
    const acting = actingRequestId === m.id;
    return (
      <View style={styles.matchCard}>
        <Pressable onPress={() => openUserProfile(m.other_user_id, matchProfileToHero(p))} hitSlop={6}>
          {p?.avatar_url
            ? <Image source={{ uri: p.avatar_url }} style={styles.matchAvatarImg} />
            : <View style={styles.matchAvatar}>
                <Text style={styles.matchAvatarText}>{(p?.user_name || '?').slice(0, 1).toUpperCase()}</Text>
              </View>}
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.matchName}>{p?.user_name || '用户'}</Text>
          <Text style={styles.matchSub} numberOfLines={1}>想加你为好友</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Pressable
            onPress={() => declineRequest(m)}
            disabled={acting}
            style={({ pressed }) => [styles.requestDeclineBtn, pressed && styles.pressed, acting && { opacity: 0.5 }]}
          >
            <Text style={styles.requestDeclineBtnText}>拒绝</Text>
          </Pressable>
          <Pressable
            onPress={() => acceptRequest(m)}
            disabled={acting}
            style={({ pressed }) => [styles.requestAcceptBtn, pressed && styles.pressed, acting && { opacity: 0.7 }]}
          >
            {acting
              ? <ActivityIndicator color="#fff" size="small" />
              : <Text style={styles.requestAcceptBtnText}>接受</Text>}
          </Pressable>
        </View>
      </View>
    );
  }

  /** 我发出的待审核请求：只显示"等待对方同意 + 撤回"按钮 */
  function renderOutgoingRequest(m: Match) {
    const p = m.other_profile;
    const acting = actingRequestId === m.id;
    return (
      <View style={styles.matchCard}>
        <Pressable onPress={() => openUserProfile(m.other_user_id, matchProfileToHero(p))} hitSlop={6}>
          {p?.avatar_url
            ? <Image source={{ uri: p.avatar_url }} style={styles.matchAvatarImg} />
            : <View style={styles.matchAvatar}>
                <Text style={styles.matchAvatarText}>{(p?.user_name || '?').slice(0, 1).toUpperCase()}</Text>
              </View>}
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.matchName}>{p?.user_name || '用户'}</Text>
          <Text style={styles.matchSub} numberOfLines={1}>等待对方同意…</Text>
        </View>
        <Pressable
          onPress={() => declineRequest(m)}
          disabled={acting}
          style={({ pressed }) => [styles.requestDeclineBtn, pressed && styles.pressed, acting && { opacity: 0.5 }]}
        >
          <Text style={styles.requestDeclineBtnText}>撤回</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} hitSlop={8} style={({ pressed }) => [pressed && styles.pressed]}>
          <Text style={styles.backText}>{'<'}</Text>
        </Pressable>
        <Text style={styles.title}>{mode === 'todayMatch' ? '今日匹配' : '我的伯乐'}</Text>
        {mode === 'full' ? (
          <Pressable
            onPress={() => setAddFriendOpen(true)}
            hitSlop={8}
            style={({ pressed }) => [styles.addFriendBtn, pressed && styles.pressed]}
          >
            <Text style={styles.addFriendBtnText}>+ 加好友</Text>
          </Pressable>
        ) : (
          // 占位，保持标题居中
          <View style={{ width: 64 }} />
        )}
      </View>

      {/* "今日匹配"模式：合并 received + initiated 中今天的，按最近时间倒序 */}
      {mode === 'todayMatch' && (() => {
        const todayList = matches
          .filter((m) => m.match_date === today && !m.is_friend)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        if (loading) {
          return (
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
          );
        }
        if (todayList.length === 0) {
          return (
            <View style={styles.center}>
              <Text style={{ fontSize: 32, marginBottom: 16 }}>🌸</Text>
              <Text style={styles.emptyTitle}>今天还没有同频的人</Text>
              <Text style={styles.emptySub}>
                完成今日路线打卡后{'\n'}帮你找今天去过同样地方的 TA
              </Text>
            </View>
          );
        }
        return (
          <FlatList
            data={todayList}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: 16, gap: 12 }}
            removeClippedSubviews
            initialNumToRender={10}
            maxToRenderPerBatch={8}
            windowSize={7}
            ListHeaderComponent={
              <Text style={styles.todayHeader}>共 {todayList.length} 位 · 今天和你去过同样的地方</Text>
            }
            renderItem={({ item }) => renderMatchRow(item)}
          />
        );
      })()}

      {/* 主 Tab：心动匹配 / 通讯录（仅 'full' 模式） */}
      {mode === 'full' && (() => {
        // 红点分发：- 自动匹配的人发的消息 → 心动匹配 Tab
        //          - 朋友发的消息 + 收到的好友请求 → 通讯录 Tab
        const romanceUnread = receivedUnread + initiatedUnread;
        const contactsUnread = friendUnread + incomingRequests.length;
        return (
          <View style={styles.mainTabBar}>
            <Pressable onPress={() => setMainTab('romance')} style={styles.mainTab}>
              <View style={styles.mainTabRow}>
                <Text style={[styles.mainTabText, mainTab === 'romance' && styles.mainTabTextActive]}>💖 心动匹配</Text>
                {romanceUnread > 0 && (
                  <View style={styles.mainTabDot}>
                    <Text style={styles.mainTabDotText}>{romanceUnread > 99 ? '99+' : romanceUnread}</Text>
                  </View>
                )}
              </View>
              {mainTab === 'romance' && <View style={styles.mainTabUnderline} />}
            </Pressable>
            <Pressable onPress={() => setMainTab('contacts')} style={styles.mainTab}>
              <View style={styles.mainTabRow}>
                <Text style={[styles.mainTabText, mainTab === 'contacts' && styles.mainTabTextActive]}>📒 通讯录</Text>
                {contactsUnread > 0 && (
                  <View style={styles.mainTabDot}>
                    <Text style={styles.mainTabDotText}>{contactsUnread > 99 ? '99+' : contactsUnread}</Text>
                  </View>
                )}
              </View>
              {mainTab === 'contacts' && <View style={styles.mainTabUnderline} />}
            </Pressable>
          </View>
        );
      })()}

      {mode === 'full' && mainTab === 'romance' && (
        <>
          {/* 心动匹配子 Tab */}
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
          ) : romanceList.length === 0 ? (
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
              data={romanceList}
              keyExtractor={(m) => m.id}
              contentContainerStyle={{ padding: 16, gap: 12 }}
              removeClippedSubviews
              initialNumToRender={10}
              maxToRenderPerBatch={8}
              windowSize={7}
              renderItem={({ item }) => renderMatchRow(item)}
            />
          )}
        </>
      )}

      {mode === 'full' && mainTab === 'contacts' && (
        loading ? (
          <View style={{ padding: 16, gap: 12 }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[styles.matchCard, styles.skeletonCard]}>
                <View style={styles.skeletonAvatar} />
                <View style={{ flex: 1, gap: 8 }}>
                  <View style={[styles.skeletonLine, { width: '40%' }]} />
                  <View style={[styles.skeletonLine, { width: '70%', height: 10 }]} />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
            {/* 顶部统计条：未读分布 */}
            {(friendUnread + receivedUnread + initiatedUnread) > 0 && (
              <View style={styles.contactsStat}>
                <Text style={styles.contactsStatText}>
                  📬 共 {friendUnread + receivedUnread + initiatedUnread} 条新消息
                  {friendUnread > 0 ? `  ·  朋友 ${friendUnread}` : ''}
                  {receivedUnread > 0 ? `  ·  匹配到的人 ${receivedUnread}` : ''}
                  {initiatedUnread > 0 ? `  ·  被匹配到的人 ${initiatedUnread}` : ''}
                </Text>
              </View>
            )}

            {/* 收到的好友请求：有数据才显示。红点直接用 list.length（每条都需要处理） */}
            {incomingRequests.length > 0 && renderContactGroup(
              'requests',
              '🛎 好友请求',
              incomingRequests,
              '没有待处理的好友请求',
              renderIncomingRequest,
              incomingRequests.length,
            )}
            {outgoingRequests.length > 0 && renderContactGroup(
              'outgoing',
              '⏳ 我发出的请求',
              outgoingRequests,
              '没有发出的请求',
              renderOutgoingRequest,
            )}
            {renderContactGroup('friends', '🤝 朋友', friendList, '通过右上角"+ 加好友"搜索昵称就能加进来')}
            {renderContactGroup('received', '💖 匹配到的人', receivedList, '还没有人因为足迹相同而匹配到你')}
            {renderContactGroup('initiated', '✨ 被匹配到的人', initiatedList, '完成今日路线打卡后点开始匹配，会出现在这里')}
          </ScrollView>
        )
      )}

      {/* ➕ 加好友 Modal */}
      <Modal visible={addFriendOpen} transparent animationType="slide" onRequestClose={() => setAddFriendOpen(false)}>
        <View style={styles.inviteModalRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setAddFriendOpen(false)} />
          <View style={styles.inviteModalCard}>
            <Text style={styles.inviteModalTitle}>➕ 添加好友</Text>
            <Text style={styles.inviteModalSub}>输入对方的昵称（user_name），找到 TA 后直接打招呼</Text>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TextInput
                style={[styles.inviteFieldInput, { flex: 1, marginTop: 0 }]}
                placeholder="对方昵称"
                placeholderTextColor={C.muted}
                value={addFriendQuery}
                onChangeText={setAddFriendQuery}
                onSubmitEditing={runFriendSearch}
                returnKeyType="search"
                autoCapitalize="none"
                maxLength={40}
              />
              <Pressable
                onPress={runFriendSearch}
                disabled={addFriendSearching}
                style={({ pressed }) => [styles.inviteSubmitBtn, { paddingHorizontal: 18 }, pressed && styles.pressed, addFriendSearching && { opacity: 0.6 }]}
              >
                {addFriendSearching
                  ? <ActivityIndicator color="#fff" size="small" />
                  : <Text style={styles.inviteSubmitBtnText}>搜索</Text>}
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 320, marginTop: 12 }} keyboardShouldPersistTaps="handled">
              {addFriendQuery.trim() && !addFriendSearching && addFriendResults.length === 0 ? (
                <Text style={styles.addFriendEmpty}>没有找到相关用户～换个关键词试试</Text>
              ) : addFriendResults.map((p) => {
                const acting = addFriendActing === p.id;
                return (
                  <View key={p.id} style={styles.addFriendRow}>
                    {p.avatar_url ? (
                      <Image source={{ uri: p.avatar_url }} style={styles.addFriendAvatar} />
                    ) : (
                      <View style={[styles.addFriendAvatar, styles.addFriendAvatarPh]}>
                        <Text style={styles.addFriendAvatarPhText}>
                          {(p.user_name || '?').slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.addFriendName}>{p.user_name || '匿名用户'}</Text>
                      {!!p.bio && <Text style={styles.addFriendBio} numberOfLines={1}>{p.bio}</Text>}
                    </View>
                    <Pressable
                      onPress={() => addFriendAndOpen(p)}
                      disabled={!!addFriendActing}
                      style={({ pressed }) => [styles.addFriendActBtn, pressed && styles.pressed, acting && { opacity: 0.6 }]}
                    >
                      {acting
                        ? <ActivityIndicator color="#fff" size="small" />
                        : <Text style={styles.addFriendActBtnText}>添加</Text>}
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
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
  chatHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  chatHeaderMore: { paddingHorizontal: 4 },
  chatHeaderMoreText: { fontSize: 22, color: C.muted, fontWeight: '700', lineHeight: 22 },
  chatHeaderInner: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginHorizontal: 12 },
  chatHeaderAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F3E8FF' },
  chatHeaderAvatarPlaceholder: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FBCFE8', alignItems: 'center', justifyContent: 'center' },
  chatHeaderAvatarText: { color: C.primary, fontWeight: '700' },

  // 主 Tab（心动匹配 / 通讯录）
  mainTabBar: { flexDirection: 'row', justifyContent: 'center', gap: 32, paddingVertical: 8, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: C.border },
  mainTab: { alignItems: 'center', paddingVertical: 6 },
  mainTabRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mainTabText: { fontSize: 15, color: C.muted, fontWeight: '600' },
  mainTabTextActive: { color: C.primary, fontWeight: '800' },
  mainTabUnderline: { marginTop: 4, height: 3, width: 28, borderRadius: 2, backgroundColor: C.primary },
  mainTabDot: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  mainTabDotText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  // "今日匹配"模式的列表顶部说明
  todayHeader: { fontSize: 12, color: C.muted, marginBottom: 6, textAlign: 'center' },

  // 通讯录分组
  groupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingVertical: 4 },
  groupChevron: { fontSize: 12, color: C.muted, width: 12, textAlign: 'center' },
  groupLabel: { fontSize: 13, fontWeight: '700', color: C.text },
  groupCount: { fontSize: 12, color: C.muted, fontWeight: '600' },
  groupDot: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', marginLeft: 4 },
  groupDotText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  groupEmpty: { fontSize: 12, color: C.muted, fontStyle: 'italic', paddingVertical: 12, paddingHorizontal: 4 },
  contactsStat: { backgroundColor: '#FFF0F6', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 14, borderWidth: 1, borderColor: C.border },
  contactsStatText: { fontSize: 12, color: C.primary, fontWeight: '600' },

  // 好友请求行的接受/拒绝按钮
  requestAcceptBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, backgroundColor: C.primary, minWidth: 56, alignItems: 'center' },
  requestAcceptBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  requestDeclineBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg, minWidth: 56, alignItems: 'center' },
  requestDeclineBtnText: { color: C.muted, fontSize: 12, fontWeight: '600' },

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
  bubbleFailed: { opacity: 0.75 },
  mineBubbleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sendFailedMark: { width: 20, height: 20, borderRadius: 10, backgroundColor: C.danger, color: '#fff', textAlign: 'center', fontWeight: '900', lineHeight: 20 },
  bubbleText: { fontSize: 15, color: C.text, lineHeight: 22 },
  bubbleTextMine: { color: '#fff' },
  bubbleTime: { fontSize: 11, color: C.muted, marginTop: 4, marginHorizontal: 4 },

  inputBar: { flexDirection: 'row', padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.card, alignItems: 'center' },
  msgInput: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 10 : 8, fontSize: 15, color: C.text, backgroundColor: C.inputBg },
  sendBtn: { backgroundColor: C.primary, paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center' },
  sendBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  inviteIconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFF0F6', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border },
  inviteIconBtnText: { fontSize: 20 },
  // 邀请卡片（消息泡泡）
  inviteCard: { backgroundColor: '#FFF0F6', borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 12, gap: 4 },
  inviteCardLabel: { fontSize: 11, color: C.primary, fontWeight: '700' },
  inviteCardPlace: { fontSize: 15, color: C.text, fontWeight: '700', marginTop: 2 },
  inviteCardTime: { fontSize: 13, color: C.muted },
  inviteCardNote: { fontSize: 13, color: C.text, fontStyle: 'italic', marginTop: 4 },
  inviteAcceptBtn: { backgroundColor: C.primary, borderRadius: 10, paddingVertical: 8, alignItems: 'center', marginTop: 8 },
  inviteAcceptBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  inviteSentTip: { fontSize: 11, color: C.muted, marginTop: 6, fontStyle: 'italic' },
  // 邀请 Modal
  inviteModalRoot: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  inviteModalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 32 },
  inviteModalTitle: { fontSize: 17, fontWeight: '800', color: C.text },
  inviteModalSub: { fontSize: 13, color: C.muted, marginTop: 4 },
  inviteLocChip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg, marginRight: 8 },
  inviteLocChipActive: { backgroundColor: C.primary, borderColor: C.primary },
  inviteLocChipText: { fontSize: 13, color: C.text, fontWeight: '600' },
  inviteLocChipTextActive: { color: '#fff' },
  inviteFieldLabel: { fontSize: 12, color: C.muted, fontWeight: '600', marginTop: 8, marginBottom: 4 },
  inviteFieldInput: { backgroundColor: C.inputBg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: C.text, borderWidth: 1, borderColor: C.border, textAlignVertical: 'top' },
  inviteCancelBtn: { flex: 1, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border, alignItems: 'center', backgroundColor: C.inputBg },
  inviteCancelBtnText: { color: C.text, fontSize: 14, fontWeight: '600' },
  inviteSubmitBtn: { flex: 2, paddingVertical: 12, borderRadius: 12, backgroundColor: C.primary, alignItems: 'center' },
  inviteSubmitBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },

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

  // ➕ 加好友
  addFriendBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, backgroundColor: C.primary },
  addFriendBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  addFriendEmpty: { textAlign: 'center', color: C.muted, fontSize: 13, paddingVertical: 24 },
  addFriendRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#FCE7F3' },
  addFriendAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.border },
  addFriendAvatarPh: { alignItems: 'center', justifyContent: 'center' },
  addFriendAvatarPhText: { color: C.primary, fontSize: 14, fontWeight: '700' },
  addFriendName: { fontSize: 14, fontWeight: '700', color: C.text },
  addFriendBio: { fontSize: 12, color: C.muted, marginTop: 2 },
  addFriendActBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 14, backgroundColor: C.primary, minWidth: 64, alignItems: 'center' },
  addFriendActBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },

  pressed: { opacity: 0.85 },
});
