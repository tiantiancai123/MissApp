import type { SupabaseClient } from '@supabase/supabase-js';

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
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from('checkins')
    .select('*')
    .eq('user_id', userId)
    .gte('checked_at', `${today}T00:00:00`)
    .lte('checked_at', `${today}T23:59:59`)
    .order('checked_at', { ascending: true });
  return { checkins: (data as Checkin[]) || [], error: error as Error | null };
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

/** 加载用户在指定时间起以来的去过地点数（distinct，按 500m 半径去重） */
export async function loadCheckinsCountSince(
  supabase: SupabaseClient,
  userId: string,
  sinceISODate: string,
): Promise<number> {
  const { data, error } = await supabase
    .from('checkins')
    .select('lat, lng')
    .eq('user_id', userId)
    .gte('checked_at', sinceISODate);
  if (error || !data) return 0;
  // 按 500m 半径去重，避免同一地点反复打卡时统计虚高
  const distinct: { lat: number; lng: number }[] = [];
  for (const c of data as { lat: number; lng: number }[]) {
    if (!distinct.some((d) => distanceMeters(d.lat, d.lng, c.lat, c.lng) < 500)) {
      distinct.push(c);
    }
  }
  return distinct.length;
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
