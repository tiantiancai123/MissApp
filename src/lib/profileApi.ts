import type { SupabaseClient } from "@supabase/supabase-js";
import { uploadImagePair } from "./uploadImagePair";

export type Profile = {
  id: string;
  user_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  ip_location: string | null;
  visibility: "public" | "hidden";
  created_at: string;
};
const profiles = new WeakMap<
  SupabaseClient,
  Map<string, { profile: Profile; time: number }>
>();
const pending = new WeakMap<
  SupabaseClient,
  Map<string, Promise<{ profile: Profile | null; error: Error | null }>>
>();
export function getCachedProfile(
  client: SupabaseClient,
  userId: string,
): Profile | null {
  return profiles.get(client)?.get(userId)?.profile || null;
}
export function clearProfileCache(client: SupabaseClient) {
  profiles.delete(client);
  pending.delete(client);
}

/** 列表/卡片里自带的资料快照，用于个人主页秒开抬头区 */
export type ProfileHeroPrefetch = Partial<
  Pick<
    Profile,
    "user_name" | "avatar_url" | "bio" | "ip_location" | "visibility"
  >
>;

/** 快照 → 占位 Profile（id 必填；服务端 loadProfile 回来后再覆盖） */
export function profileFromHeroPrefetch(
  userId: string,
  hero: ProfileHeroPrefetch | null | undefined,
): Profile | null {
  if (!hero) return null;
  return {
    id: userId,
    user_name: hero.user_name ?? null,
    avatar_url: hero.avatar_url ?? null,
    bio: hero.bio ?? null,
    ip_location: hero.ip_location ?? null,
    visibility: hero.visibility ?? "public",
    created_at: "",
  };
}

export async function loadProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ profile: Profile | null; error: Error | null }> {
  let cache = profiles.get(supabase);
  if (!cache) {
    cache = new Map();
    profiles.set(supabase, cache);
  }
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.time < 30000)
    return { profile: hit.profile, error: null };
  let requests = pending.get(supabase);
  if (!requests) {
    requests = new Map();
    pending.set(supabase, requests);
  }
  const inflight = requests.get(userId);
  if (inflight) return inflight;
  const work = (async () => {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (data && !error)
      cache!.set(userId, { profile: data as Profile, time: Date.now() });
    return { profile: (data as Profile) || null, error: error as Error | null };
  })().finally(() => {
    requests!.delete(userId);
  });
  requests.set(userId, work);
  return work;
}

export async function loadProfiles(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<Record<string, Profile>> {
  if (!userIds.length) return {};
  let cache = profiles.get(supabase);
  if (!cache) {
    cache = new Map();
    profiles.set(supabase, cache);
  }
  const map: Record<string, Profile> = {};
  const missing = [...new Set(userIds)].filter((id) => {
    const hit = cache!.get(id);
    if (hit && Date.now() - hit.time < 30000) {
      map[id] = hit.profile;
      return false;
    }
    return true;
  });
  if (!missing.length) return map;
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .in("id", missing);
  for (const p of (data || []) as Profile[]) {
    map[p.id] = p;
    cache.set(p.id, { profile: p, time: Date.now() });
  }
  return map;
}

export async function updateProfile(
  supabase: SupabaseClient,
  userId: string,
  patch: Partial<
    Pick<
      Profile,
      "user_name" | "avatar_url" | "bio" | "ip_location" | "visibility"
    >
  >,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from("profiles")
    .upsert({ id: userId, ...patch }, { onConflict: "id" });
  if (!error) {
    const old = profiles.get(supabase)?.get(userId);
    if (old)
      profiles.get(supabase)!.set(userId, {
        profile: { ...old.profile, ...patch },
        time: Date.now(),
      });
  }
  return { error: error as Error | null };
}

/**
 * 上传本地图片到 Supabase Storage，返回 public URL。
 * localUri 来自 expo-image-picker 的 assets[0].uri
 */
export async function uploadAvatar(
  supabase: SupabaseClient,
  userId: string,
  localUri: string,
): Promise<{ url: string | null; error: Error | null }> {
  try {
    const pair = await uploadImagePair(
      supabase,
      "avatars",
      `${userId}/avatar_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      localUri,
      true,
    );
    const path = pair.full;
    const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
    return { url: pub.publicUrl, error: null };
  } catch (e: any) {
    return { url: null, error: e as Error };
  }
}
