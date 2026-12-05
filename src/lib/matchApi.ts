import { loadChatPage } from "./chatPages";
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadProfiles, type Profile } from './profileApi';
import { getLocalDayRange } from './localDay';

export type MatchUserSettings = {
  match_id: string;
  user_id: string;
  deleted_at: string | null;
  muted: boolean;
  pinned: boolean;
  background_url: string | null;
  background_preset: string | null;
  created_at: string;
  updated_at: string;
};

export type Match = {
  id: string;
  user_a: string;
  user_b: string;
  match_date: string;
  initiated_by: string | null;
  /** 是否是"通讯录主动加好友"创建的 match。自动匹配产生的为 false。 */
  is_friend: boolean;
  /**
   * 朋友请求状态：
   *   - null       = 已生效（可以聊天）
   *   - 'pending'  = 由 initiated_by 那一方向 **对方** 发起的好友请求，等待对方接受
   *   - 'declined' = 被对方拒绝
   */
  friend_status: 'pending' | 'declined' | null;
  created_at: string;
  /** 对方用户 id（便捷字段） */
  other_user_id: string;
  /** 对方资料 */
  other_profile: Profile | null;
  /** 我方视角：是我发起的还是对方发起的 */
  direction: 'initiated' | 'received';
  /**
   * 我方视角的关系类型：
   *   - 'friend'   ：通讯录里手动加的朋友（is_friend=true）
   *   - 'initiated'：被我自动匹配上的（我先打卡）
   *   - 'received' ：自动匹配到我的（对方先打卡）
   */
  kind: 'friend' | 'initiated' | 'received';
  /** 未读对方发来的消息数 */
  unread: number;
  /** 最近一条消息预览（可选） */
  last_message?: { body: string; created_at: string; sender_id: string } | null;
  user_settings?: MatchUserSettings | null;
  is_blocked_by_me?: boolean;
};

export type Message = {
  id: string;
  match_id: string;
  sender_id: string;
  sender_name: string | null;
  sender_avatar: string | null;
  body: string;
  created_at: string;
  localStatus?: 'sending' | 'sent' | 'failed';
  localError?: string;
};

export type MatchDebugInfo = {
  myCount: number;
  myErr?: string;
  othersCount: number;
  othersErr?: string;
  matchedUsers: number;
  inserted: number;
  newlyCreated: string[]; // 这次新创建的 match 的对方 user_id 列表（用于 It's a Match 弹窗）
  /**
   * "再次相遇"：今天匹配到的人当中，那些"之前就已经在我的匹配列表里"的对方 user_id。
   * 这种情况下 UI 应该弹一个温和提示（"TA 已在你的匹配列表里"），而不是高亮的 "It's a Match"。
   */
  reunited: string[];
  insertErrors: string[];
};

/**
 * 触发匹配（v2 / 服务端实现）：
 *
 * 旧实现（v1 / 客户端 O(N×M)）：
 *   1) 客户端拉"全站今日 plan_location 打卡"——其他人坐标也被发到了客户端，**隐私差**
 *   2) for me × for other 距离比较，全站量级一上来手机就废
 *   3) 还得再拉 profiles 过滤隐身用户、再拉 matches 判重，前后 4 个查询串行
 *
 * 新实现（v2 / Postgres RPC）：
 *   - 直接 supabase.rpc('rpc_trigger_match', { p_today })
 *   - 服务端用 SECURITY DEFINER + auth.uid() 鉴权，只对当前用户操作
 *   - 距离用手写 Haversine 在 SQL 里一次性算完，**不向客户端泄露任何陌生人坐标**
 *   - 返回值结构与旧 MatchDebugInfo 完全一致，所以调用方 0 改动
 *
 * 注意：userId 参数保留只是为了不破坏外部签名；真正的 user 由服务端 auth.uid() 决定，
 *       传一个错的 userId 在服务端会被自动忽略。
 */
