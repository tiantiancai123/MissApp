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
 *   2) 后台 fire-and-forget 调一次 loadMessages 拉最新，回来后再 setMessages 一次，
 *      新消息平滑追加上去；
 *   3) Realtime INSERT 来了走 appendMessage 增量追加，不再整页重拉。
 */

const cache = new Map<string, Message[]>();

export function getMessagesCache(matchId: string): Message[] | null {
  const list = cache.get(matchId);
  return list && list.length > 0 ? list : null;
}

export function setMessagesCache(matchId: string, messages: Message[]) {
  cache.set(matchId, messages);
}

/**
 * 增量追加一条消息到缓存里（如果已经存在按 id 去重）。
 * Realtime 推消息时调用，避免再发一轮 select。
 */
export function appendMessageCache(matchId: string, msg: Message) {
  const list = cache.get(matchId) || [];
  if (list.some((m) => m.id === msg.id)) return;
  cache.set(matchId, [...list, msg]);
}

/** 退登或切账号时清空。 */
export function clearMessagesCache() {
  cache.clear();
}
