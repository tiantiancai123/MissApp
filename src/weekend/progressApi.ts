import { supabase } from '../lib/supabase';
import { getStaleSavedPlans, setSavedPlansCache } from '../lib/savedPlansCache';
import { invalidateHubCache } from '../lib/hubCache';
import { weekendError } from './errors';
import type { WeekendPlan } from './api';
import type { Weekend } from './model';

/** 进度与状态一次写入；旧快照不能覆盖另一台设备刚保存的行程。 */
export async function updateWeekendPlan(plan: WeekendPlan, value: Weekend, status: 'planned' | 'active' | 'completed', userId: string): Promise<WeekendPlan> {
  let query = supabase.from('saved_plans').update({ weekend: value, status }).eq('id', plan.id).eq('user_id', userId);
  if (plan.weekend?.updatedAt) query = query.eq('weekend->>updatedAt', plan.weekend.updatedAt);
  const { data, error } = await query.select('*,locations:plan_locations(*)').single();
  if (error || !data) throw new Error(error?.code === 'PGRST116' ? '行程已发生变化，请返回列表重新打开后继续。' : weekendError(error || '保存失败，请重试'));
  const updated = { ...plan, ...data, locations: data.locations || plan.locations } as WeekendPlan;
  const cached = getStaleSavedPlans(userId);
  if (cached) setSavedPlansCache(userId, cached.map(p => p.id === plan.id ? updated : p));
  invalidateHubCache();
  return updated;
}
