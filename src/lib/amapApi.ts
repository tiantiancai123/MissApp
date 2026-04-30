import { AMAP_WEB_KEY, AMAP_JS_KEY } from './amapConfig';
import { logDebug } from './debugLog';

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

function mapPois(raw: any[]): AmapPoi[] {
  return (raw || [])
    .filter((p) => p && typeof p.location === 'string' && p.location.includes(','))
    .map((p) => {
      const [lng, lat] = (p.location as string).split(',').map(Number);
      return {
        id: p.id ?? `${p.location}-${p.name}`,
        name: p.name || '未命名地点',
        address: p.address || '',
        location: p.location,
        lat,
        lng,
      };
    });
}

/** 解读高德 infocode 为人话 */
function readableAmapError(infocode?: string, info?: string): string {
  if (!infocode) return info || '未知错误';
  const map: Record<string, string> = {
    '10001': 'KEY 不正确（检查 AMAP_WEB_KEY 是否为"Web 服务"类型）',
    '10003': '访问过于频繁（QPS 超限，稍后再试）',
    '10004': '单位时间内访问超限（每日配额用完）',
    '10005': 'IP 未授权（Web 服务 Key 的白名单不包含当前 IP）',
    '10008': '设备与 KEY 不匹配（你可能填了 Android SDK KEY，应填 Web 服务 KEY）',
    '10009': 'KEY 与包名/密钥校验不过',
    '10012': '权限不足（Key 未开通"Web 服务"能力，去控制台开启）',
    '10013': 'KEY 已被删除/禁用',
    '20003': '查询信息不存在（附近这个类目暂无结果）',
    'USERKEY_PLAT_NOMATCH': 'KEY 类型与接口不匹配（请使用"Web 服务 KEY"）',
  };
  return map[infocode] || `${info || '未知'}（infocode=${infocode}）`;
}

