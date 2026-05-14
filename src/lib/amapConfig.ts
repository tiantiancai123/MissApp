/**
 * 高德 KEY 客户端配置。
 *
 * AMAP_WEB_KEY 已迁移到 Supabase Edge Function `amap-proxy` 的环境变量里。
 * 客户端任何 REST 调用（地点搜索、逆地理、IP 定位）都通过该 Function 代理，
 * 不再持有 Web 服务 KEY。
 *
 * AMAP_JS_KEY 仍留在客户端 —— 这是高德 JS API（webapi.amap.com/maps）
 * 渲染地图必须暴露的 KEY，没法藏。安全靠高德后台为该 KEY 配置:
 *   - 应用名 + 包名（com.xxx.missapp）
 *   - SHA1 指纹（你 release/debug 签名的指纹）
 * 第三方拿到这个 KEY 也调不动（包名/签名对不上会被高德直接拒绝）。
 *
 * 强烈建议：去高德开放平台为该 JS KEY 设置严格的"安全域名 / 包名"白名单。
 *   https://console.amap.com/dev/key/app
 */

/** 高德 JS API KEY（建议用 EXPO_PUBLIC_AMAP_JS_KEY 注入；未设置时使用下述开发默认值） */
const FALLBACK_AMAP_JS_KEY = 'Yb56fd9f859736d0d2861d8edd93a2be7';

export const AMAP_JS_KEY =
  (process.env.EXPO_PUBLIC_AMAP_JS_KEY && process.env.EXPO_PUBLIC_AMAP_JS_KEY.trim()) ||
  FALLBACK_AMAP_JS_KEY;
