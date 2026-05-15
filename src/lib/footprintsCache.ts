import type { EnrichedPost } from './footprintsApi';

const CACHE_TTL_MS = 30 * 1000;

type CacheEntry = {
  posts: EnrichedPost[];
  loadedAt: number;
};

const cache = new Map<string, CacheEntry>();

const keyFor = (userId: string, tab: 'feed' | 'mine') => `${userId}:${tab}`;

export function getStaleFootprintsCache(userId: string, tab: 'feed' | 'mine'): EnrichedPost[] | null {
  return cache.get(keyFor(userId, tab))?.posts ?? null;
}

export function getFootprintsCache(userId: string, tab: 'feed' | 'mine'): EnrichedPost[] | null {
  const entry = cache.get(keyFor(userId, tab));
  if (!entry || Date.now() - entry.loadedAt > CACHE_TTL_MS) return null;
  return entry.posts;
}

export function setFootprintsCache(userId: string, tab: 'feed' | 'mine', posts: EnrichedPost[]) {
  cache.set(keyFor(userId, tab), { posts, loadedAt: Date.now() });
}
