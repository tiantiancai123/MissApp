import type { SupabaseClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system";
import { decode } from "base64-arraybuffer";
import { compressImageForUpload } from "./imageCompress";
import { imagePaths } from "./imageVariants";

async function bytes(uri: string): Promise<ArrayBuffer> {
  if (Platform.OS === "web") {
    const response = await fetch(uri);
    if (!response.ok) throw new Error("无法读取所选图片");
    return response.arrayBuffer();
  }
  return decode(
    await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    }),
  );
}
export async function uploadImagePair(
  client: SupabaseClient,
  bucket: string,
  base: string,
  uri: string,
  avatar = false,
) {
  const paths = imagePaths(base);
  const store = client.storage.from(bucket);
  const localFiles = new Set<string>();
  let attempted = false;
  try {
    const full = await compressImageForUpload(uri, {
      maxDim: avatar ? 512 : 1600,
      quality: 0.8,
      square: avatar,
      required: true,
    });
    localFiles.add(full.uri);
    const thumb = await compressImageForUpload(full.uri, {
      maxDim: avatar ? 128 : 360,
      quality: 0.7,
      square: avatar,
      required: true,
    });
    localFiles.add(thumb.uri);
    for (const [path, local] of [
      [paths.full, full.uri],
      [paths.thumb, thumb.uri],
    ]) {
      attempted = true;
      const { error } = await store.upload(path, await bytes(local), {
        contentType: "image/jpeg",
        upsert: false,
      });
      if (error) throw error;
    }
    return paths;
  } catch (error) {
    // A timed-out upload may still have reached Storage; remove both reserved keys.
    if (attempted)
      await store.remove([paths.full, paths.thumb]).catch(() => {});
    throw error;
  } finally {
    for (const local of localFiles) {
      if (Platform.OS !== "web" && local !== uri)
        await FileSystem.deleteAsync(local, { idempotent: true }).catch(
          () => {},
        );
    }
  }
}
