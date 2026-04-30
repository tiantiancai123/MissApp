import { AMAP_JS_KEY } from './amapConfig';
import { supabase } from './supabase';
import { logDebug } from './debugLog';

/**
 * 高德 Web 服务 API 客户端封装。
 *
 * 历史变更：
 *   v1（已淘汰）：直接 fetch https://restapi.amap.com，AMAP_WEB_KEY 写死在 amapConfig.ts。
 *                 反编译 APK 即可拿到 KEY，被刷爆配额 / 被高德封号风险高。
 *   v2（当前）  ：所有调用统一走 Supabase Edge Function `amap-proxy`，
 *                 KEY 仅存在 Edge Function 的环境变量里，客户端永远碰不到。
 *
 *   仅 AMAP_JS_KEY 仍在客户端：
 *     - 它只用于 WebView HTML 里 <script src="webapi.amap.com/maps?key=..."> 渲染地图，
 *       天然必须暴露才能跑（这是高德 JS 类 KEY 的固有限制）；
 *     - 安全靠高德后台为该 KEY 配置"包名 + SHA1 指纹白名单"兜底。
 *     - 因此本模块仍 import AMAP_JS_KEY 给 buildMapHtml() 用，但 REST 调用一律走代理。
 */

export type AmapPoi = {
  id: string;
  name: string;
  address: string;
  location: string; // "lng,lat"
  lat: number;
  lng: number;
};

export type AmapSearchResult = {
  pois: AmapPoi[];
  errorCode?: string;
  errorMsg?: string;
};

/**
 * 调一次 amap-proxy Edge Function。
 * 把 supabase.functions.invoke 的 4 种错误（Http/Relay/Fetch/业务）压平成统一形态返回，
 * 上层就不用去判 error?.context 之类细节。
 */
async function callAmapProxy<T>(action: string, body: Record<string, unknown>): Promise<{ data: T | null; errorMsg?: string }> {
  try {
    const { data, error } = await supabase.functions.invoke('amap-proxy', {
      body: { action, ...body },
    });
    if (error) {
      // 502 时 Edge Function 仍会回 JSON body，supabase-js 把它放在 error.context.body
      const ctx = (error as { context?: { body?: string } }).context;
      let serverMsg = '';
      if (ctx?.body) {
        try { serverMsg = JSON.parse(ctx.body)?.error || ''; } catch { /* ignore */ }
      }
      return { data: null, errorMsg: serverMsg || error.message || '调用 amap-proxy 失败' };
    }
    return { data: data as T };
  } catch (e: unknown) {
    return { data: null, errorMsg: (e as Error)?.message || String(e) };
  }
}

/** 关键字搜索 POI（地点） */
export async function searchPlaces(keyword: string, city = ''): Promise<AmapSearchResult> {
  if (!keyword.trim()) return { pois: [] };
  const { data, errorMsg } = await callAmapProxy<AmapSearchResult>('search-places', { keyword, city });
  logDebug('amap:searchPlaces', { keyword, ok: !!data, count: data?.pois?.length, err: errorMsg });
  if (errorMsg) return { pois: [], errorMsg };
  return data || { pois: [] };
}

/**
 * 附近搜索（多级 fallback 在服务端）
 * @param types 高德 type code，如 '050500'
 */
export async function searchNearby(
  lat: number,
  lng: number,
  types: string,
  radiusMeters = 10000,
  count = 10,
): Promise<AmapSearchResult> {
  const { data, errorMsg } = await callAmapProxy<AmapSearchResult>('search-nearby', {
    lat, lng, types, radiusMeters, count,
  });
  logDebug('amap:searchNearby', { types, ok: !!data, count: data?.pois?.length, err: errorMsg });
  if (errorMsg) return { pois: [], errorMsg };
  return data || { pois: [] };
}

export type RegeoResult = {
  address: string;
  name: string;
  /** 城市名（直辖市的 city 字段为空，已自动 fallback 到 province） */
  city: string;
  /** 高德城市编码（如 "0371"），可用于强等值比较 */
  cityCode: string;
  province: string;
  district: string;
};

/** 逆地理编码：坐标 → 地址 */
export async function reverseGeocode(lat: number, lng: number): Promise<RegeoResult> {
  const empty: RegeoResult = { address: '', name: '未知地点', city: '', cityCode: '', province: '', district: '' };
  const { data, errorMsg } = await callAmapProxy<RegeoResult>('regeo', { lat, lng });
  logDebug('amap:regeo', { loc: `${lng},${lat}`, ok: !!data, err: errorMsg });
  if (errorMsg || !data) return empty;
  return data;
}

