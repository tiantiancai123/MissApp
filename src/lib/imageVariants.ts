/** Only new uploads use this suffix; legacy files retain their original URL. */
export function imagePaths(base: string) {
  return { full: `${base}__full.jpg`, thumb: `${base}__thumb.jpg` };
}
export function imageDeletionPaths(path: string): string[] {
  return path.endsWith("__full.jpg")
    ? [path, path.replace(/__full\.jpg$/, "__thumb.jpg")]
    : [path];
}
export function thumbnailUrl(uri: string): string {
  if (
    !/^https:\/\/(?:api\.saoirse\.asia|ddnvnfwszgtcfznrhqyu\.supabase\.co)\/storage\/v1\/object\/public\/(?:avatars|post-images)\//.test(
      uri,
    )
  )
    return uri;
  return uri.replace(/__full\.jpg$/, "__thumb.jpg");
}
