import type { Message } from './matchApi';

/**
 * 单聊消息缓存（每个 match.id 独立）。
 *
 * 解决"进聊天慢"的核心问题：
 *   每次 openChat 都要走两个 RTT（先 select messages 再 select profiles），
 *   170ms × 2 + 渲染 = 用户切进来要等小半秒才看到聊天记录，体感很卡。
 *
 * 策略：
 *   1) openChat 一上来先把缓存里的消息直接渲染（如果之前进过这个聊天），
 *      用户瞬间看到完整消息列表；
 *   2) 后台 fire-and-forget 调一次 loadMessages 拉最新，回来后再 setMessages 一次；
 *      如果缓存是 30 秒内预取的，跳过这次后台 reload，省一个 RTT。
 *   3) Realtime INSERT 来了走增量 append，不再整页重拉。
 */

type CacheEntry = {
  messages: Message[];
  cachedAt: number; // Date.now()
};

const FRESH_TTL_MS = 30 * 1000; // 30 秒内认为足够新鲜，跳过后台 reload

const cache = new Map<string, CacheEntry>();

export function getMessagesCache(matchId: string): Message[] | null {
  const entry = cache.get(matchId);
  return entry && entry.messages.length > 0 ? entry.messages : null;
}

/**
 * 返回缓存 + 新鲜度标记。
 *   fresh = true  → 30s 内刚预取的，openChat 不用再后台 reload 浪费一个 RTT。
 *   fresh = false → 缓存存在但超过 30s，openChat 应后台静默刷一次。
 */
export function getMessagesCacheEntry(
  matchId: string,
): { messages: Message[]; fresh: boolean } | null {
  const entry = cache.get(matchId);
  if (!entry || entry.messages.length === 0) return null;
  return {
    messages: entry.messages,
    fresh: Date.now() - entry.cachedAt < FRESH_TTL_MS,
  };
}

export function setMessagesCache(matchId: string, messages: Message[]) {
  cache.set(matchId, { messages, cachedAt: Date.now() });
}

/**
 * 增量追加一条消息到缓存里（如果已经存在按 id 去重）。
 * Realtime 推消息时调用，避免再发一轮 select。
 */
export function appendMessageCache(matchId: string, msg: Message) {
  const entry = cache.get(matchId);
  const list = entry?.messages ?? [];
  if (list.some((m) => m.id === msg.id)) return;
  cache.set(matchId, { messages: [...list, msg], cachedAt: Date.now() });
}

/** 退登或切账号时清空。 */
export function clearMessagesCache() {
  cache.clear();
}
