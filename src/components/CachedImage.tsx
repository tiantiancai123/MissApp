import React, { useEffect, useState } from "react";
import { Image as ExpoImage, ImageProps } from "expo-image";
import { SUPABASE_URL } from "../../supabaseConfig";
import { publicStorageUrl } from "../lib/storageUrl";
import { thumbnailUrl } from "../lib/imageVariants";
import { downloadProtectedImage, onPrivateImagesCleared, privateImageGeneration, protectedImagePath, protectedThumbnail } from '../lib/protectedImages';
import { supabase } from '../lib/supabase';
import { Platform } from 'react-native';

function ProtectedImage({ path, fullSize = false, ...props }: CachedImageProps & { path: string }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let releaseUrl: string | undefined;
    const started = privateImageGeneration();
    const clear = onPrivateImagesCleared(() => { live = false; setUri(null); if (releaseUrl) URL.revokeObjectURL(releaseUrl); });
    const read = async () => {
      let blob: Blob;
      try { blob = await downloadProtectedImage(supabase, fullSize ? path : protectedThumbnail(path)); }
      catch (error) { if (fullSize || path === protectedThumbnail(path)) throw error; blob = await downloadProtectedImage(supabase, path); }
      if (!live || started !== privateImageGeneration()) return;
      let result: string;
      if (Platform.OS === 'web') { releaseUrl = URL.createObjectURL(blob); result = releaseUrl; }
      else result = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('无法读取图片')); reader.readAsDataURL(blob);
      });
      if (live && started === privateImageGeneration()) setUri(result);
    };
    void read().catch(() => { if (live) props.onError?.({ error: '图片加载失败，请重新登录或重试' }); });
    return () => { live = false; clear(); if (releaseUrl) URL.revokeObjectURL(releaseUrl); };
  }, [path, fullSize]);
  return <ExpoImage {...props} source={uri ? { uri } : undefined} cachePolicy="none" />;
}

export type CachedImageProps = ImageProps & { fullSize?: boolean };
function ResolvedImage({ fullSize = false, ...props }: CachedImageProps) {
  const [fallback, setFallback] = useState(false);
  let hasThumbnail = false;
  const rewrite = (value: string | { uri?: string }) => {
    const uri = typeof value === "string" ? value : value.uri;
    if (!uri) return value;
    const full = publicStorageUrl(uri, SUPABASE_URL);
    const small = thumbnailUrl(full);
    hasThumbnail ||= small !== full;
    const resolved = fullSize || fallback ? full : small;
    return typeof value === "string" ? resolved : { ...value, uri: resolved };
  };
  const raw = props.source;
  const source = Array.isArray(raw)
    ? (raw.map(rewrite) as ImageProps["source"])
    : raw && typeof raw !== "number"
      ? rewrite(raw)
      : raw;
  return (
    <ExpoImage
      cachePolicy="memory-disk"
      transition={80}
      {...props}
      source={source}
      onError={(event) => {
        if (!fullSize && !fallback && hasThumbnail) setFallback(true);
        else props.onError?.(event);
      }}
    />
  );
}
export function CachedImage(props: CachedImageProps) {
  const raw = props.source;
  const uri = typeof raw === 'string' ? raw : raw && !Array.isArray(raw) && typeof raw !== 'number' ? raw.uri : undefined;
  const path = uri ? protectedImagePath(uri) : null;
  if (path) return <ProtectedImage key={path} {...props} path={path} />;
  // Reset fallback when recycled list cells start displaying a different image.
  return <ResolvedImage key={JSON.stringify(props.source)} {...props} />;
}
export { CachedImage as Image };
