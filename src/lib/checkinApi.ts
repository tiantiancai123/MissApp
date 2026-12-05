import type { SupabaseClient } from '@supabase/supabase-js';
import { getLocalDayRange } from './localDay';

export type Checkin = {
  id: string;
  user_id: string;
  plan_id: string | null;
  plan_location_id: string | null;
  place_name: string;
  address: string | null;
  lat: number;
  lng: number;
  checkin_type: 'planned' | 'auto' | 'manual';
  checked_at: string;
};

export async function createCheckin(
  supabase: SupabaseClient,
  data: {
    user_id: string;
    plan_id?: string | null;
    plan_location_id?: string | null;
    place_name: string;
    address?: string;
    lat: number;
    lng: number;
    checkin_type: 'planned' | 'auto' | 'manual';
  },
): Promise<{ checkin: Checkin | null; error: Error | null }> {
  const { data: row, error } = await supabase
    .from('checkins')
    .insert({
      user_id: data.user_id,
      plan_id: data.plan_id ?? null,
      plan_location_id: data.plan_location_id ?? null,
      place_name: data.place_name,
      address: data.address ?? null,
      lat: data.lat,
      lng: data.lng,
      checkin_type: data.checkin_type,
    })
    .select('*')
    .single();
  if (error || !row) return { checkin: null, error: error || new Error('打卡失败') };
  return { checkin: row as Checkin, error: null };
}

export async function loadTodayCheckins(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ checkins: Checkin[]; error: Error | null }> {
  // 本地日历日 [00:00, 次日 00:00)，带时区 → 服务端 timestamptz 比较不会错位
  const { start, end } = getLocalDayRange();
  const { data, error } = await supabase
    .from('checkins')
    .select('*')
    .eq('user_id', userId)
    .gte('checked_at', start)
    .lt('checked_at', end)
    .order('checked_at', { ascending: true });
  return { checkins: (data as Checkin[]) || [], error: error as Error | null };
}

export type RecentPlace = { place_name: string; checked_at: string };

/**
 * 某用户近 N 天「计划地点」打卡的地点名 + 时间（不含坐标）。
 * 走 SECURITY DEFINER RPC：服务端做隐身 / 屏蔽过滤；checkins 表本身只允许读自己的。
 */
export async function loadRecentPlacesForUser(
  supabase: SupabaseClient,
  targetUserId: string,
  opts?: { days?: number; limit?: number },
): Promise<{ places: RecentPlace[]; error: Error | null }> {
  const { data, error } = await supabase.rpc('rpc_user_recent_places', {
    p_user_id: targetUserId,
    p_days: opts?.days ?? 7,
    p_limit: opts?.limit ?? 20,
  });
  if (error) return { places: [], error: error as Error };
  return { places: ((data || []) as RecentPlace[]), error: null };
}

export async function loadCheckinsByPlan(
  supabase: SupabaseClient,
  planId: string,
): Promise<{ checkins: Checkin[]; error: Error | null }> {
  const { data, error } = await supabase
    .from('checkins')
    .select('*')
    .eq('plan_id', planId)
    .order('checked_at', { ascending: true });
  return { checkins: (data as Checkin[]) || [], error: error as Error | null };
}

/**
 * 用户自指定时间起去过的「不同地点」数。
 *
 * v2：走 rpc_distinct_places_since，服务端按 ~500m 网格去重，只回一个数字。
 * v1 fallback：RPC 不存在（migration 未 push）时退回客户端下载 lat/lng 再去重。
 */
export async function loadCheckinsCountSince(
  supabase: SupabaseClient,
  userId: string,
  sinceISODate: string,
): Promise<{ count: number; error: Error | null }> {
  const rpc = await supabase.rpc('rpc_distinct_places_since', { p_since: sinceISODate });
  if (!rpc.error) return { count: Number(rpc.data) || 0, error: null };

  const { data, error } = await supabase
    .from('checkins')
    .select('lat, lng')
    .eq('user_id', userId)
    .gte('checked_at', sinceISODate);
  if (error) return { count: 0, error: error as Error };
  // 按 500m 半径去重，避免同一地点反复打卡时统计虚高
  const distinct: { lat: number; lng: number }[] = [];
  for (const c of (data || []) as { lat: number; lng: number }[]) {
    if (!distinct.some((d) => distanceMeters(d.lat, d.lng, c.lat, c.lng) < 500)) {
      distinct.push(c);
    }
  }
  return { count: distinct.length, error: null };
}

export async function deleteCheckin(
  supabase: SupabaseClient,
  checkinId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('checkins').delete().eq('id', checkinId);
  return { error: error as Error | null };
}

/** 计算两个坐标之间的距离（米） */
export function distanceMeters(
  lat1: number, lng1: number,
  lat2: number, lng2: number,
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** 判断是否已在某打卡列表中打过同一位置（500m 内） */
export function alreadyCheckedIn(
  checkins: Checkin[],
  lat: number,
  lng: number,
): boolean {
  return checkins.some((c) => distanceMeters(c.lat, c.lng, lat, lng) < 500);
}
