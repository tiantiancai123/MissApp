import type { SupabaseClient } from '@supabase/supabase-js';

const PREFIX = 'protected-post://';
let generation = 0;
const releases = new Set<() => void>();
export function protectedImageUri(path: string) { return PREFIX + encodeURIComponent(path); }
export function protectedImagePath(uri: string): string | null {
  if (!uri.startsWith(PREFIX)) return null;
  try {
    const path = decodeURIComponent(uri.slice(PREFIX.length));
    return path && !path.split('/').some(p => !p || p === '.' || p === '..') && !Array.from(path).some(c => c.charCodeAt(0) < 32) ? path : null;
  } catch { return null; }
}
export function protectedThumbnail(path: string) { return path.replace(/__full\.jpg$/, '__thumb.jpg'); }
export function privateImageGeneration() { return generation; }
export function onPrivateImagesCleared(release: () => void) { releases.add(release); return () => { releases.delete(release); }; }
export function clearProtectedImages() { generation++; for (const release of releases) release(); }
/** 每次读取都经 Storage 的用户鉴权；不创建可转发的公开/签名链接。 */
export async function downloadProtectedImage(client: SupabaseClient, path: string) {
  const started = generation;
  const { data: session } = await client.auth.getSession();
  if (!session.session) throw new Error('请登录后查看图片');
  const uid = session.session.user.id;
  const { data, error } = await client.storage.from('post-images').download(path, {}, { cache: 'no-store' });
  const { data: current } = await client.auth.getSession();
  if (error || !data) throw new Error('图片暂时无法访问，请重试');
  if (generation !== started || current.session?.user.id !== uid) throw new Error('图片读取已取消');
  return data;
}

export async function assertPrivateImageStorage(client: SupabaseClient) {
  const { data, error } = await client.rpc('solo_storage_ready');
  if (error || data !== true) throw new Error('图片保护服务尚未升级，暂时请只保存文字记录。');
}
