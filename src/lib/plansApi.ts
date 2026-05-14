import type { SupabaseClient } from '@supabase/supabase-js';

export type PlanLocation = {
  id: string;
  plan_id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  sort_order: number;
  amap_poi_id: string | null;
};

export type SavedPlan = {
  id: string;
  user_id: string;
  title: string;
  plan_date: string;
  steps: string[];
  locations: PlanLocation[];
  created_at: string;
};

export async function savePlan(
  supabase: SupabaseClient,
  userId: string,
  title: string,
  planDate: string,
  steps: string[],
): Promise<{ plan: SavedPlan | null; error: Error | null }> {
  const { data, error } = await supabase
    .from('saved_plans')
    .insert({ user_id: userId, title, plan_date: planDate, steps })
    .select('*')
    .single();
  if (error || !data) return { plan: null, error: error || new Error('保存失败') };
  return { plan: { ...data, locations: [] }, error: null };
}

export async function loadMyPlans(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ plans: SavedPlan[]; error: Error | null }> {
  const { data: plans, error: pe } = await supabase
    .from('saved_plans')
    .select('*')
    .eq('user_id', userId)
    .order('plan_date', { ascending: false });
  if (pe) return { plans: [], error: pe };
  if (!plans?.length) return { plans: [], error: null };

  const planIds = plans.map((p) => p.id);
  const { data: locs, error: le } = await supabase
    .from('plan_locations')
    .select('*')
    .in('plan_id', planIds)
    .order('sort_order', { ascending: true });
  if (le) return { plans: [], error: le };

  const locsByPlan: Record<string, PlanLocation[]> = {};
  for (const loc of locs || []) {
    if (!locsByPlan[loc.plan_id]) locsByPlan[loc.plan_id] = [];
    locsByPlan[loc.plan_id].push(loc as PlanLocation);
  }

  return {
    plans: plans.map((p) => ({ ...p, locations: locsByPlan[p.id] || [] })),
    error: null,
  };
}

/** 加载用户今日的计划（如果有多份返回最新一份）；没有今日计划则返回 null */
export async function loadTodayPlan(
  supabase: SupabaseClient,
  userId: string,
  today: string,
): Promise<{ plan: SavedPlan | null; error: Error | null }> {
  const { data, error } = await supabase
    .from('saved_plans')
    .select('*')
    .eq('user_id', userId)
    .eq('plan_date', today)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return { plan: null, error };
  if (!data) return { plan: null, error: null };
  // 并行加载地点，省 1 个 RTT
  const { data: locs, error: le } = await supabase
    .from('plan_locations')
    .select('*')
    .eq('plan_id', data.id)
    .order('sort_order', { ascending: true });
  if (le) return { plan: null, error: le };
  return { plan: { ...data, locations: (locs as PlanLocation[]) || [] }, error: null };
}

export async function loadPlanById(
  supabase: SupabaseClient,
  planId: string,
): Promise<{ plan: SavedPlan | null; error: Error | null }> {
  // 并行查询 plan + locations，省 1 个 RTT
  const [planRes, locRes] = await Promise.all([
    supabase.from('saved_plans').select('*').eq('id', planId).single(),
    supabase.from('plan_locations').select('*').eq('plan_id', planId).order('sort_order', { ascending: true }),
  ]);
  if (planRes.error || !planRes.data) return { plan: null, error: planRes.error || new Error('未找到') };
  if (locRes.error) return { plan: null, error: locRes.error };
  return { plan: { ...planRes.data, locations: (locRes.data as PlanLocation[]) || [] }, error: null };
}

export async function addLocationToPlan(
  supabase: SupabaseClient,
  planId: string,
  loc: { name: string; address: string; lat: number; lng: number; amap_poi_id?: string; sort_order: number },
): Promise<{ location: PlanLocation | null; error: Error | null }> {
  const { data, error } = await supabase
    .from('plan_locations')
    .insert({ plan_id: planId, ...loc, amap_poi_id: loc.amap_poi_id ?? null })
    .select('*')
    .single();
  if (error || !data) return { location: null, error: error || new Error('添加失败') };
  return { location: data as PlanLocation, error: null };
}

export async function removeLocationFromPlan(
  supabase: SupabaseClient,
  locationId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('plan_locations').delete().eq('id', locationId);
  return { error: error as Error | null };
}

export async function deleteSavedPlan(
  supabase: SupabaseClient,
  planId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('saved_plans').delete().eq('id', planId);
  return { error: error as Error | null };
}
