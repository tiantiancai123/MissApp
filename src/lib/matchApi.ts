import type { SupabaseClient } from '@supabase/supabase-js';
import { distanceMeters } from './checkinApi';
import { loadProfiles, type Profile } from './profileApi';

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
};

export type Message = {
  id: string;
  match_id: string;
  sender_id: string;
  sender_name: string | null;
  sender_avatar: string | null;
  body: string;
  created_at: string;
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

/** 获取过去 N 天的起始 ISO 日期字符串（UTC） */
function daysAgoISO(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString();
}

/**
 * 触发匹配：
 *   - 过去 7 天内，双方都在 500m 内对「计划地点」打过卡（plan_location_id 非空）
 *   - 只考虑对方 visibility != 'hidden' 的用户
 *   - 当前用户也必须 visibility != 'hidden'，否则直接跳过
 *   - 返回诊断信息 + 这次"新"建的匹配的对方 id（用于弹窗）
 */
export async function triggerMatching(
  supabase: SupabaseClient,
  userId: string,
  today: string,
): Promise<MatchDebugInfo> {
  const debug: MatchDebugInfo = {
    myCount: 0, othersCount: 0, matchedUsers: 0, inserted: 0,
    newlyCreated: [], reunited: [], insertErrors: [],
  };

  // 0. 我是否隐身？
  const { data: me } = await supabase
    .from('profiles').select('visibility').eq('id', userId).maybeSingle();
  if (me?.visibility === 'hidden') {
    console.log('[match] 我处于隐身模式，不参与匹配');
    return debug;
  }

  // 匹配窗口：仅"今天"（UTC 0 点之后），不再用过去 7 天。
  // 共同足迹（loadMatchTimeline）继续用 7 天，所以匹配收紧不影响"我俩去过的相同地方"展示。
  const todayStartISO = `${today}T00:00:00.000Z`;

  // 1. 查当前用户「今天的计划地点打卡」
  const { data: myCheckins, error: myErr } = await supabase
    .from('checkins')
    .select('lat, lng, plan_location_id, place_name, checked_at')
    .eq('user_id', userId)
    .not('plan_location_id', 'is', null)
    .gte('checked_at', todayStartISO);
  debug.myCount = myCheckins?.length || 0;
  debug.myErr = myErr?.message;
  console.log('[match] myCheckins', { count: debug.myCount, err: debug.myErr, window: 'today' });
  if (!myCheckins?.length) return debug;

  // 2. 查其他人「今天的计划地点打卡」
  const { data: othersCheckins, error: othersErr } = await supabase
    .from('checkins')
    .select('user_id, lat, lng, plan_location_id, place_name, checked_at')
    .neq('user_id', userId)
    .not('plan_location_id', 'is', null)
    .gte('checked_at', todayStartISO);
  debug.othersCount = othersCheckins?.length || 0;
  debug.othersErr = othersErr?.message;
  console.log('[match] othersCheckins', { count: debug.othersCount, err: debug.othersErr });
  if (!othersCheckins?.length) return debug;

  // 3. 与我 500m 内打过同类计划地点的用户
  const matchedUserIds = new Set<string>();
  for (const mine of myCheckins) {
    for (const other of othersCheckins) {
      const dist = distanceMeters(mine.lat, mine.lng, other.lat, other.lng);
      if (dist < 500) matchedUserIds.add(other.user_id);
    }
  }
  debug.matchedUsers = matchedUserIds.size;
  console.log('[match] matched user count:', matchedUserIds.size, [...matchedUserIds]);
  if (!matchedUserIds.size) return debug;

  // 3.5 过滤掉隐身用户
  const userIds = [...matchedUserIds];
  const { data: visProfiles } = await supabase
    .from('profiles').select('id, visibility').in('id', userIds);
  const hiddenSet = new Set((visProfiles || []).filter((p) => p.visibility === 'hidden').map((p) => p.id));
  const visibleIds = userIds.filter((id) => !hiddenSet.has(id));

  // 4. 查已存在的 matches。两个用途：
  //    a) (ua, ub, today) 已经存在 → 今天就不再算"新创建"
  //    b) (ua, ub, ANY_date) 在历史里出现过（不限 today）→ 标记为"再次相遇"，UI 弹温和提示
  const { data: existing } = await supabase
    .from('matches')
    .select('id, user_a, user_b, match_date')
    .or(`user_a.eq.${userId},user_b.eq.${userId}`);
  const existingTodayKey = new Set((existing || []).map((m) => {
    const pair = [m.user_a, m.user_b].sort().join('_');
    return `${pair}_${m.match_date}`;
  }));
  /** 历史上"任何日期"和我匹配过的对方 user_id（不限今天） */
  const historyOtherIds = new Set(
    (existing || []).map((m) => (m.user_a === userId ? m.user_b : m.user_a)),
  );

  for (const otherId of visibleIds) {
    const [ua, ub] = userId < otherId ? [userId, otherId] : [otherId, userId];
    const key = `${[ua, ub].sort().join('_')}_${today}`;
    const alreadyExists = existingTodayKey.has(key);

    const { error: upErr } = await supabase
      .from('matches')
      .upsert(
        { user_a: ua, user_b: ub, match_date: today, initiated_by: userId },
        { onConflict: 'user_a,user_b,match_date', ignoreDuplicates: true },
      );
    if (upErr) {
      debug.insertErrors.push(upErr.message);
      console.warn('[match] upsert 失败', { ua, ub, error: upErr.message });
    } else {
      debug.inserted += 1;
      if (!alreadyExists) {
        debug.newlyCreated.push(otherId);
        // 历史上和这个人有过任意日期的 match → 标记为"再次相遇"
        if (historyOtherIds.has(otherId)) debug.reunited.push(otherId);
      }
    }
  }
  return debug;
}

/** 加载当前用户的所有匹配（带对方 profile、未读数、最后一条消息） */
export async function loadMyMatches(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ matches: Match[]; error: Error | null }> {
  const { data, error } = await supabase
    .from('matches')
    .select('*')
    .or(`user_a.eq.${userId},user_b.eq.${userId}`)
    .order('created_at', { ascending: false });

  if (error) return { matches: [], error };
  if (!data?.length) return { matches: [], error: null };

  const otherIds = data.map((m) => (m.user_a === userId ? m.user_b : m.user_a));
  const profileMap = await loadProfiles(supabase, [...new Set(otherIds)]);

  // 并行查 last_read_at 和 最近消息
  const matchIds = data.map((m) => m.id);
  const [readsRes, msgsRes] = await Promise.all([
    supabase.from('match_reads').select('match_id, last_read_at').eq('user_id', userId).in('match_id', matchIds),
    supabase.from('messages').select('match_id, sender_id, body, created_at').in('match_id', matchIds).order('created_at', { ascending: false }),
  ]);
  const lastReadMap: Record<string, string> = {};
  for (const r of readsRes.data || []) lastReadMap[r.match_id] = r.last_read_at;

  const lastMsgMap: Record<string, { body: string; created_at: string; sender_id: string }> = {};
  const unreadMap: Record<string, number> = {};
  for (const m of msgsRes.data || []) {
    if (!lastMsgMap[m.match_id]) lastMsgMap[m.match_id] = { body: m.body, created_at: m.created_at, sender_id: m.sender_id };
    if (m.sender_id !== userId) {
      const lastRead = lastReadMap[m.match_id];
      if (!lastRead || new Date(m.created_at) > new Date(lastRead)) {
        unreadMap[m.match_id] = (unreadMap[m.match_id] || 0) + 1;
      }
    }
  }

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
    };
  });

  return { matches, error: null };
}

