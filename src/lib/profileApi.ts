import type { SupabaseClient } from '@supabase/supabase-js';
import { decode as decodeBase64 } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system';

export type Profile = {
  id: string;
  user_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  ip_location: string | null;
  visibility: 'public' | 'hidden';
  created_at: string;
};

/** 列表/卡片里自带的资料快照，用于个人主页秒开抬头区 */
export type ProfileHeroPrefetch = Partial<Pick<Profile, 'user_name' | 'avatar_url' | 'bio' | 'ip_location' | 'visibility'>>;

/** 快照 → 占位 Profile（id 必填；服务端 loadProfile 回来后再覆盖） */
export function profileFromHeroPrefetch(userId: string, hero: ProfileHeroPrefetch | null | undefined): Profile | null {
  if (!hero) return null;
  return {
    id: userId,
    user_name: hero.user_name ?? null,
    avatar_url: hero.avatar_url ?? null,
    bio: hero.bio ?? null,
    ip_location: hero.ip_location ?? null,
    visibility: hero.visibility ?? 'public',
    created_at: '',
  };
}

export async function loadProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ profile: Profile | null; error: Error | null }> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  return { profile: (data as Profile) || null, error: error as Error | null };
}

export async function loadProfiles(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<Record<string, Profile>> {
  if (!userIds.length) return {};
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .in('id', userIds);
  const map: Record<string, Profile> = {};
  for (const p of (data || []) as Profile[]) map[p.id] = p;
  return map;
}

export async function updateProfile(
  supabase: SupabaseClient,
  userId: string,
  patch: Partial<Pick<Profile, 'user_name' | 'avatar_url' | 'bio' | 'ip_location' | 'visibility'>>,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('profiles')
    .upsert({ id: userId, ...patch }, { onConflict: 'id' });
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
    const extMatch = localUri.match(/\.(\w+)(?:\?|$)/);
    const ext = (extMatch?.[1] || 'jpg').toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const path = `${userId}/avatar_${Date.now()}.${ext}`;

    const base64 = await FileSystem.readAsStringAsync(localUri, { encoding: FileSystem.EncodingType.Base64 });
    const bytes = decodeBase64(base64);

    const { error: upErr } = await supabase.storage
      .from('avatars')
      .upload(path, bytes, { contentType: mime, upsert: true });
    if (upErr) return { url: null, error: upErr };

    const { data: pub } = supabase.storage.from('avatars').getPublicUrl(path);
    return { url: pub.publicUrl, error: null };
  } catch (e: any) {
    return { url: null, error: e as Error };
  }
}