export async function triggerMatching(
  supabase: SupabaseClient,
  userId: string,
  today: string,
): Promise<MatchDebugInfo> {
  void userId; // 占位避免 unused 警告；实际由服务端 auth.uid() 决定
  const empty: MatchDebugInfo = {
    myCount: 0, othersCount: 0, matchedUsers: 0, inserted: 0,
    newlyCreated: [], reunited: [], insertErrors: [],
  };

  // today 是**本地**日历日（getLocalDay）；同时把本地 0 点（带时区）传给服务端，
  // 否则 SQL 里 'YYYY-MM-DD'::timestamptz 会被当成 UTC 0 点，国内 00:00–08:00 匹配错日。
  const { start: dayStart } = getLocalDayRange(today);
  const { data, error } = await supabase.rpc('rpc_trigger_match', { p_today: today, p_day_start: dayStart });
  if (error) {
    console.warn('[match] rpc_trigger_match 失败', error);
    return { ...empty, insertErrors: [error.message || '调用失败'] };
  }
  if (!data || typeof data !== 'object') return empty;

  // 服务端返回 jsonb，supabase-js 已自动 parse 为对象
  const d = data as Record<string, unknown>;
  return {
    myCount: Number(d.myCount) || 0,
    othersCount: Number(d.othersCount) || 0,
    matchedUsers: Number(d.matchedUsers) || 0,
    inserted: Number(d.inserted) || 0,
    newlyCreated: Array.isArray(d.newlyCreated) ? d.newlyCreated.map(String) : [],
    reunited: Array.isArray(d.reunited) ? d.reunited.map(String) : [],
    insertErrors: Array.isArray(d.insertErrors) ? d.insertErrors.map(String) : [],
  };
}

/** 加载当前用户的所有匹配（带对方 profile、未读数、最后一条消息） */
export async function loadMyMatches(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ matches: Match[]; error: Error | null }> {
  // 并行：matches + 我屏蔽了哪些用户（拉到后客户端过滤）
  const [matchesRes, blocksRes] = await Promise.all([
    supabase
      .from('matches')
      .select('*')
      .or(`user_a.eq.${userId},user_b.eq.${userId}`)
      .order('created_at', { ascending: false }),
    supabase.from('user_blocks').select('blocked').eq('blocker', userId),
  ]);

  if (matchesRes.error) return { matches: [], error: matchesRes.error };
  const allRows = matchesRes.data || [];
  if (!allRows.length) return { matches: [], error: null };

  const blockedSet = new Set<string>(
    (blocksRes.data || []).map((r: { blocked: string }) => r.blocked),
  );
  const visibleRows = allRows;
  if (!visibleRows.length) return { matches: [], error: null };

  const visibleData = visibleRows;
  const matchIds = visibleData.map((m) => m.id);
  const otherIds = visibleData.map((m) => m.user_a === userId ? m.user_b : m.user_a);
  // These depend only on the match IDs: run together instead of adding three round trips.
  const [settingsRes, { lastMsgMap, unreadMap }, profileMap] = await Promise.all([
    supabase.from('match_user_settings').select('*').eq('user_id', userId).in('match_id', matchIds),
    loadMatchOverview(supabase, userId, matchIds),
    loadProfiles(supabase, [...new Set(otherIds)]),
  ]);
  const settingsMap: Record<string, MatchUserSettings> = {};
  for (const row of (settingsRes.data || []) as MatchUserSettings[]) settingsMap[row.match_id] = row;

  const data = visibleData.filter((m) => {
    const settings = settingsMap[m.id];
    if (!settings?.deleted_at) return true;
    const latest = lastMsgMap[m.id]?.created_at;
    return latest ? new Date(latest) > new Date(settings.deleted_at) : false;
  });
  if (!data.length) return { matches: [], error: null };

  const matches: Match[] = data.map((m) => {
    const otherId = m.user_a === userId ? m.user_b : m.user_a;
    const direction: Match['direction'] = m.initiated_by === userId ? 'initiated' : 'received';
    const kind: Match['kind'] = m.is_friend ? 'friend' : direction;
    return {
      ...m,
      is_friend: !!m.is_friend,
      friend_status: (m.friend_status ?? null) as Match['friend_status'],
      other_user_id: otherId,
      other_profile: profileMap[otherId] || null,
      direction,
      kind,
      unread: unreadMap[m.id] || 0,
      last_message: lastMsgMap[m.id] || null,
      user_settings: settingsMap[m.id] || null,
      is_blocked_by_me: blockedSet.has(otherId),
    };
  });

  return { matches, error: null };
}

type LastMessage = { body: string; created_at: string; sender_id: string };

