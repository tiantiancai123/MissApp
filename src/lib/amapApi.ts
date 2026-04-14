import { AMAP_WEB_KEY, AMAP_JS_KEY } from './amapConfig';

export type AmapPoi = {
  id: string;
  name: string;
  address: string;
  location: string; // "lng,lat"
  lat: number;
  lng: number;
};

/** 关键字搜索 POI（地点） */
export async function searchPlaces(keyword: string, city = ''): Promise<AmapPoi[]> {
  if (!keyword.trim()) return [];
  const params = new URLSearchParams({
    key: AMAP_WEB_KEY,
    keywords: keyword,
    city,
    output: 'JSON',
    offset: '10',
  });
  const res = await fetch(`https://restapi.amap.com/v3/place/text?${params}`);
  const json = await res.json();
  if (json.status !== '1' || !json.pois) return [];
  return (json.pois as any[]).map((p) => {
    const [lng, lat] = (p.location as string).split(',').map(Number);
    return { id: p.id, name: p.name, address: p.address || '', location: p.location, lat, lng };
  });
}

/** 逆地理编码：坐标 → 地址 */
export async function reverseGeocode(lat: number, lng: number): Promise<{ address: string; name: string }> {
  const params = new URLSearchParams({
    key: AMAP_WEB_KEY,
    location: `${lng},${lat}`,
    output: 'JSON',
  });
  try {
    const res = await fetch(`https://restapi.amap.com/v3/geocode/regeo?${params}`);
    const json = await res.json();
    if (json.status !== '1') return { address: '', name: '未知地点' };
    const info = json.regeocode?.addressComponent;
    const formatted = json.regeocode?.formatted_address || '未知地点';
    const name = info?.poi || info?.township || formatted.slice(-10);
    return { address: formatted, name };
  } catch {
    return { address: '', name: '未知地点' };
  }
}

/** 生成 Amap WebView 地图 HTML */
export function buildMapHtml(params: {
  checkins: { lat: number; lng: number; name: string; type: string }[];
  planLocations?: { lat: number; lng: number; name: string }[];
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

      // 计划地点（灰色）
      plan.forEach(function(p) {
        new AMap.Marker({
          map: map,
          position: [p.lng, p.lat],
          title: p.name,
          content: '<div style="width:12px;height:12px;background:#ccc;border:2px solid #999;border-radius:50%"></div>'
        });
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
