import { supabase } from './supabase';
import { loadMyMatches, type Match } from './matchApi';

/**
 * MatchesScreen 的内存级预热缓存。
 *
 * 思路完全照搬 hubCache.ts：
 *   1. 用户登录成功那一刻，App.tsx 立刻 prewarmMatches(userId)，
 *      把"我的匹配列表"在后台拉到内存里；
 *   2. 用户从 Hub 点进 "我的伯乐" / "今日匹配" 时，
 *      MatchesScreen mount 立刻 getStaleMatchesCache() 拿缓存，
 *      直接渲染真实列表 → **跳过骨架屏**；
 *   3. 拿到缓存后再 prewarmMatches({ force: true }) 静默刷新，
 *      下次进入更新鲜。
 *
 * 多个调用合并：同一用户同一时间多次调 prewarm 会复用同一个 inflight
 * Promise，避免短时间内重复发请求。
 */

export type MatchesCacheData = {
  matches: Match[];
  loadedAt: number;
};

const CACHE_TTL_MS = 30 * 1000;

let cache: MatchesCacheData | null = null;
let cacheUserId: string | null = null;
let inflight: Promise<MatchesCacheData | null> | null = null;

/** 拿"足够新鲜"的缓存（< 30s），过期返回 null。 */
export function getMatchesCache(userId: string): MatchesCacheData | null {
  if (!cache || cacheUserId !== userId) return null;
  if (Date.now() - cache.loadedAt > CACHE_TTL_MS) return null;
  return cache;
}

/**
 * 拿当前缓存（不管新不新鲜，用作 mount 时立即渲染的兜底）。
 * MatchesScreen 优先用这个直接显示——哪怕缓存是 5 分钟前的也比骨架强，
 * 后台再触发 prewarm 拉新数据 setState 一次就能"无感更新"。
 */
export function getStaleMatchesCache(userId: string): MatchesCacheData | null {
  if (!cache || cacheUserId !== userId) return null;
  return cache;
}

/**
 * 主动预热 / 刷新匹配列表缓存。
 *   - 同一时刻多次调用合并为同一个请求（inflight 去重）
 *   - { force: true } 忽略 inflight，强刷
 */
export async function prewarmMatches(
  userId: string,
  opts?: { force?: boolean },
): Promise<MatchesCacheData | null> {
  if (!opts?.force && inflight && cacheUserId === userId) return inflight;

  const promise = (async () => {
    try {
      const { matches } = await loadMyMatches(supabase, userId);
      const fresh: MatchesCacheData = { matches, loadedAt: Date.now() };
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

/** 退登 / 切账号时清掉。 */
export function clearMatchesCache() {
  cache = null;
  cacheUserId = null;
  inflight = null;
}
