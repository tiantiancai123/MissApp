import type { SupabaseClient } from '@supabase/supabase-js';
import { distanceMeters } from './checkinApi';
import { loadProfiles, type Profile } from './profileApi';

export type Match = {
  id: string;
  user_a: string;
  user_b: string;
  match_date: string;
  initiated_by: string | null;
  created_at: string;
  /** 对方用户 id（便捷字段） */
  other_user_id: string;
  /** 对方资料 */
  other_profile: Profile | null;
  /** 我方视角：是我发起的还是对方发起的 */
  direction: 'initiated' | 'received';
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
    newlyCreated: [], insertErrors: [],
  };

  // 0. 我是否隐身？
  const { data: me } = await supabase
    .from('profiles').select('visibility').eq('id', userId).maybeSingle();
  if (me?.visibility === 'hidden') {
    console.log('[match] 我处于隐身模式，不参与匹配');
    return debug;
  }

  const sevenDaysAgo = daysAgoISO(7);

  // 1. 查当前用户近 7 天「计划地点打卡」
  const { data: myCheckins, error: myErr } = await supabase
    .from('checkins')
    .select('lat, lng, plan_location_id, place_name, checked_at')
    .eq('user_id', userId)
    .not('plan_location_id', 'is', null)
    .gte('checked_at', sevenDaysAgo);
  debug.myCount = myCheckins?.length || 0;
  debug.myErr = myErr?.message;
  console.log('[match] myCheckins', { count: debug.myCount, err: debug.myErr });
  if (!myCheckins?.length) return debug;

  // 2. 查近 7 天其他人「计划地点打卡」
  const { data: othersCheckins, error: othersErr } = await supabase
    .from('checkins')
    .select('user_id, lat, lng, plan_location_id, place_name, checked_at')
    .neq('user_id', userId)
    .not('plan_location_id', 'is', null)
    .gte('checked_at', sevenDaysAgo);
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

  // 4. 查已存在的 matches，避免把别人发起的变成"我发起的"
  const { data: existing } = await supabase
    .from('matches')
    .select('id, user_a, user_b, match_date')
    .or(`user_a.eq.${userId},user_b.eq.${userId}`);
  const existingKey = new Set((existing || []).map((m) => {
    const pair = [m.user_a, m.user_b].sort().join('_');
    return `${pair}_${m.match_date}`;
  }));

  for (const otherId of visibleIds) {
    const [ua, ub] = userId < otherId ? [userId, otherId] : [otherId, userId];
    const key = `${[ua, ub].sort().join('_')}_${today}`;
    const alreadyExists = existingKey.has(key);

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
      if (!alreadyExists) debug.newlyCreated.push(otherId);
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
    return {
      ...m,
      other_user_id: otherId,
      other_profile: profileMap[otherId] || null,
      direction: m.initiated_by === userId ? 'initiated' : 'received',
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
export async function loadMatchTimeline(
  supabase: SupabaseClient,
  match: { user_a: string; user_b: string },
): Promise<Array<{ place_name: string; lat: number; lng: number; my_at: string; their_at: string }>> {
  const sevenDaysAgo = daysAgoISO(7);
  const { data: aList } = await supabase
    .from('checkins').select('place_name, lat, lng, checked_at')
    .eq('user_id', match.user_a).not('plan_location_id', 'is', null).gte('checked_at', sevenDaysAgo);
  const { data: bList } = await supabase
    .from('checkins').select('place_name, lat, lng, checked_at')
    .eq('user_id', match.user_b).not('plan_location_id', 'is', null).gte('checked_at', sevenDaysAgo);
  const pairs: Array<{ place_name: string; lat: number; lng: number; my_at: string; their_at: string }> = [];
  for (const a of aList || []) {
    for (const b of bList || []) {
      if (distanceMeters(a.lat, a.lng, b.lat, b.lng) < 500) {
        pairs.push({ place_name: a.place_name, lat: a.lat, lng: a.lng, my_at: a.checked_at, their_at: b.checked_at });
      }
    }
  }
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
