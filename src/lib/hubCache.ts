import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { loadTodayPlan, type SavedPlan } from './plansApi';
import { loadTodayCheckins, loadCheckinsCountSince, type Checkin } from './checkinApi';
import { loadTotalUnread } from './matchApi';
import { getLocalDay, getLocalMonthStartISO } from './localDay';
import { captureException } from './monitoring';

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

export type HubRefreshResult = {
  /** 刷新成功时为最新数据；失败时为旧缓存（可能为 null） */
  data: HubCacheData | null;
  /** 任一子查询出错时非空；此时 data 是未被覆盖的旧缓存 */
  error: Error | null;
};

let cache: HubCacheData | null = null;
let cacheUserId: string | null = null;
let inflight: Promise<HubRefreshResult> | null = null;
/** inflight 去重要单独记录 userId：首次登录时 cacheUserId 还是 null，不能拿它判断 */
let inflightUserId: string | null = null;
let generation = 0;

/** 缓存是否新鲜（针对当前用户、未过期） */
export function getHubCache(userId: string): HubCacheData | null {
  if (!cache || cacheUserId !== userId || cache.cacheDay !== getLocalDay()) return null;
  if (Date.now() - cache.loadedAt > CACHE_TTL_MS) return null;
  return cache;
}

/** 拿当前缓存（不考虑新鲜度，用作后台 fallback 立即渲染） */
export function getStaleHubCache(userId: string): HubCacheData | null {
  if (!cache || cacheUserId !== userId || cache.cacheDay !== getLocalDay()) return null;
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
  const startedGeneration = generation;
  try {
    const raw = await AsyncStorage.getItem(persistKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HubCacheData;
    const today = getLocalDay();
    // 跨日的旧缓存不能用：今日打卡数、今日 checkins、todayPlan 都会失效
    if (parsed.cacheDay !== today) return null;
    // 网络结果可能先返回，不能再用磁盘旧数据覆盖。
    if (cacheUserId === userId && cache && cache.loadedAt >= parsed.loadedAt) return cache;
    if (generation !== startedGeneration) return null;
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
): Promise<HubRefreshResult> {
  const freshCache = getHubCache(userId);
  if (!opts?.force && freshCache) return { data: freshCache, error: null };
  const startedGeneration = generation;
  // 同一用户的并发调用合并（useHubHydration 与 HubScreen 首次几乎同时触发）
  if (!opts?.force && inflight && inflightUserId === userId) return inflight;
  if (opts?.force && inflight && inflightUserId === userId) {
    // force 刷新也不必与正在进行的那次并发打 4 个请求：等它结束后再跑一次
    await inflight.catch(() => {});
  }

  const staleForUser = (): HubCacheData | null => (cache && cacheUserId === userId ? cache : null);

  const promise = (async (): Promise<HubRefreshResult> => {
    const today = getLocalDay();
    const monthStartISO = getLocalMonthStartISO();

    try {
      const [planRes, checkinsRes, visitsRes, unread] = await Promise.all([
        loadTodayPlan(supabase, userId, today),
        loadTodayCheckins(supabase, userId),
        loadCheckinsCountSince(supabase, userId, monthStartISO),
        loadTotalUnread(supabase, userId),
      ]);
      // 任一子查询出错：不要把 "todayPlan: null / checkins: []" 当真数据写入内存与磁盘，
      // 否则 Hub 会错误显示"今天还没有计划"并把错误结果落盘
      const firstError = planRes.error || checkinsRes.error || visitsRes.error;
      if (firstError) {
        captureException(firstError, { tags: { source: 'prewarmHub' } });
        return { data: staleForUser(), error: firstError };
      }
      const checkinsArr = checkinsRes.checkins;
      const fresh: HubCacheData = {
        cacheDay: today,
        todayPlan: planRes.plan,
        todayCheckedCount: checkinsArr.length,
        todayCheckins: checkinsArr,
        monthlyVisits: visitsRes.count,
        totalUnread: unread,
        loadedAt: Date.now(),
      };
      if (generation !== startedGeneration) return { data: null, error: null };
      cache = fresh;
      cacheUserId = userId;
      persistCache();
      return { data: fresh, error: null };
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      captureException(err, { tags: { source: 'prewarmHub' } });
      return { data: staleForUser(), error: err };
    }
  })();

  const tracked: Promise<HubRefreshResult> = promise.finally(() => {
    // 只清掉"自己这一次"，避免 force 刷新结束时误清后来者的 inflight
    if (inflight === tracked) {
      inflight = null;
      inflightUserId = null;
    }
  });
  inflight = tracked;
  inflightUserId = userId;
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
  generation += 1;
  if (cacheUserId) AsyncStorage.removeItem(persistKey(cacheUserId)).catch(() => {});
  cache = null;
  cacheUserId = null;
  inflight = null;
  inflightUserId = null;
}

/** 计划发生写入后保留旧快照，但下次进入首页必须刷新。 */
export function invalidateHubCache() {
  generation += 1;
  if (cache) cache = { ...cache, loadedAt: 0 };
  inflight = null;
  inflightUserId = null;
}