/**
 * IP 定位：基于手机公网 IP 推断城市中心。
 *
 * 在 Edge Function 端会把"调用方真实 IP"（x-forwarded-for）转给高德，
 * 所以服务端代理也能拿到正确的用户所在城市，不会因为变成"服务器 IP"而错位。
 */
export async function ipLocate(): Promise<{ lat: number; lng: number; city: string } | null> {
  const { data, errorMsg } = await callAmapProxy<{ lat: number; lng: number; city: string } | null>('ip-locate', {});
  logDebug('amap:ip', { ok: !!data, city: data?.city || '[empty]', err: errorMsg });
  if (errorMsg) return null;
  return data || null;
}

/**
 * 生成 Amap WebView 地图 HTML。
 *
 * 注意：这里仍直接拼接 AMAP_JS_KEY —— 这是 JS API 类 KEY 的天然限制（HTML 必须能拿到才能渲染地图）。
 * 安全靠高德后台为该 KEY 设置"应用名 / 包名 / SHA1 指纹"白名单，盗用者改不了 APK 签名就跑不了。
 */
export function buildMapHtml(params: {
  checkins: { lat: number; lng: number; name: string; type: string }[];
  planLocations?: { lat: number; lng: number; name: string; done?: boolean }[];
  center?: { lat: number; lng: number };
}): string {
  const { checkins, planLocations = [], center } = params;
  const mapCenter = center
    ? `[${center.lng}, ${center.lat}]`
    : checkins.length > 0
    ? `[${checkins[0].lng}, ${checkins[0].lat}]`
    : '[116.397428, 39.90923]';

  const checkinsJson = JSON.stringify(checkins);
  const planJson = JSON.stringify(planLocations);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
  <style>
    html,body,#map { margin:0; padding:0; width:100%; height:100%; }
    .info-window { padding:6px 10px; font-size:13px; background:#fff; border-radius:8px; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    window._checkins = ${checkinsJson};
    window._plan = ${planJson};
    window._center = ${mapCenter};
  </script>
  <script src="https://webapi.amap.com/maps?v=1.4.15&key=${AMAP_JS_KEY}&callback=onMapLoad"></script>
  <script>
    function onMapLoad() {
      var map = new AMap.Map('map', {
        zoom: 13,
        center: window._center,
        mapStyle: 'amap://styles/whitesmoke'
      });

      var checkins = window._checkins;
      var plan = window._plan;
      var path = [];

      // 计划地点（未完成灰色，已完成绿色带对勾）
      plan.forEach(function(p) {
        var isDone = p.done;
        var bg = isDone ? '#22C55E' : '#ccc';
        var border = isDone ? '#16A34A' : '#999';
        var inner = isDone
          ? '<div style="width:22px;height:22px;background:' + bg + ';border:2px solid ' + border + ';border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:14px;font-weight:bold;">✓</div>'
          : '<div style="width:12px;height:12px;background:' + bg + ';border:2px solid ' + border + ';border-radius:50%"></div>';
        var marker = new AMap.Marker({
          map: map,
          position: [p.lng, p.lat],
          title: p.name,
          content: inner
        });
        var label = isDone ? '✅ ' + p.name + '（已打卡）' : p.name;
        var info = new AMap.InfoWindow({ content: '<div class="info-window">' + label + '</div>', offset: new AMap.Pixel(0,-20) });
        marker.on('click', function() { info.open(map, marker.getPosition()); });
      });

      // 打卡地点（粉色）
      checkins.forEach(function(c, i) {
        path.push([c.lng, c.lat]);
        var color = c.type === 'planned' ? '#DB2777' : '#F472B6';
        var marker = new AMap.Marker({
          map: map,
          position: [c.lng, c.lat],
          title: c.name,
          content: '<div style="width:16px;height:16px;background:' + color + ';border:2px solid #fff;border-radius:50%;box-shadow:0 2px 4px rgba(0,0,0,.3)"></div>'
        });
        var info = new AMap.InfoWindow({ content: '<div class=\\"info-window\\">' + c.name + '</div>', offset: new AMap.Pixel(0,-20) });
        marker.on('click', function() { info.open(map, marker.getPosition()); });
      });

      // 路线折线
      if (path.length > 1) {
        new AMap.Polyline({ map: map, path: path, strokeColor: '#DB2777', strokeWeight: 3, strokeOpacity: 0.8, strokeDasharray: [10, 5] });
      }

      if (checkins.length > 0) {
        map.setFitView();
      }
    }
  </script>
</body>
</html>`;
}
