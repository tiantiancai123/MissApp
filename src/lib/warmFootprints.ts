import type { SupabaseClient } from "@supabase/supabase-js";
import { loadEnrichedPosts, type EnrichedPost } from "./footprintsApi";
import { footprintsCacheGeneration, getFootprintsCache, setFootprintsCache } from "./footprintsCache";

const pending = new WeakMap<SupabaseClient, Map<string, Promise<EnrichedPost[]>>>();
/** Login warm-up and the first visit share the same request, isolated by user and scope. */
export function warmFootprints(client: SupabaseClient, userId: string, scope: "feed" | "mine", force = false): Promise<EnrichedPost[]> {
  const generation = footprintsCacheGeneration();
  const key = `${generation}:${userId}:${scope}`;
  const cached = !force && getFootprintsCache(userId, scope);
  if (cached) return Promise.resolve(cached);
  let requests = pending.get(client);
  if (!requests) { requests = new Map(); pending.set(client, requests); }
  const running = requests.get(key);
  if (running) return running;
  const task = loadEnrichedPosts(client, userId, scope).then(({ posts, error }) => {
    if (error) throw error;
    if (generation === footprintsCacheGeneration()) setFootprintsCache(userId, scope, posts);
    return posts;
  }).finally(() => { if (requests!.get(key) === task) requests!.delete(key); });
  requests.set(key, task);
  return task;
}
