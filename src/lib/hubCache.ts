import { supabase } from './supabase';
import { loadTodayPlan, type SavedPlan } from './plansApi';
import { loadTodayCheckins, loadCheckinsCountSince, type Checkin } from './checkinApi';
import { loadTotalUnread } from './matchApi';

/**
 * 首页 Hub 的"内存级预热缓存"。
 *
 * 目的：解决 "进 Hub 才开始加载，看到一闪骨架卡片" 的体验问题。
 *
 * 工作流程：
 *   1. App.tsx 在认证成功 (isAuthed=true) 那一刻立即调 prewarmHub(userId)
 *      —— 用户还在切屏到 Hub 的那一两百毫秒里，请求已经在路上跑了。
 *   2. HubScreen mount 时第一时间调 getHubCache()，
 *      如果有新鲜的缓存（< CACHE_TTL_MS）就直接 setState 渲染真实卡片，
 *      跳过骨架屏，体感上就是"秒显"。
 *   3. 拿到缓存后再后台调 prewarmHub(userId, { force: true }) 静默刷新，
 *      下次进入更新鲜的数据。
 *
 * 注意：仅是内存缓存，App 杀进程就没了。生产中如果要做持久化，
 * 可以加一层 AsyncStorage，但要小心 plan_date 跨日的过期判断。
 */

export type HubCacheData = {
  /** 本条缓存对应的日历日（与 loadTodayCheckins 的切片一致）；跨日必须失效 */
  cacheDay: string;
  todayPlan: SavedPlan | null;
  todayCheckedCount: number;
  /** 当日完整打卡列表（prewarmHub 已拉过一次，顺带供今日路线页秒开） */
  todayCheckins: Checkin[];
  monthlyVisits: number;
  totalUnread: number;
  loadedAt: number;
};

const CACHE_TTL_MS = 30 * 1000; // 30 秒之内的缓存视为新鲜

let cache: HubCacheData | null = null;
let cacheUserId: string | null = null;
let inflight: Promise<HubCacheData | null> | null = null;

/** 缓存是否新鲜（针对当前用户、未过期） */
export function getHubCache(userId: string): HubCacheData | null {
  if (!cache || cacheUserId !== userId) return null;
  if (Date.now() - cache.loadedAt > CACHE_TTL_MS) return null;
  return cache;
}

/** 拿当前缓存（不考虑新鲜度，用作后台 fallback 立即渲染） */
export function getStaleHubCache(userId: string): HubCacheData | null {
  if (!cache || cacheUserId !== userId) return null;
  return cache;
}

/**
 * 今日路线页专用：只有当 hub 缓存同一天且含完整 checkins 时返回数组（可为空）。
 * App 首页 prewarm 已拉过的数据，点击进入「今日出游计划」时可 0 RTT 出地图与打卡列表。
 */
export function getStaleTodayCheckinsForCalendarDay(
  userId: string,
  calendarDay: string,
): Checkin[] | null {
  const stale = getStaleHubCache(userId);
  if (!stale || stale.cacheDay !== calendarDay) return null;
  return stale.todayCheckins;
}

/** 仅在 TodayRouteScreen 同步打卡后回填内存缓存，避免 Hub 卡片数字与详情页分叉 */
export function upsertStaleHubTodayCheckins(
  userId: string,
  day: string,
  checkins: Checkin[],
) {
  if (!cache || cacheUserId !== userId || cache.cacheDay !== day) return;
  cache = {
    ...cache,
    todayCheckins: checkins,
    todayCheckedCount: checkins.length,
    loadedAt: Date.now(),
  };
}

/**
 * 主动预热 / 刷新 Hub 缓存。
 *   - 同一时刻多次调用会被合并为同一个请求（inflight 去重）；
 *   - 可在认证成功后立即调一次（预热），HubScreen mount 时再调一次（确认）；
 *   - { force: true } 强制重新拉，忽略 inflight。
 */
export async function prewarmHub(
  userId: string,
  opts?: { force?: boolean },
): Promise<HubCacheData | null> {
  if (!opts?.force && inflight && cacheUserId === userId) return inflight;

  const promise = (async () => {
    const today = new Date().toISOString().slice(0, 10);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    try {
      const [planRes, checkinsRes, visits, unread] = await Promise.all([
        loadTodayPlan(supabase, userId, today),
        loadTodayCheckins(supabase, userId),
        loadCheckinsCountSince(supabase, userId, monthStart.toISOString()),
        loadTotalUnread(supabase, userId),
      ]);
      const checkinsArr = checkinsRes.checkins;
      const fresh: HubCacheData = {
        cacheDay: today,
        todayPlan: planRes.plan,
        todayCheckedCount: checkinsArr.length,
        todayCheckins: checkinsArr,
        monthlyVisits: visits,
        totalUnread: unread,
        loadedAt: Date.now(),
      };
      cache = fresh;
      cacheUserId = userId;
      return fresh;
    } catch {
      return null;
    }
  })();

  inflight = promise.finally(() => { inflight = null; });
  return promise;
}

/** 退登/切账号时清掉 */
export function clearHubCache() {
  cache = null;
  cacheUserId = null;
  inflight = null;
}
