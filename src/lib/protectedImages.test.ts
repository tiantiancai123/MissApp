import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assertPrivateImageStorage, clearProtectedImages, downloadProtectedImage, protectedImagePath, protectedImageUri, protectedThumbnail } from './protectedImages';
import type { SupabaseClient } from '@supabase/supabase-js';
const blob = new Blob(['private-image']);
function client() {
  const getSession = vi.fn(async () => ({ data: { session: { user: { id: 'owner' } } } }));
  const download = vi.fn(async () => ({ data: blob, error: null }));
  const rpc = vi.fn(async () => ({ data: true, error: null }));
  return { auth: { getSession }, storage: { from: vi.fn(() => ({ download })) }, rpc, download };
}
describe('authenticated journal images', () => {
  beforeEach(clearProtectedImages);
  it('uses opaque identifiers without public URLs and validates paths', () => {
    const path = 'owner/post/0__full.jpg';
    expect(protectedImagePath(protectedImageUri(path))).toBe(path);
    expect(protectedThumbnail(path)).toBe('owner/post/0__thumb.jpg');
    for (const uri of ['https://example.test/a', 'protected-post://%GG', protectedImageUri('../secret'), protectedImageUri('u//p')]) expect(protectedImagePath(uri)).toBeNull();
  });
  it('requires a current session and downloads through the authenticated API', async () => {
    const c = client();
    expect(await downloadProtectedImage(c as unknown as SupabaseClient, 'owner/post/0.jpg')).toBe(blob);
    expect(c.download).toHaveBeenCalledWith('owner/post/0.jpg', {}, { cache: 'no-store' });
    c.auth.getSession.mockResolvedValueOnce({ data: { session: null } } as never);
    await expect(downloadProtectedImage(c as unknown as SupabaseClient, 'a')).rejects.toThrow('登录');
  });
  it('cancels a response after logout or account switch, and blocks photo uploads before migration', async () => {
    const c = client();
    c.download.mockImplementationOnce(async () => { clearProtectedImages(); return { data: blob, error: null }; });
    await expect(downloadProtectedImage(c as unknown as SupabaseClient, 'a')).rejects.toThrow('取消');
    c.auth.getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'old' } } } }).mockResolvedValueOnce({ data: { session: { user: { id: 'new' } } } });
    await expect(downloadProtectedImage(c as unknown as SupabaseClient, 'a')).rejects.toThrow('取消');
    c.rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(assertPrivateImageStorage(c as unknown as SupabaseClient)).rejects.toThrow('文字');
  });
});
