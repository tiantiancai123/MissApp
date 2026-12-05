import { expect, it } from 'vitest';
import { publicStorageUrl } from './storageUrl';
it('routes old public images while preserving external, local and signed URLs', () => {
  const base='https://api.saoirse.asia';
  expect(publicStorageUrl('https://ddnvnfwszgtcfznrhqyu.supabase.co/storage/v1/object/public/avatars/a.jpg',base)).toBe(base+'/storage/v1/object/public/avatars/a.jpg');
  for (const url of ['file:///a.jpg','https://example.test/a.jpg','https://ddnvnfwszgtcfznrhqyu.supabase.co/storage/v1/object/sign/a.jpg?token=abc']) {
    expect(publicStorageUrl(url,base)).toBe(url);
  }
});
