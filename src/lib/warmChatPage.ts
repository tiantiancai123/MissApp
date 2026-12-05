import type { SupabaseClient } from "@supabase/supabase-js";
import type { Match, Message } from "./matchApi";
import { loadChatPage, mergeChatMessages, type ChatKind } from "./chatPages";
import { chatCacheGeneration, getChatPageCache, setChatPageCache } from "./chatPageCache";

const pending = new WeakMap<SupabaseClient, Map<string, Promise<Message[]>>>();
/** The prefetch and an immediately opened conversation reuse the same first-page request. */
export function loadInitialChatPage(client: SupabaseClient, kind: ChatKind, thread: string, userId: string): Promise<Message[]> {
  const generation = chatCacheGeneration();
  const cacheKey = `${userId}:${kind}:${thread}`;
  const key = `${generation}:${cacheKey}`;
  let requests = pending.get(client);
  if (!requests) { requests = new Map(); pending.set(client, requests); }
  const running = requests.get(key);
  if (running) return running;
  const task = loadChatPage(client, kind, thread).then((rows) => {
    if (generation === chatCacheGeneration()) {
      setChatPageCache(cacheKey, mergeChatMessages(getChatPageCache(cacheKey) || [], rows));
    }
    return rows;
  }).finally(() => { if (requests!.get(key) === task) requests!.delete(key); });
  requests.set(key, task);
  return task;
}
export async function warmChatPage(client: SupabaseClient, kind: ChatKind, thread: string, userId: string) {
  if (getChatPageCache(`${userId}:${kind}:${thread}`)) return;
  await loadInitialChatPage(client, kind, thread, userId);
}
export async function warmRecentChats(client: SupabaseClient, userId: string, matches: Match[]) {
  const recent = matches.filter((m) => m.friend_status === null && !m.is_blocked_by_me && m.last_message)
    .sort((a, b) => b.last_message!.created_at.localeCompare(a.last_message!.created_at)).slice(0, 2);
  await Promise.allSettled(recent.map((m) => warmChatPage(client, "friend", m.id, userId)));
}
