import type { EnrichedPost } from './footprintsApi';

const CACHE_TTL_MS = 30 * 1000;

type FootprintsTab = 'feed' | 'mine' | 'recommend' | 'local';

type CacheEntry = {
  posts: EnrichedPost[];
  loadedAt: number;
};

const cache = new Map<string, CacheEntry>();
let generation = 0;
export function footprintsCacheGeneration() { return generation; }
export function clearFootprintsCache() {
  generation++;
  cache.clear();
}

const keyFor = (userId: string, tab: FootprintsTab) => `${userId}:${tab}`;

export function getStaleFootprintsCache(userId: string, tab: FootprintsTab): EnrichedPost[] | null {
  return cache.get(keyFor(userId, tab))?.posts ?? null;
}

export function getFootprintsCache(userId: string, tab: FootprintsTab): EnrichedPost[] | null {
  const entry = cache.get(keyFor(userId, tab));
  if (!entry || Date.now() - entry.loadedAt > CACHE_TTL_MS) return null;
  return entry.posts;
}

export function setFootprintsCache(userId: string, tab: FootprintsTab, posts: EnrichedPost[]) {
  cache.set(keyFor(userId, tab), { posts, loadedAt: Date.now() });
}

export function updateCachedFootprint(userId: string, postId: string, update: (p: EnrichedPost) => EnrichedPost | null) {
  for (const scope of ['feed','mine'] as const) {
    const entry = cache.get(keyFor(userId,scope));
    if (entry) entry.posts = entry.posts.flatMap(p => p.id === postId ? update(p) || [] : [p]);
  }
}
export function invalidateFootprints(userId: string) {
  for (const scope of ['feed','mine'] as const) { const entry=cache.get(keyFor(userId,scope)); if(entry) entry.loadedAt=0; }
}
