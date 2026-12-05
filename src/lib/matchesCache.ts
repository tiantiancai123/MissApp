import { supabase } from './supabase';
import { loadMyMatches, loadMessages, type Match } from './matchApi';
import { getMessagesCache, setMessagesCache } from './messagesCache';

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
let inflightUserId: string | null = null;
let generation = 0;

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
 *   - { force: true } 忽略新鲜度，但仍复用正在进行的请求
 */
export async function prewarmMatches(
  userId: string,
  opts?: { force?: boolean },
): Promise<MatchesCacheData | null> {
  if (!opts?.force) {
    const fresh = getMatchesCache(userId);
    if (fresh) return fresh;
  }
  if (inflight && inflightUserId === userId) return inflight;
  const startedGeneration = generation;

  const promise = (async () => {
    try {
      const { matches, error } = await loadMyMatches(supabase, userId);
      if (generation !== startedGeneration) return null;
      if (error) return getStaleMatchesCache(userId);
      const fresh: MatchesCacheData = { matches, loadedAt: Date.now() };
      cache = fresh;
      cacheUserId = userId;
      return fresh;
    } catch {
      return null;
    }
  })();

  const tracked = promise.finally(() => {
    if (inflight === tracked) { inflight = null; inflightUserId = null; }
  });
  inflight = tracked;
  inflightUserId = userId;
  return promise;
}

/**
 * 把最近活跃的 Top N 聊天记录预取到 messagesCache。
 *
 * 微信"点击即进"的核心原理：打开 MatchesScreen / 登录时，把最常用的聊天记录
 * 悄悄预取好；等用户点进去时 messagesCache 已命中，渲染 0ms。
 *
 * 规则：
 *   - 跳过状态为 pending 的好友请求（进不了聊天界面，没意义）
 *   - 按 last_message.created_at 降序取 Top N（最近活跃的对话）
 *   - 已有缓存的 matchId 直接跳过（不重复拉）
 *   - 并行 fetch，任意一条失败不影响其他
 */
export async function prewarmChatMessages(
  matches: Match[],
  limit = 2,
): Promise<void> {
  const sorted = [...matches]
    .filter((m) => m.friend_status !== 'pending') // 待审好友请求进不去聊天
    .sort((a, b) => {
      const aTime = a.last_message?.created_at ?? a.created_at;
      const bTime = b.last_message?.created_at ?? b.created_at;
      return bTime.localeCompare(aTime); // 最近活跃优先
    })
    .slice(0, limit)
    .filter((m) => !getMessagesCache(m.id)); // 已缓存的跳过

  if (sorted.length === 0) return;

  await Promise.allSettled(
    sorted.map(async (m) => {
      const { messages } = await loadMessages(supabase, m.id);
      if (messages.length > 0) setMessagesCache(m.id, messages);
    }),
  );
}

/** 退登 / 切账号时清掉。 */
export function clearMatchesCache() {
  generation += 1;
  inflightUserId = null;
  cache = null;
  cacheUserId = null;
  inflight = null;
}
