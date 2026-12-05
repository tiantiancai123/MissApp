import { Image, Platform } from "react-native";
import * as ImageManipulator from "expo-image-manipulator";

function getImageSize(uri: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ w: 0, h: 0 }), 5000);
    Image.getSize(
      uri,
      (w, h) => {
        clearTimeout(timer);
        resolve({ w, h });
      },
      () => {
        clearTimeout(timer);
        resolve({ w: 0, h: 0 });
      },
    );
  });
}

export type CompressedImage = {
  uri: string;
  /** 压缩后统一输出 jpg；压缩失败时沿用原图扩展名 */
  ext: string;
  contentType: string;
};

type Options = {
  /** 长边上限（px） */
  maxDim?: number;
  /** JPEG 质量 0~1 */
  quality?: number;
  square?: boolean;
  required?: boolean;
};

export function extFromUri(uri: string): string {
  const clean = uri.split("?")[0] || "";
  const m = clean.match(/\.(\w+)$/);
  if (!m) return "jpg";
  const e = m[1].toLowerCase();
  if (e === "jpeg") return "jpg";
  return e;
}

export function contentTypeForExt(ext: string): string {
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "heic" || ext === "heif") return "image/heic";
  return "image/jpeg";
}

/**
 * 上传前把原图（手机直出常 3~8MB）压到长边 ≤ maxDim、JPEG quality。
 * 用 expo-image-manipulator 原生缩放，不把原图读进 JS 内存。
 * 任何失败都回退原图，不阻塞发布。
 */
export async function compressImageForUpload(
  uri: string,
  {
    maxDim = 1600,
    quality = 0.8,
    square = false,
    required = false,
  }: Options = {},
): Promise<CompressedImage> {
  const originalExt = extFromUri(uri);
  const fallback: CompressedImage = {
    uri,
    ext: originalExt,
    contentType: contentTypeForExt(originalExt),
  };

  // web 端 manipulator 依赖 canvas，GIF 等动图不压缩以免丢帧
  if (originalExt === "gif" && !required) return fallback;

  try {
    // 先只读尺寸（Image.getSize 走原生解码头信息，不重新编码），再决定是否 resize
    const { w, h } = await getImageSize(uri);
    if (required && (!w || !h))
      throw new Error("无法读取图片尺寸，请重新选择照片");
    const actions: ImageManipulator.Action[] = [];
    if (square && w > 0 && h > 0) {
      const side = Math.min(w, h);
      actions.push({
        crop: {
          originX: Math.floor((w - side) / 2),
          originY: Math.floor((h - side) / 2),
          width: side,
          height: side,
        },
      });
      if (side > maxDim)
        actions.push({ resize: { width: maxDim, height: maxDim } });
    } else if (w > 0 && h > 0 && Math.max(w, h) > maxDim) {
      actions.push(
        w >= h ? { resize: { width: maxDim } } : { resize: { height: maxDim } },
      );
    }
    const out = await ImageManipulator.manipulateAsync(uri, actions, {
      compress: quality,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    if (!out?.uri) throw new Error("图片压缩失败，请重新选择照片");
    return { uri: out.uri, ext: "jpg", contentType: "image/jpeg" };
  } catch (e) {
    if (required) throw e;
    if (__DEV__) {
      console.warn("[imageCompress] 压缩失败，回退原图", Platform.OS, e);
    }
    return fallback;
  }
}

/** 简易并发限制：limit 个任务同时跑，保持结果顺序 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (true) {
        const i = next++;
        if (i >= items.length) return;
        results[i] = await fn(items[i], i);
      }
    },
  );
  await Promise.all(workers);
  return results;
}