/**
 * 「最后一条消息 + 未读数」聚合。
 *
 * v2：`rpc_match_overview()` 一次 RTT，服务端 DISTINCT ON (match_id) 取最后一条、
 *     按 match_reads 统计未读，返回行数 = match 数，流量和 match 数线性相关。
 * v1（fallback）：客户端拉 messages 聚合。只在 RPC 不存在时使用，并加 limit 兜底——
 *     Supabase 默认单次最多 1000 行，老做法在聊天量大时会被静默截断导致未读数错。
 */
async function loadMatchOverview(
  supabase: SupabaseClient,
  userId: string,
  matchIds: string[],
): Promise<{ lastMsgMap: Record<string, LastMessage>; unreadMap: Record<string, number> }> {
  const lastMsgMap: Record<string, LastMessage> = {};
  const unreadMap: Record<string, number> = {};
  if (!matchIds.length) return { lastMsgMap, unreadMap };

  const idSet = new Set(matchIds);
  const rpc = await supabase.rpc('rpc_match_overview');
  if (!rpc.error && Array.isArray(rpc.data)) {
    for (const row of rpc.data as Array<{
      match_id: string; last_body: string | null; last_sender_id: string | null;
      last_created_at: string | null; unread: number | string | null;
    }>) {
      if (!idSet.has(row.match_id)) continue;
      if (row.last_body != null && row.last_created_at && row.last_sender_id) {
        lastMsgMap[row.match_id] = { body: row.last_body, created_at: row.last_created_at, sender_id: row.last_sender_id };
      }
      const n = Number(row.unread) || 0;
      if (n > 0) unreadMap[row.match_id] = n;
    }
    return { lastMsgMap, unreadMap };
  }
  console.warn('[match] rpc_match_overview 不可用，退回客户端聚合', rpc.error?.message);

  const [readsRes, msgsRes] = await Promise.all([
    supabase.from('match_reads').select('match_id, last_read_at').eq('user_id', userId).in('match_id', matchIds),
    supabase
      .from('messages')
      .select('match_id, sender_id, body, created_at')
      .in('match_id', matchIds)
      .order('created_at', { ascending: false })
      .limit(1000),
  ]);
  const lastReadMap: Record<string, string> = {};
  for (const r of readsRes.data || []) lastReadMap[r.match_id] = r.last_read_at;
  for (const m of msgsRes.data || []) {
    if (!lastMsgMap[m.match_id]) lastMsgMap[m.match_id] = { body: m.body, created_at: m.created_at, sender_id: m.sender_id };
    if (m.sender_id !== userId) {
      const lastRead = lastReadMap[m.match_id];
      if (!lastRead || new Date(m.created_at) > new Date(lastRead)) {
        unreadMap[m.match_id] = (unreadMap[m.match_id] || 0) + 1;
      }
    }
  }
  return { lastMsgMap, unreadMap };
}

/**
 * 统计当前用户"所有匹配"中的未读总数（首页红点专用）。
 *
 * v1（已淘汰）：先拉 matches.id 列表 → 再拉 match_reads + messages，
 *               客户端把"对方发的 + 比 last_read_at 新"的逐条 count，
 *               match 多了或消息多了流量直接爆。
 * v2（当前）  ：一行 SQL 在数据库内部 join 完直接 count，HTTP 1 次往返、流量几个字节。
 *
 * userId 参数保留只是为了不破坏外部签名（真正的 user 由服务端 auth.uid() 决定）。
 */
export async function loadTotalUnread(
  supabase: SupabaseClient,
  userId: string,
): Promise<number> {
  void userId;
  const { data, error } = await supabase.rpc('rpc_total_unread');
  if (error) {
    console.warn('[match] rpc_total_unread 失败', error);
    return 0;
  }
  // bigint → JS number（实际场景下不会爆 2^53）
  return Number(data) || 0;
}

/** 标记某个匹配已读（进入聊天时调用） */
export async function markMatchRead(
  supabase: SupabaseClient,
  matchId: string,
  userId: string,
): Promise<void> {
  await supabase
    .from('match_reads')
    .upsert({ match_id: matchId, user_id: userId, last_read_at: new Date().toISOString() }, { onConflict: 'match_id,user_id' });
}