/** 统计当前用户"所有匹配"中的未读总数（首页红点专用，比 loadMyMatches 轻 3-4 倍） */
export async function loadTotalUnread(
  supabase: SupabaseClient,
  userId: string,
): Promise<number> {
  const { data: matches } = await supabase
    .from('matches')
    .select('id')
    .or(`user_a.eq.${userId},user_b.eq.${userId}`);
  if (!matches?.length) return 0;

  const matchIds = matches.map((m: any) => m.id);

  const [readsRes, msgsRes] = await Promise.all([
    supabase
      .from('match_reads')
      .select('match_id, last_read_at')
      .eq('user_id', userId)
      .in('match_id', matchIds),
    supabase
      .from('messages')
      .select('match_id, sender_id, created_at')
      .in('match_id', matchIds)
      .neq('sender_id', userId),
  ]);

  const lastReadMap: Record<string, string> = {};
  for (const r of readsRes.data || []) lastReadMap[r.match_id] = r.last_read_at;

  let total = 0;
  for (const m of msgsRes.data || []) {
    const lr = lastReadMap[m.match_id];
    if (!lr || new Date(m.created_at) > new Date(lr)) total++;
  }
  return total;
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

/** 找出某个匹配里"双方都打过卡"的计划地点（用于匹配详情 timeline） */
/**
 * 加载两人 7 天内的"共同去过的地方"。
 *
 * 旧实现的 bug：对每对 (我 checkin × TA checkin) 做距离 < 500m 比较，
 * 一个对方的 checkin 可能距离我多个不同地点都 < 500m，于是被展开成
 * "TA 在 RE GARDEN / 瑞幸 等多个地点都是同一时间打卡"的假象。
 *
 * 正确逻辑：先把双方的 checkins **按地点聚合（同一 place_name 取最近一次）**，
 * 再做交集。这样每个共同地点只出现一行，时间也是各自在该地点的最近一次打卡。
 */
export async function loadMatchTimeline(
  supabase: SupabaseClient,
  match: { user_a: string; user_b: string },
): Promise<Array<{ place_name: string; lat: number; lng: number; my_at: string; their_at: string }>> {
  const sevenDaysAgo = daysAgoISO(7);
  const [aRes, bRes] = await Promise.all([
    supabase.from('checkins').select('place_name, lat, lng, checked_at')
      .eq('user_id', match.user_a).not('plan_location_id', 'is', null).gte('checked_at', sevenDaysAgo),
    supabase.from('checkins').select('place_name, lat, lng, checked_at')
      .eq('user_id', match.user_b).not('plan_location_id', 'is', null).gte('checked_at', sevenDaysAgo),
  ]);

  type Bucket = { place_name: string; lat: number; lng: number; latest: string };
  const aggregateByPlace = (rows: Array<{ place_name: string; lat: number; lng: number; checked_at: string }> | null) => {
    const map = new Map<string, Bucket>();
    for (const r of rows || []) {
      const key = (r.place_name || '').trim();
      if (!key) continue;
      const cur = map.get(key);
      if (!cur || r.checked_at > cur.latest) {
        map.set(key, { place_name: key, lat: r.lat, lng: r.lng, latest: r.checked_at });
      }
    }
    return map;
  };

  const myByPlace = aggregateByPlace(aRes.data);
  const theirByPlace = aggregateByPlace(bRes.data);

  // 取共同 place_name；每个地点用各自的最新一次时间
  const pairs: Array<{ place_name: string; lat: number; lng: number; my_at: string; their_at: string }> = [];
  for (const [name, mine] of myByPlace) {
    const theirs = theirByPlace.get(name);
    if (!theirs) continue;
    pairs.push({
      place_name: name,
      lat: mine.lat,
      lng: mine.lng,
      my_at: mine.latest,
      their_at: theirs.latest,
    });
  }
  // 按"我俩中较新的那一次"倒序排，最近的共同去过的排最上面
  pairs.sort((a, b) => {
    const ax = a.my_at > a.their_at ? a.my_at : a.their_at;
    const bx = b.my_at > b.their_at ? b.my_at : b.their_at;
    return bx.localeCompare(ax);
  });
  return pairs;
}

/** 加载某个匹配的消息（带头像和昵称） */
export async function loadMessages(
  supabase: SupabaseClient,
  matchId: string,
): Promise<{ messages: Message[]; error: Error | null }> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('match_id', matchId)
    .order('created_at', { ascending: true });
  if (error) return { messages: [], error };

  const senderIds = [...new Set((data || []).map((m) => m.sender_id))];
  const profileMap = await loadProfiles(supabase, senderIds);

  return {
    messages: (data || []).map((m) => ({
      ...m,
      sender_name: profileMap[m.sender_id]?.user_name || '用户',
      sender_avatar: profileMap[m.sender_id]?.avatar_url || null,
    })),
    error: null,
  };
}

/** 删除一个匹配（会把 messages / match_reads 也级联删除） */
export async function deleteMatch(
  supabase: SupabaseClient,
  matchId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('matches').delete().eq('id', matchId);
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
  const { error } = await supabase
    .from('messages')
    .insert({ match_id: matchId, sender_id: senderId, body: t });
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
