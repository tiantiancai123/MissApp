/**
 * 通过隐藏 WebView 跑高德 JS SDK 的 AMap.Geolocation 插件做定位。
 * 高德 JS SDK 的 Geolocation 会自动尝试：浏览器原生 GPS → 高德 WiFi/基站混合定位 → IP 兜底。
 * 其中"WiFi/基站混合定位"不依赖用户 IP 被不被识别，国内手机成功率 95%+。
 *
 * 架构：
 *   - App 顶层挂一个 <AmapGeolocationWebView/>，整个生命周期常驻
 *   - 本文件暴露 webGeolocate() 函数给其他业务调用
 *   - 内部用 pending resolvers 队列串联 RN ↔ WebView 通信
 */
import type WebView from 'react-native-webview';
import { logDebug } from './debugLog';

export type WebGeoResult = { lat: number; lng: number; accuracy: number; source: string };

let webViewRef: WebView | null = null;
let sdkReady = false;
const readyWaiters: Array<(ok: boolean) => void> = [];
const pendingResolvers: Array<(r: WebGeoResult | null) => void> = [];

/** 由 <AmapGeolocationWebView/> 在 mount/unmount 时调用 */
export function _registerWebGeolocationView(ref: WebView | null) {
  webViewRef = ref;
  if (!ref) {
    sdkReady = false;
    // 清掉等待就绪的 waiter 让它们 false return
    while (readyWaiters.length) {
      const w = readyWaiters.shift();
      try { w?.(false); } catch {}
    }
  }
}

/** WebView onMessage 回调里转发过来 */
export function _onWebMessage(data: any) {
  if (!data) return;
  if (data.type === 'ready') {
    if (!sdkReady) {
      sdkReady = true;
      logDebug('amap:web:ready');
      while (readyWaiters.length) {
        const w = readyWaiters.shift();
        try { w?.(true); } catch {}
      }
    }
    return;
  }
  if (data.type === 'result') {
    const resolver = pendingResolvers.shift();
    if (!resolver) return;
    if (data.error) {
      logDebug('amap:web:err', data.error);
      resolver(null);
    } else {
      logDebug('amap:web:ok', {
        lat: Number(data.lat).toFixed(5),
        lng: Number(data.lng).toFixed(5),
        acc: data.accuracy,
        src: data.source,
      });
      resolver({
        lat: Number(data.lat),
        lng: Number(data.lng),
        accuracy: Number(data.accuracy) || -1,
        source: String(data.source || 'amap'),
      });
    }
  }
}

function waitSdkReady(maxMs: number): Promise<boolean> {
  if (sdkReady) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, maxMs);
    readyWaiters.push((ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    });
  });
}

/**
 * 调一次高德 JS 定位。超时或失败返回 null。
 * SDK 没就绪时会等最多 6 秒。
 */
export async function webGeolocate(timeoutMs = 12000): Promise<WebGeoResult | null> {
  if (!webViewRef) {
    logDebug('amap:web:no-view');
    return null;
  }

  const t0 = Date.now();
  const ready = await waitSdkReady(10000);
  if (!ready) {
    logDebug('amap:web:sdk-timeout', { waited_ms: Date.now() - t0 });
    return null;
  }

  const remainMs = Math.max(1500, timeoutMs - (Date.now() - t0));

  return new Promise<WebGeoResult | null>((resolve) => {
    let settled = false;
    const resolver = (r: WebGeoResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const idx = pendingResolvers.indexOf(resolver);
      if (idx >= 0) pendingResolvers.splice(idx, 1);
      logDebug('amap:web:timeout', { elapsed_ms: Date.now() - t0 });
      resolve(null);
    }, remainMs);

    pendingResolvers.push(resolver);

    try {
      logDebug('amap:web:request');
      webViewRef!.injectJavaScript('window.doGeolocate && window.doGeolocate(); true;');
    } catch (e: any) {
      logDebug('amap:web:inject-err', e?.message || String(e));
      const idx = pendingResolvers.indexOf(resolver);
      if (idx >= 0) pendingResolvers.splice(idx, 1);
      clearTimeout(timer);
      settled = true;
      resolve(null);
    }
  });
}