/**
 * 加载两人 7 天内的"共同去过的地方"。
 *
 * v1（客户端聚合）：分别拉双方 7 天的 checkins → 客户端按 place_name 聚合 → 取交集 → 排序
 * v2（当前 / RPC）：所有聚合在 SQL 里完成，只回最终结果行，省一半流量。
 *
 * 兼容旧 API：本函数仍按 { user_a, user_b } 签名传入；
 *   服务端的 rpc_match_timeline 直接接收 match_id（更安全），
 *   所以这里先按 (user_a, user_b) 反查 match.id 再调 RPC。
 *   外部调用方的代码都拿得到 match.id（matches 表查出来都有），
 *   下一轮重构可直接把签名改成 matchId 传入，省掉这次反查。
 */
export async function loadMatchTimeline(
  supabase: SupabaseClient,
  match: { user_a: string; user_b: string; id?: string },
): Promise<Array<{ place_name: string; lat: number; lng: number; my_at: string; their_at: string }>> {
  let matchId = match.id;
  if (!matchId) {
    // 兼容老调用方：用 (user_a, user_b) 反查 match.id
    const [ua, ub] = match.user_a < match.user_b
      ? [match.user_a, match.user_b]
      : [match.user_b, match.user_a];
    const { data: row } = await supabase
      .from('matches')
      .select('id')
      .eq('user_a', ua).eq('user_b', ub)
      .order('match_date', { ascending: false })
      .limit(1)
      .maybeSingle();
    matchId = row?.id;
  }
  if (!matchId) return [];

  const { data, error } = await supabase.rpc('rpc_match_timeline', { p_match_id: matchId });
  if (error) {
    console.warn('[match] rpc_match_timeline 失败', error);
    return [];
  }
  // RPC 返回 setof rows；列名 snake_case 直接和 TS 类型对齐
  // timestamptz → 字符串（Supabase 默认 ISO 8601 with timezone）
  return ((data || []) as Array<{
    place_name: string; lat: number; lng: number; my_at: string; their_at: string;
  }>).map((r) => ({
    place_name: r.place_name,
    lat: Number(r.lat),
    lng: Number(r.lng),
    my_at: r.my_at,
    their_at: r.their_at,
  }));
}

/**
 * 加载某个匹配的消息（带头像和昵称）。
 *
 * v2 路径：调用服务端 RPC `rpc_load_messages`，一次 SQL JOIN 拿完
 *   messages + sender_name + sender_avatar，国内端到端只需 ~170ms。
 *
 * v1 路径（fallback）：先 select messages，再 select profiles，两次 RTT。
 *   只在 RPC 不存在（migration 还没 push）或调用失败时使用。
 */
export async function loadMessages(
  supabase: SupabaseClient,
  matchId: string,
): Promise<{ messages: Message[]; error: Error | null }> {
  try { return { messages: await loadChatPage(supabase,"friend",matchId), error: null }; }
  catch (error) { return { messages: [], error: error as Error }; }

}

/**
 * 拉取单条新消息（带发送者信息）。
 *
 * 用途：Realtime INSERT 推过来时，过去要整页重拉 messages + profiles，
 *       现在只查这条新消息所需的 profile（同时 messages 那张表 PK 查询已是
 *       全表最快），两次很轻的查询，体感上"新消息出现"几乎瞬时。
 */
export async function loadOneMessageWithSender(
  supabase: SupabaseClient,
  msgId: string,
): Promise<Message | null> {
  const { data: row, error } = await supabase
    .from('messages')
    .select('*')
    .eq('id', msgId)
    .maybeSingle();
  if (error || !row) return null;
  const profileMap = await loadProfiles(supabase, [row.sender_id]);
  return {
    ...row,
    sender_name: profileMap[row.sender_id]?.user_name || '用户',
    sender_avatar: profileMap[row.sender_id]?.avatar_url || null,
  } as Message;
}

/** 删除一个匹配（会把 messages / match_reads 也级联删除） */
export async function deleteMatch(
  supabase: SupabaseClient,
  matchId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('matches').delete().eq('id', matchId);
  return { error: error as Error | null };
}