/** 带超时的 fetch */
async function fetchWithTimeout(url: string, timeoutMs = 7000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** 关键字搜索 POI（地点） */
export async function searchPlaces(keyword: string, city = ''): Promise<AmapSearchResult> {
  if (!keyword.trim()) return { pois: [] };
  const params = new URLSearchParams({
    key: AMAP_WEB_KEY,
    keywords: keyword,
    city,
    output: 'JSON',
    offset: '20',
  });
  try {
    const res = await fetchWithTimeout(`https://restapi.amap.com/v3/place/text?${params}`, 7000);
    const json = await res.json();
    logDebug('amap:searchPlaces', { keyword, status: json.status, infocode: json.infocode, info: json.info, count: json.pois?.length });
    if (json.status !== '1') {
      return { pois: [], errorCode: json.infocode, errorMsg: readableAmapError(json.infocode, json.info) };
    }
    return { pois: mapPois(json.pois) };
  } catch (e: any) {
    const aborted = e?.name === 'AbortError';
    logDebug('amap:searchPlaces:ERR', { aborted, msg: e?.message || String(e) });
    return { pois: [], errorMsg: aborted ? '请求超时，请重试' : '网络请求失败，请检查网络连接' };
  }
}

/** 关键字列表（中文）从 types 映射，用于 fallback 关键字搜索 */
const TYPE_TO_KEYWORD: Record<string, string> = {
  '050500': '咖啡',
  '110101': '公园',
  '140700': '书店',
  '140200': '美术馆',
  '050000': '餐饮',
  '110000': '景点',
  '080601': '电影院',
  '060100': '商场',
  '080000': '运动',
};

/**
 * 附近搜索（多级 fallback），"无结果"（20003）会继续下一级：
 *   1) place/around  ＋ types ＋ weight
 *   2) place/around  ＋ types ＋ distance
 *   3) place/around  ＋ keywords ＋ distance
 *   4) place/text    ＋ keywords ＋ location 参数（按距离，不限 radius）
 *   5) place/text    ＋ keywords 全国搜索（最后兜底）
 *
 * 只有"真错"（KEY/网络/QPS 等）才提前 return；单纯"无结果"继续。
 */
export async function searchNearby(
  lat: number,
  lng: number,
  types: string,
  radiusMeters = 10000,
  count = 10,
): Promise<AmapSearchResult> {
  const isRealError = (r: AmapSearchResult) =>
    !!r.errorCode && r.errorCode !== '20003' && r.errorCode !== '10044';

  async function aroundCall(extra: Record<string, string>): Promise<AmapSearchResult> {
    const params = new URLSearchParams({
      key: AMAP_WEB_KEY,
      location: `${lng},${lat}`,
      radius: String(radiusMeters),
      output: 'JSON',
      offset: String(count),
      extensions: 'base',
      ...extra,
    });
    try {
      const res = await fetchWithTimeout(`https://restapi.amap.com/v3/place/around?${params}`, 7000);
      const json = await res.json();
      logDebug('amap:around', { loc: `${lng},${lat}`, r: radiusMeters, ...extra, status: json.status, infocode: json.infocode, count: json.pois?.length });
      if (json.status !== '1') return { pois: [], errorCode: json.infocode, errorMsg: readableAmapError(json.infocode, json.info) };
      return { pois: mapPois(json.pois) };
    } catch (e: any) {
      const aborted = e?.name === 'AbortError';
      logDebug('amap:around:ERR', { aborted, msg: e?.message || String(e) });
      return { pois: [], errorMsg: aborted ? '请求超时，请重试' : '网络请求失败，请检查网络连接' };
    }
  }

  /** 用 place/text 在附近搜（高德文本搜索也支持 location 参数 + 距离排序） */
  async function textCall(keyword: string, useLocation: boolean): Promise<AmapSearchResult> {
    const params: Record<string, string> = {
      key: AMAP_WEB_KEY,
      keywords: keyword,
      output: 'JSON',
      offset: String(count),
      extensions: 'base',
    };
    if (useLocation) {
      params.location = `${lng},${lat}`;
      params.sortrule = 'distance';
    }
    try {
      const res = await fetchWithTimeout(`https://restapi.amap.com/v3/place/text?${new URLSearchParams(params)}`, 7000);
      const json = await res.json();
      logDebug('amap:text', { keyword, useLocation, status: json.status, infocode: json.infocode, count: json.pois?.length });
      if (json.status !== '1') return { pois: [], errorCode: json.infocode, errorMsg: readableAmapError(json.infocode, json.info) };
      return { pois: mapPois(json.pois) };
    } catch (e: any) {
      const aborted = e?.name === 'AbortError';
      logDebug('amap:text:ERR', { aborted, msg: e?.message || String(e) });
      return { pois: [], errorMsg: aborted ? '请求超时，请重试' : '网络请求失败，请检查网络连接' };
    }
  }

  // 1) around + types + weight
  const r1 = await aroundCall({ types, sortrule: 'weight' });
  if (r1.pois.length > 0) return r1;
  if (isRealError(r1)) return r1;

  // 2) around + types + distance
  const r2 = await aroundCall({ types, sortrule: 'distance' });
  if (r2.pois.length > 0) return r2;
  if (isRealError(r2)) return r2;

  // 3) around + keywords
  const kw = TYPE_TO_KEYWORD[types];
  if (kw) {
    const r3 = await aroundCall({ keywords: kw, sortrule: 'distance' });
    if (r3.pois.length > 0) return r3;
    if (isRealError(r3)) return r3;

    // 4) text + keywords + location（不限 radius，按距离）
    const r4 = await textCall(kw, true);
    if (r4.pois.length > 0) return r4;
    if (isRealError(r4)) return r4;

    // 5) text + keywords，最后兜底：全国按匹配度
    const r5 = await textCall(kw, false);
    if (r5.pois.length > 0) return r5;
    return r5;
  }

  return r2;
}

export type RegeoResult = {
  address: string;
  name: string;
  /** 城市名（注意直辖市的 city 字段为空，已自动 fallback 到 province） */
  city: string;
  /** 高德城市编码（如 "0371"），可用于强等值比较 */
  cityCode: string;
  province: string;
  district: string;
};

/** 逆地理编码：坐标 → 地址 */
export async function reverseGeocode(lat: number, lng: number): Promise<RegeoResult> {
  const empty: RegeoResult = { address: '', name: '未知地点', city: '', cityCode: '', province: '', district: '' };
  const params = new URLSearchParams({
    key: AMAP_WEB_KEY,
    location: `${lng},${lat}`,
    output: 'JSON',
    extensions: 'base',
  });
  try {
    const res = await fetch(`https://restapi.amap.com/v3/geocode/regeo?${params}`);
    const json = await res.json();
    logDebug('amap:regeo', { loc: `${lng},${lat}`, status: json.status, infocode: json.infocode });
    if (json.status !== '1') return empty;
    const info = json.regeocode?.addressComponent || {};
    const formatted = json.regeocode?.formatted_address || '未知地点';
    const name = info.poi || info.township || formatted.slice(-10);
    // 城市字段：直辖市 city 为空，fallback 到 province；高德 city 字段在数组类型时也要兼容
    const cityRaw = typeof info.city === 'string' ? info.city : '';
    const provinceRaw = typeof info.province === 'string' ? info.province : '';
    const districtRaw = typeof info.district === 'string' ? info.district : '';
    const cityCodeRaw = typeof info.citycode === 'string' ? info.citycode : '';
    return {
      address: formatted,
      name,
      city: cityRaw || provinceRaw,
      cityCode: cityCodeRaw,
      province: provinceRaw,
      district: districtRaw,
    };
  } catch (e: any) {
    logDebug('amap:regeo:ERR', { msg: e?.message || String(e) });
    return empty;
  }
}

/** IP 定位：基于手机公网 IP 推断当前城市中心坐标（精度到区级，不依赖 GPS） */
export async function ipLocate(): Promise<{ lat: number; lng: number; city: string } | null> {
  const params = new URLSearchParams({ key: AMAP_WEB_KEY, output: 'JSON' });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://restapi.amap.com/v3/ip?${params}`, { signal: controller.signal });
    const json = await res.json();
    logDebug('amap:ip', {
      status: json.status,
      infocode: json.infocode,
      info: json.info,
      city: typeof json.city === 'string' ? json.city : '[empty]',
      province: typeof json.province === 'string' ? json.province : '[empty]',
      rectType: typeof json.rectangle,
      hasRect: typeof json.rectangle === 'string' && json.rectangle.length > 0,
    });
    // 高德在"IP 无法识别城市"时，会把 rectangle/city/province 都返回成空数组 []（而非空字符串）
    // 必须用 typeof 判断才不会炸
    if (json.status !== '1' || typeof json.rectangle !== 'string' || !json.rectangle) return null;
    const parts = json.rectangle.split(';');
    if (parts.length !== 2) return null;
    const [lng1, lat1] = parts[0].split(',').map(Number);
    const [lng2, lat2] = parts[1].split(',').map(Number);
    if ([lng1, lat1, lng2, lat2].some((n) => !Number.isFinite(n))) return null;
    return {
      lat: (lat1 + lat2) / 2,
      lng: (lng1 + lng2) / 2,
      city: typeof json.city === 'string' ? json.city : '',
    };
  } catch (e: any) {
    const aborted = e?.name === 'AbortError';
    logDebug('amap:ip:ERR', { aborted, msg: e?.message || String(e) });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 生成 Amap WebView 地图 HTML */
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
