import { supabase } from './supabase';
import { loadMyPlans, type SavedPlan } from './plansApi';

/**
 * 「我的路线计划」列表的内存缓存。
 *
 * 体验目标（对齐 hubCache / matchesCache）：
 *   - 用户首次进入 → 现有的 await openSavedPlans 路径仍生效
 *   - 用户再次进入 → 直接 setState 缓存值秒显，后台静默刷新
 *
 * 仅内存级，杀进程后清掉；如果以后要持久化也很容易加 AsyncStorage。
 */

let cache: { plans: SavedPlan[]; loadedAt: number; userId: string } | null = null;
let inflight: Promise<SavedPlan[]> | null = null;

export function getStaleSavedPlans(userId: string): SavedPlan[] | null {
  if (!cache || cache.userId !== userId) return null;
  return cache.plans;
}

/** 同 prewarmHub：force=true 忽略 inflight 强刷 */
export async function prewarmSavedPlans(
  userId: string,
  opts?: { force?: boolean },
): Promise<SavedPlan[]> {
  if (!opts?.force && inflight && cache?.userId === userId) return inflight;
  const promise = (async () => {
    const { plans } = await loadMyPlans(supabase, userId);
    cache = { plans, loadedAt: Date.now(), userId };
    return plans;
  })();
  inflight = promise.finally(() => { inflight = null; });
  return promise;
}

export function setSavedPlansCache(userId: string, plans: SavedPlan[]) {
  cache = { plans, loadedAt: Date.now(), userId };
}

export function clearSavedPlansCache() {
  cache = null;
  inflight = null;
}
