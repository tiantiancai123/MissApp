import AsyncStorage from '@react-native-async-storage/async-storage';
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
/** 持久化 key 前缀。落盘的目的是「即使杀进程，下次启动 Hub 也立刻能出真数据」 */
const PERSIST_KEY_PREFIX = 'hubCache:v1:';
const persistKey = (userId: string) => PERSIST_KEY_PREFIX + userId;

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
 * 从 AsyncStorage 读出上次落盘的 Hub 数据，**同步**回填到内存中。
 *
 * 时机：App.tsx 在 setAuthUserId 拿到用户后，第一时间 await 一次本函数，
 * 这样 HubScreen mount 调用 getStaleHubCache 就能立即拿到「上次的真实数据」，
 * 不再先显示「正在加载今日总览…」骨架。
 *
 * 校验：
 *   - 只有 cacheDay === today 才算可用，避免跨日把昨天的计划当今天展示
 *   - schema mismatch 一律返回 null（后续 prewarm 会写入新数据覆盖）
 */
export async function hydrateHubCacheFromStorage(userId: string): Promise<HubCacheData | null> {
  try {
    const raw = await AsyncStorage.getItem(persistKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HubCacheData;
    const today = new Date().toISOString().slice(0, 10);
    // 跨日的旧缓存不能用：今日打卡数、今日 checkins、todayPlan 都会失效
    if (parsed.cacheDay !== today) return null;
    cache = parsed;
    cacheUserId = userId;
    return parsed;
  } catch {
    return null;
  }
}

/** 内部：把当前 cache 持久化到 AsyncStorage（fire-and-forget） */
function persistCache() {
  if (!cache || !cacheUserId) return;
  AsyncStorage.setItem(persistKey(cacheUserId), JSON.stringify(cache)).catch(() => {});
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
  persistCache();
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
      persistCache();
      return fresh;
    } catch {
      return null;
    }
  })();

  inflight = promise.finally(() => { inflight = null; });
  return promise;
}

/** 从缓存中按 planId 取 plan（供 PlanDetailScreen 快速渲染） */
export function getStalePlanById(userId: string, planId: string): SavedPlan | null {
  const stale = getStaleHubCache(userId);
  if (!stale || !stale.todayPlan || stale.todayPlan.id !== planId) return null;
  return stale.todayPlan;
}

/** 退登/切账号时清掉（同时擦除磁盘） */
export function clearHubCache() {
  if (cacheUserId) AsyncStorage.removeItem(persistKey(cacheUserId)).catch(() => {});
  cache = null;
  cacheUserId = null;
  inflight = null;
}
