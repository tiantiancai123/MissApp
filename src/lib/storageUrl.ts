/** Route only this project's public images; never rewrite third-party or signed URLs. */
export function publicStorageUrl(uri: string, apiBase: string): string {
  const prefix = 'https://ddnvnfwszgtcfznrhqyu.supabase.co/storage/v1/object/public/';
  return uri.startsWith(prefix)
    ? `${apiBase.replace(/\/$/, '')}/storage/v1/object/public/${uri.slice(prefix.length)}`
    : uri;
}
