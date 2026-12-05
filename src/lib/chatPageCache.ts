import type { Message } from "./matchApi";
let generation = 0;
export function chatCacheGeneration() {
  return generation;
}
const cache = new Map<string, Message[]>();
export function getChatPageCache(key: string): Message[] | undefined {
  return cache.get(key);
}
export function setChatPageCache(key: string, messages: Message[]) {
  cache.delete(key);
  cache.set(key, messages.slice(-80));
  if (cache.size > 20) cache.delete(cache.keys().next().value!);
}
export function clearChatPageCache() {
  generation++;
  cache.clear();
}
