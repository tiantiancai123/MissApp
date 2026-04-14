import type { SupabaseClient } from '@supabase/supabase-js';
import { distanceMeters } from './checkinApi';

export type Match = {
  id: string;
  user_a: string;
  user_b: string;
  match_date: string;
  other_user_name: string | null;
  created_at: string;
};

export type Message = {
  id: string;
  match_id: string;
  sender_id: string;
  sender_name: string | null;
  body: string;
  created_at: string;
};

/**
 * 触发匹配：找到今天和当前用户在同一地点（500m内）打过卡的其他用户，建立匹配关系
 */
export async function triggerMatching(
  supabase: SupabaseClient,
  userId: string,
  today: string,
): Promise<void> {
  // 1. 查当前用户今日打卡
  const { data: myCheckins } = await supabase
    .from('checkins')
    .select('lat, lng')
    .eq('user_id', userId)
    .gte('checked_at', `${today}T00:00:00`)
    .lte('checked_at', `${today}T23:59:59`);

  if (!myCheckins?.length) return;

  // 2. 查今日其他人的打卡
  const { data: othersCheckins } = await supabase
    .from('checkins')
    .select('user_id, lat, lng')
    .neq('user_id', userId)
    .gte('checked_at', `${today}T00:00:00`)
    .lte('checked_at', `${today}T23:59:59`);

  if (!othersCheckins?.length) return;

  // 3. 找出和我打卡地点重叠的用户（500m 内）
  const matchedUserIds = new Set<string>();
  for (const mine of myCheckins) {
    for (const other of othersCheckins) {
      if (distanceMeters(mine.lat, mine.lng, other.lat, other.lng) < 500) {
        matchedUserIds.add(other.user_id);
      }
    }
  }

  // 4. 建立匹配（user_a < user_b 保证唯一）
  for (const otherId of matchedUserIds) {
    const [ua, ub] = userId < otherId ? [userId, otherId] : [otherId, userId];
    await supabase
      .from('matches')
      .upsert({ user_a: ua, user_b: ub, match_date: today }, { onConflict: 'user_a,user_b,match_date' });
  }
}

/** 加载当前用户的所有匹配 */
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

  // 批量查对方昵称
  const otherIds = data.map((m) => (m.user_a === userId ? m.user_b : m.user_a));
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, user_name')
    .in('id', otherIds);

  const nameMap: Record<string, string> = {};
  for (const p of profiles || []) nameMap[p.id] = p.user_name || '用户';

  const matches: Match[] = data.map((m) => ({
    ...m,
    other_user_name: nameMap[m.user_a === userId ? m.user_b : m.user_a] || '用户',
  }));

  return { matches, error: null };
}

/** 加载某个匹配的消息 */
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
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, user_name')
    .in('id', senderIds);

  const nameMap: Record<string, string> = {};
  for (const p of profiles || []) nameMap[p.id] = p.user_name || '用户';

  return {
    messages: (data || []).map((m) => ({
      ...m,
      sender_name: nameMap[m.sender_id] || '用户',
    })),
    error: null,
  };
}

/** 发送消息 */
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
