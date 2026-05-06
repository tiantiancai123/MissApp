/**
 * CachedImage —— 全局统一的图片组件。
 *
 * 解决两个问题：
 *   1) APP 之前一部分屏幕用 expo-image，一部分屏幕用 React Native 原生 Image。
 *      RN 原生 Image 没磁盘缓存，每次进同一屏头像/帖子图都会重下，
 *      在网络延迟 150ms+ 的情况下"卡感"很明显。
 *   2) 即使是 expo-image，默认行为也只走 disk cache（首次启动后内存里没东西，
 *      还得读一次磁盘）。memory-disk 双层缓存 + 平滑 transition 可以让
 *      "二次出现的同一张图"几乎瞬时显示。
 *
 * 用法：
 *   import { CachedImage as Image } from '../components/CachedImage';
 *   <Image source={{ uri }} style={...} />
 *
 * 故意保持和 expo-image 完全一致的 props 签名（透传所有 props），所以
 * 全局替换 import 路径就行，不用改任何调用代码。
 */
import React from 'react';
import { Image as ExpoImage, ImageProps } from 'expo-image';

export type CachedImageProps = ImageProps;

export function CachedImage(props: CachedImageProps) {
  // memory-disk = 内存 + 磁盘双层缓存（最优体验）
  // transition  = 出图时 80ms 淡入，避免"突然出现"的硬切感
  return (
    <ExpoImage
      cachePolicy="memory-disk"
      transition={80}
      {...props}
    />
  );
}

// 同名导出，方便 `import { Image } from '../components/CachedImage'` 这种写法
export { CachedImage as Image };