export async function deleteChatForMe(
  supabase: SupabaseClient,
  matchId: string,
  userId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('match_user_settings')
    .upsert(
      { match_id: matchId, user_id: userId, deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { onConflict: 'match_id,user_id' },
    );
  return { error: error as Error | null };
}

export async function loadMatchUserSettings(
  supabase: SupabaseClient,
  matchId: string,
  userId: string,
): Promise<{ settings: MatchUserSettings | null; error: Error | null }> {
  const { data, error } = await supabase
    .from('match_user_settings')
    .select('*')
    .eq('match_id', matchId)
    .eq('user_id', userId)
    .maybeSingle();
  return { settings: (data as MatchUserSettings) || null, error: error as Error | null };
}

export async function updateChatBackgroundPreset(
  supabase: SupabaseClient,
  matchId: string,
  userId: string,
  preset: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('match_user_settings')
    .upsert(
      { match_id: matchId, user_id: userId, background_preset: preset, updated_at: new Date().toISOString() },
      { onConflict: 'match_id,user_id' },
    );
  return { error: error as Error | null };
}

export async function sendMessage(
  supabase: SupabaseClient,
  matchId: string,
  senderId: string,
  body: string,
): Promise<{ error: Error | null }> {
  const t = body.trim();
  if (!t) return { error: new Error('消息不能为空') };
  void senderId;
  const { error } = await supabase.rpc('rpc_send_message', { p_match_id: matchId, p_body: t });
  if (!error) return { error: null };
  const message = error.message || '';
  if (message.includes('message_blocked')) {
    return { error: new Error('消息发送失败，对方已拒收。') };
  }
  return { error: error as Error | null };
}

// ===========================================================================
// "今日同行"邀请：复用 messages 表，body 用特殊前缀 + JSON 编码（避免改 schema）
// ===========================================================================

export type CompanionInvite = {
  placeName: string;
  lat: number;
  lng: number;
  /** "15:00" 或空字符串 */
  time: string;
  note: string;
  /** 计划内地点 id（可选） */
  planLocationId?: string | null;
};

const INVITE_PREFIX = '__COMPANION_INVITE__:';

/** 把 invite payload 编码成 message.body */
export function encodeCompanionInvite(p: CompanionInvite): string {
  return `${INVITE_PREFIX}${JSON.stringify(p)}`;
}

/** 尝试把一条 message.body 解析为 invite；失败则返回 null（说明它是普通消息） */
export function parseCompanionInvite(body: string): CompanionInvite | null {
  if (!body || !body.startsWith(INVITE_PREFIX)) return null;
  try {
    const json = JSON.parse(body.slice(INVITE_PREFIX.length));
    if (
      typeof json?.placeName === 'string' &&
      typeof json?.lat === 'number' &&
      typeof json?.lng === 'number'
    ) {
      return {
        placeName: json.placeName,
        lat: json.lat,
        lng: json.lng,
        time: typeof json.time === 'string' ? json.time : '',
        note: typeof json.note === 'string' ? json.note : '',
        planLocationId: typeof json.planLocationId === 'string' ? json.planLocationId : null,
      };
    }
  } catch {}
  return null;
}

/** 发送一条"今日同行"邀请消息（约对方在某地点共同出现） */
export async function sendCompanionInvite(
  supabase: SupabaseClient,
  matchId: string,
  senderId: string,
  invite: CompanionInvite,
): Promise<{ error: Error | null }> {
  if (!invite.placeName.trim()) return { error: new Error('请填写地点名') };
  return sendMessage(supabase, matchId, senderId, encodeCompanionInvite(invite));
}

/* ===========================================================================
 * 「通讯录 / 加好友」相关
 * ===========================================================================
 *   我们没单独的 friends 表，"加好友"= 在 matches 里直接 upsert 一条记录。
 *   这样对方就出现在双方的"我的伯乐"列表里，等同于"足迹自动匹配"产生的关系。
 * ========================================================================= */

/**
 * 按昵称模糊搜索可见的用户（排除自己）。
 *
 * 注意：profiles 表当前只有 user_name 字段，没有 email。如果以后想支持按 email 搜，
 * 需要先在 profiles 表加一列 email 并在注册流程里写入。
 */
export async function searchProfilesByName(
  supabase: SupabaseClient,
  query: string,
  excludeUserId: string,
  limit = 20,
): Promise<{ profiles: Profile[]; error: Error | null }> {
  const q = (query || '').trim();
  if (!q) return { profiles: [], error: null };
  // ilike 大小写不敏感、`%xxx%` 包含匹配
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .ilike('user_name', `%${q}%`)
    .neq('id', excludeUserId)
    .neq('visibility', 'hidden')
    .limit(limit);
  return { profiles: (data || []) as Profile[], error: error as Error | null };
}

/**
 * 「主动加好友」：和对方建立一条 match 记录。
 *
 * - 如果两人**任何日期**都没有 match → 用 today 创建一条新 match，返回 { match, isNew: true }
 * - 如果两人之前已经有过 match（任意日期）→ 不创建新行，直接返回那条最近的 match，{ isNew: false }
 *
 * 这样 UI 调用方可以根据 isNew 决定提示文案（"已添加" vs "TA 已经在你的列表里了"），
 * 然后用 returned match.id 直接打开聊天框。
 */
export async function getOrCreateMatchWith(
  supabase: SupabaseClient,
  meId: string,
  otherId: string,
  today: string,
): Promise<{ match: Match | null; isNew: boolean; error: Error | null }> {
  if (meId === otherId) {
    return { match: null, isNew: false, error: new Error('不能添加自己') };
  }
  const [ua, ub] = meId < otherId ? [meId, otherId] : [otherId, meId];

  // 1. 查任一日期下我俩之间是否已有 match
  const { data: existingRows, error: selErr } = await supabase
    .from('matches')
    .select('*')
    .eq('user_a', ua).eq('user_b', ub)
    .order('created_at', { ascending: false })
    .limit(1);
  if (selErr) return { match: null, isNew: false, error: selErr as Error };

  const buildMatch = async (row: any): Promise<Match> => {
    const profileMap = await loadProfiles(supabase, [otherId]);
    const direction: Match['direction'] = row.initiated_by === meId ? 'initiated' : 'received';
    const kind: Match['kind'] = row.is_friend ? 'friend' : direction;
    return {
      ...row,
      is_friend: !!row.is_friend,
      friend_status: (row.friend_status ?? null) as Match['friend_status'],
      other_user_id: otherId,
      other_profile: profileMap[otherId] || null,
      direction,
      kind,
      unread: 0,
      last_message: null,
    } as Match;
  };

  if (existingRows && existingRows.length > 0) {
    const existing = existingRows[0];
    // 已有记录如果之前是自动匹配产生的 → 把它"升级"成朋友（is_friend=true），
    // 这样它在通讯录里就归到"朋友"分组而不是"匹配到的人"分组。
    if (!existing.is_friend) {
      const { data: upd } = await supabase
        .from('matches')
        .update({ is_friend: true, friend_status: 'pending', initiated_by: meId })
        .eq('id', existing.id)
        .select('*')
        .maybeSingle();
      const match = await buildMatch(upd || { ...existing, is_friend: true, friend_status: 'pending' });
      return { match, isNew: false, error: null };
    }
    const match = await buildMatch(existing);
    return { match, isNew: false, error: null };
  }

  // 2. 没有 → upsert 一条 today 的新 match（标记为朋友 + pending，等对方接受）
  const { data: inserted, error: upErr } = await supabase
    .from('matches')
    .upsert(
      {
        user_a: ua, user_b: ub, match_date: today,
        initiated_by: meId, is_friend: true, friend_status: 'pending',
      },
      { onConflict: 'user_a,user_b,match_date' },
    )
    .select('*')
    .maybeSingle();
  if (upErr || !inserted) {
    return { match: null, isNew: false, error: (upErr || new Error('创建失败')) as Error };
  }
  const match = await buildMatch(inserted);
  return { match, isNew: true, error: null };
}

/** 接受对方发来的好友请求 → 把 friend_status 置为 NULL，双方就都能聊天 */
export async function acceptFriendRequest(
  supabase: SupabaseClient,
  matchId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('matches')
    .update({ friend_status: null })
    .eq('id', matchId);
  return { error: error as Error | null };
}

/**
 * 拒绝对方发来的好友请求。
 *   - 默认会直接 DELETE 掉这条 match，避免"已拒绝"的尴尬残留出现在双方列表里。
 *   - 如果你想保留记录用于后续判断（比如禁止重复加），可以改成 update friend_status='declined'。
 */
export async function declineFriendRequest(
  supabase: SupabaseClient,
  matchId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('matches').delete().eq('id', matchId);
  return { error: error as Error | null };
}
