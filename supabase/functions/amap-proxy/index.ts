// supabase/functions/amap-proxy/index.ts
//
// 把客户端 src/lib/amapApi.ts 里"用 AMAP_WEB_KEY 直连高德 REST API"的逻辑搬到服务端。
//
// 一个函数包 4 个 action（部署一次、共用一个 KEY、客户端调用统一）：
//   { action: 'search-places',  keyword, city? }
//   { action: 'search-nearby',  lat, lng, types, radiusMeters?, count? }
//   { action: 'regeo',          lat, lng }
//   { action: 'ip-locate',      ip? }                ← ip 可选，省略则取请求端公网 IP
//
// 部署：
//   supabase secrets set AMAP_WEB_KEY=<your-amap-web-service-key>
//   supabase functions deploy amap-proxy
//
// 客户端调用：
//   const { data, error } = await supabase.functions.invoke('amap-proxy', {
//     body: { action: 'search-places', keyword: '咖啡', city: '北京' },
//   });
//
// 安全收益：
//   - APP 反编译再也拿不到 AMAP_WEB_KEY，第三方刷你高德配额 / 让你被封号的风险消失
//   - 服务端可以加日志、限频、缓存（后续优化）
//   - WebView 用的 AMAP_JS_KEY 仍留在客户端（HTML 里必须能拿到才能渲染地图），
//     这是高德 JS 类 KEY 的固有限制，靠高德后台"包名+SHA1"白名单兜底，不要混淆。

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

// ---------- 通用 ----------

type AmapPoi = {
  id: string;
  name: string;
  address: string;
  location: string;
  lat: number;
  lng: number;
};

type AmapSearchResult = {
  pois: AmapPoi[];
  errorCode?: string;
  errorMsg?: string;
};

function mapPois(raw: unknown[]): AmapPoi[] {
  return (raw || [])
    .filter(
      (
        p,
      ): p is {
        name?: string;
        address?: string;
        location: string;
        id?: string;
      } =>
        !!p &&
        typeof (p as { location?: unknown }).location === "string" &&
        (p as { location: string }).location.includes(","),
    )
    .map((p) => {
      const [lng, lat] = p.location.split(",").map(Number);
      return {
        id: p.id ?? `${p.location}-${p.name}`,
        name: p.name || "未命名地点",
        address: p.address || "",
        location: p.location,
        lat,
        lng,
      };
    });
}

function readableAmapError(infocode?: string, info?: string): string {
  if (!infocode) return info || "未知错误";
  const map: Record<string, string> = {
    "10001": 'KEY 不正确（管理员需检查 AMAP_WEB_KEY 是否为"Web 服务"类型）',
    "10003": "访问过于频繁（QPS 超限，稍后再试）",
    "10004": "单位时间内访问超限（每日配额用完）",
    "10005": "IP 未授权（Web 服务 Key 的白名单不包含当前 IP）",
    "10008": "设备与 KEY 不匹配（需填 Web 服务 KEY，不是 Android SDK KEY）",
    "10009": "KEY 与包名/密钥校验不过",
    "10012": '权限不足（Key 未开通"Web 服务"能力，去控制台开启）',
    "10013": "KEY 已被删除/禁用",
    "20003": "查询信息不存在（附近这个类目暂无结果）",
    USERKEY_PLAT_NOMATCH: 'KEY 类型与接口不匹配（请使用"Web 服务 KEY"）',
  };
  return map[infocode] || `${info || "未知"}（infocode=${infocode}）`;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 7000,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 4 个 action 的具体实现 ----------

async function searchPlaces(
  key: string,
  params: { keyword: string; city?: string },
): Promise<AmapSearchResult> {
  const keyword = String(params.keyword || "").trim();
  if (!keyword) return { pois: [] };
  const qs = new URLSearchParams({
    key,
    keywords: keyword,
    city: params.city || "",
    output: "JSON",
    offset: "20",
  });
  try {
    const res = await fetchWithTimeout(
      `https://restapi.amap.com/v3/place/text?${qs}`,
      7000,
    );
    const json = await res.json();
    if (json.status !== "1") {
      return {
        pois: [],
        errorCode: json.infocode,
        errorMsg: readableAmapError(json.infocode, json.info),
      };
    }
    return { pois: mapPois(json.pois) };
  } catch (e) {
    const aborted = (e as { name?: string })?.name === "AbortError";
    return {
      pois: [],
      errorMsg: aborted ? "请求超时，请重试" : "网络请求失败",
    };
  }
}

const TYPE_TO_KEYWORD: Record<string, string> = {
  "050500": "咖啡",
  "110101": "公园",
  "140700": "书店",
  "140200": "美术馆",
  "050000": "餐饮",
  "110000": "景点",
  "080601": "电影院",
  "060100": "商场",
  "080000": "运动",
};

async function searchNearby(
  key: string,
  params: {
    lat: number;
    lng: number;
    types: string;
    radiusMeters?: number;
    count?: number;
  },
): Promise<AmapSearchResult> {
  const { lat, lng, types } = params;
  const radiusMeters = params.radiusMeters ?? 10000;
  const count = params.count ?? 10;
  const isRealError = (r: AmapSearchResult) =>
    !!r.errorCode && r.errorCode !== "20003" && r.errorCode !== "10044";

  async function aroundCall(
    extra: Record<string, string>,
  ): Promise<AmapSearchResult> {
    const qs = new URLSearchParams({
      key,
      location: `${lng},${lat}`,
      radius: String(radiusMeters),
      output: "JSON",
      offset: String(count),
      extensions: "base",
      ...extra,
    });
    try {
      const res = await fetchWithTimeout(
        `https://restapi.amap.com/v3/place/around?${qs}`,
        7000,
      );
      const json = await res.json();
      if (json.status !== "1") {
        return {
          pois: [],
          errorCode: json.infocode,
          errorMsg: readableAmapError(json.infocode, json.info),
        };
      }
      return { pois: mapPois(json.pois) };
    } catch (e) {
      const aborted = (e as { name?: string })?.name === "AbortError";
      return {
        pois: [],
        errorMsg: aborted ? "请求超时，请重试" : "网络请求失败",
      };
    }
  }

  async function textCall(
    keyword: string,
    useLocation: boolean,
  ): Promise<AmapSearchResult> {
    const p: Record<string, string> = {
      key,
      keywords: keyword,
      output: "JSON",
      offset: String(count),
      extensions: "base",
    };
    if (useLocation) {
      p.location = `${lng},${lat}`;
      p.sortrule = "distance";
    }
    try {
      const res = await fetchWithTimeout(
        `https://restapi.amap.com/v3/place/text?${new URLSearchParams(p)}`,
        7000,
      );
      const json = await res.json();
      if (json.status !== "1") {
        return {
          pois: [],
          errorCode: json.infocode,
          errorMsg: readableAmapError(json.infocode, json.info),
        };
      }
      return { pois: mapPois(json.pois) };
    } catch (e) {
      const aborted = (e as { name?: string })?.name === "AbortError";
      return {
        pois: [],
        errorMsg: aborted ? "请求超时，请重试" : "网络请求失败",
      };
    }
  }

  // 与 src/lib/amapApi.ts 完全相同的 5 级 fallback
  const r1 = await aroundCall({ types, sortrule: "weight" });
  if (r1.pois.length > 0) return r1;
  if (isRealError(r1)) return r1;

  const r2 = await aroundCall({ types, sortrule: "distance" });
  if (r2.pois.length > 0) return r2;
  if (isRealError(r2)) return r2;

  const kw = TYPE_TO_KEYWORD[types];
  if (kw) {
    const r3 = await aroundCall({ keywords: kw, sortrule: "distance" });
    if (r3.pois.length > 0) return r3;
    if (isRealError(r3)) return r3;

    const r4 = await textCall(kw, true);
    if (r4.pois.length > 0) return r4;
    if (isRealError(r4)) return r4;

    const r5 = await textCall(kw, false);
    return r5;
  }
  return r2;
}

type RegeoResult = {
  address: string;
  name: string;
  city: string;
  cityCode: string;
  province: string;
  district: string;
  nearby?: AmapPoi[];
};

async function reverseGeocode(
  key: string,
  params: { lat: number; lng: number; includeNearby?: boolean },
): Promise<RegeoResult> {
  const empty: RegeoResult = {
    address: "",
    name: "未知地点",
    city: "",
    cityCode: "",
    province: "",
    district: "",
  };
  const qs = new URLSearchParams({
    key,
    location: `${params.lng},${params.lat}`,
    output: "JSON",
    extensions: params.includeNearby ? "all" : "base",
    radius: "1000",
  });
  try {
    const res = await fetchWithTimeout(
      `https://restapi.amap.com/v3/geocode/regeo?${qs}`,
      7000,
    );
    const json = await res.json();
    if (json.status !== "1") return empty;
    const info = json.regeocode?.addressComponent || {};
    const formatted: string = json.regeocode?.formatted_address || "未知地点";
    const name: string = info.poi || info.township || formatted.slice(-10);
    const cityRaw = typeof info.city === "string" ? info.city : "";
    const provinceRaw = typeof info.province === "string" ? info.province : "";
    const districtRaw = typeof info.district === "string" ? info.district : "";
    const cityCodeRaw = typeof info.citycode === "string" ? info.citycode : "";
    return {
      address: formatted,
      name,
      city: cityRaw || provinceRaw,
      cityCode: cityCodeRaw,
      province: provinceRaw,
      district: districtRaw,
      ...(params.includeNearby ? {
        nearby: mapPois(json.regeocode?.pois || [])
          .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
          .slice(0, 6).map((p) => ({ ...p, address: typeof p.address === "string" ? p.address : "" })),
      } : {}),
    };
  } catch {
    return empty;
  }
}

async function ipLocate(
  key: string,
  ip: string | undefined,
): Promise<{ lat: number; lng: number; city: string } | null> {
  // 服务端调用时 IP 是 Edge Function 所在的服务器 IP，跟用户手机不一样。
  // 所以一定要把客户端 IP 透传给高德（高德支持 ip 参数）。
  const qs = new URLSearchParams({ key, output: "JSON" });
  if (ip) qs.set("ip", ip);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(`https://restapi.amap.com/v3/ip?${qs}`, {
      signal: ctrl.signal,
    });
    const json = await res.json();
    if (
      json.status !== "1" ||
      typeof json.rectangle !== "string" ||
      !json.rectangle
    )
      return null;
    const parts = json.rectangle.split(";");
    if (parts.length !== 2) return null;
    const [lng1, lat1] = parts[0].split(",").map(Number);
    const [lng2, lat2] = parts[1].split(",").map(Number);
    if ([lng1, lat1, lng2, lat2].some((n) => !Number.isFinite(n))) return null;
    return {
      lat: (lat1 + lat2) / 2,
      lng: (lng1 + lng2) / 2,
      city: typeof json.city === "string" ? json.city : "",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 限频（per-isolate 内存桶）----------
//
// 用户 token 一旦泄漏，就可能被反复调用 amap-proxy 刷我们的高德配额。
// 这里在 isolate 内存里做最简限频：每个 (user_id 或 IP) 60 秒内最多 RATE_LIMIT_MAX 次。
// 冷启动 isolate 会重置——足以挡掉 1 个用户在 1 个会话里反复点滥用，
// 真正"分布式刷库"还得靠 Supabase 项目 / Cloudflare 上层兜底。

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60; // 60 次/分钟，业务最忙路径（搜索 + 反查 + 附近）合起来也用不到

const rateLimitBuckets = new Map<string, number[]>();

function rateLimitKey(req: Request): string {
  // 优先按 JWT sub（用户）限频；没有 JWT 就按 IP（未登录用户走 anon key）
  const auth = req.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/);
  if (m) {
    try {
      const payload = JSON.parse(atob(m[1].split(".")[1]));
      if (payload?.sub) return `u:${payload.sub}`;
    } catch {
      /* 忽略 — 退化为 IP */
    }
  }
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("cf-connecting-ip") ||
    "anon";
  return `ip:${ip}`;
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const arr = rateLimitBuckets.get(key) || [];
  const recent = arr.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    rateLimitBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  rateLimitBuckets.set(key, recent);
  return true;
}

// 周末规划：只返回真实接口数据；空评分和未知票价保留 null。
// Foreground GPS is converted once; nearby POIs and navigation use GCJ-02 throughout.
async function weekendOrigin(key: string, body: Record<string, unknown>) {
  const { lat, lng } = weekendCoordinates(body);
  const qs = new URLSearchParams({
    key,
    locations: `${lng.toFixed(6)},${lat.toFixed(6)}`,
    coordsys: "gps",
  });
  const response = await fetchWithTimeout(
    `https://restapi.amap.com/v3/assistant/coordinate/convert?${qs}`,
    4500,
  );
  const j = await response.json();
  if (j.status !== "1" || typeof j.locations !== "string")
    throw new Error(readableAmapError(j.infocode, j.info));
  const [x, y] = j.locations.split(";")[0].split(",").map(Number);
  if (!Number.isFinite(x) || !Number.isFinite(y))
    throw new Error("高德未返回有效位置，请重新定位");
  const info = await reverseGeocode(key, { lat: y, lng: x, includeNearby: body.includeNearby === "true" });
  return {
    origin: {
      id: "current-location",
      name: "当前位置",
      address: info.address,
      lat: y,
      lng: x,
    },
    city: info.city,
    nearby: info.nearby || [],
  };
}
function weekendCoordinates(body: Record<string, unknown>) {
  const lat = Number(body.lat),
    lng = Number(body.lng);
  if (
    body.lat == null ||
    body.lng == null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  )
    throw new Error("请先获取有效的当前位置");
  return { lat, lng };
}
async function weekendNearby(key: string, body: Record<string, unknown>) {
  const { lat, lng } = weekendCoordinates(body);
  const radius = Number(body.radius);
  if (![1000, 3000, 5000, 10000].includes(radius))
    throw new Error("请选择有效的附近范围");
  // Fixed categories avoid expensive text-search waterfalls and landmark-only routes.
  const categories = [
    { kind: "food", types: "050100|050200|050300|050400|050800" },
    { kind: "cafe", types: "050500|050900" },
    { kind: "walk", types: "110101|110105|061001" },
    { kind: "culture", types: "140100|140200|140400|140500|061205" },
    { kind: "play", types: "080302|080305|080102|080107|080601" },
    { kind: "craft", keyword: "DIY" },
    { kind: "play", keyword: "射箭" },
  ];
  const results: Array<{ kind: string; pois: unknown[]; failed: boolean }> = [];
  let cursor = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (cursor < categories.length) {
        const index = cursor++;
        const c = categories[index];
        try {
          const qs = new URLSearchParams({
            key,
            location: `${lng.toFixed(6)},${lat.toFixed(6)}`,
            radius: String(radius),
            page_size: "20",
            sortrule: c.kind === "walk" ? "distance" : "weight",
            show_fields: "business",
          });
          if (c.types) qs.set("types", c.types);
          if (c.keyword) qs.set("keywords", c.keyword);
          const response = await fetchWithTimeout(
            `https://restapi.amap.com/v5/place/around?${qs}`,
            4000,
          );
          const j = await response.json();
          if (j.status !== "1")
            throw new Error(readableAmapError(j.infocode, j.info));
          const pois = mapPois(j.pois || []).map((p) => {
            const raw = j.pois.find((r: { id: string }) => r.id === p.id);
            const cost = raw?.business?.cost;
            return {
              ...p,
              address: typeof p.address === "string" ? p.address : "",
              category: raw?.type || "",
              kind: c.kind,
              cost:
                typeof cost === "string" &&
                cost.trim() &&
                Number.isFinite(Number(cost))
                  ? Number(cost)
                  : null,
            };
          });
          results[index] = { kind: c.kind, pois, failed: false };
        } catch {
          results[index] = { kind: c.kind, pois: [], failed: true };
        }
      }
    }),
  );
  if (results.every((r) => r.failed))
    throw new Error("附近地点暂时查询失败，请稍后重试");
  return {
    pois: results.flatMap((r) => r.pois),
    partial: results.some((r) => r.failed),
  };
}

async function weekendSearch(key: string, keyword: string, city: string) {
  const qs = new URLSearchParams({
    key,
    keywords: keyword.slice(0, 80),
    region: city,
    city_limit: city ? "true" : "false",
    show_fields: "business",
    page_size: "20",
  });
  const response = await fetchWithTimeout(
    `https://restapi.amap.com/v5/place/text?${qs}`,
  );
  const j = await response.json();
  if (j.status !== "1") throw new Error(readableAmapError(j.infocode, j.info));
  const numeric = (v: unknown) =>
    typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))
      ? Number(v)
      : null;
  return {
    pois: mapPois(j.pois || []).map((p) => {
      const raw = j.pois.find((r: { id: string }) => r.id === p.id);
      return {
        ...p,
        rating: numeric(raw?.business?.rating),
        cost: numeric(raw?.business?.cost),
        category: raw?.type || "",
      };
    }),
  };
}
async function weekendRoute(key: string, body: Record<string, unknown>) {
  const coord = /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/;
  const origin = String(body.origin || ""),
    destination = String(body.destination || "");
  if (
    ![origin, destination].every(
      (c) =>
        coord.test(c) &&
        Math.abs(Number(c.split(",")[0])) <= 180 &&
        Math.abs(Number(c.split(",")[1])) <= 90,
    )
  )
    throw new Error("坐标无效");
  const mode = String(body.transport);
  const paths: Record<string, string> = {
    walk: "v3/direction/walking",
    bike: "v4/direction/bicycling",
    drive: "v3/direction/driving",
    transit: "v3/direction/transit/integrated",
  };
  if (!paths[mode]) throw new Error("交通方式无效");
  const q = new URLSearchParams({
    key,
    origin,
    destination,
    extensions: "all",
  });
  if (mode === "transit") {
    q.set("city", String(body.city || ""));
    q.set("cityd", String(body.city || ""));
    q.set("strategy", "0");
  }
  const response = await fetchWithTimeout(
    `https://restapi.amap.com/${paths[mode]}?${q}`,
    12000,
  );
  const j = await response.json();
  if (mode === "bike" ? j.errcode !== 0 : j.status !== "1")
    throw new Error("交通查询失败，请检查地图服务权限或更换交通方式");
  const root = mode === "bike" ? j.data : j.route;
  const path = mode === "transit" ? root?.transits?.[0] : root?.paths?.[0];
  if (!path) throw new Error("此段没有可用路线，请更换地点或交通方式");
  const minutes = (v: unknown) => Math.max(0, Math.ceil(Number(v || 0) / 60));
  const steps: Record<string, unknown>[] = [];
  if (mode === "transit") {
    for (const segment of path.segments || []) {
      if (Number(segment.walking?.distance) > 0)
        steps.push({
          instruction: `步行约${segment.walking.distance}米`,
          minutes: minutes(segment.walking.duration),
        });
      for (const line of (segment.bus?.buslines || []).slice(0, 1))
        steps.push({
          instruction: line.name,
          minutes: minutes(line.duration),
          line: line.name,
          from: line.departure_stop?.name,
          to: line.arrival_stop?.name,
          direction: line.end_stop,
          stops: Number(line.via_num || 0) + 1,
          entrance: segment.entrance?.name,
          exit: segment.exit?.name,
        });
      if (segment.railway?.name)
        steps.push({
          instruction: segment.railway.name,
          minutes: minutes(segment.railway.time),
        });
    }
  } else
    for (const step of path.steps || [])
      steps.push({
        instruction: step.instruction || "沿路线前进",
        minutes: minutes(step.duration),
      });
  const cost =
    mode === "transit" && typeof path.cost === "string" && path.cost !== ""
      ? Number(path.cost)
      : mode === "walk" || mode === "bike"
        ? 0
        : null;
  return {
    leg: {
      minutes: minutes(path.duration),
      distance: Number(path.distance || 0),
      cost: Number.isFinite(cost) ? cost : null,
      steps,
    },
  };
}

// ---------- HTTP 入口 ----------

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS")
    return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST")
    return jsonResponse({ error: "Method not allowed" }, 405);

  let body: { action?: string; [k: string]: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "请求 body 必须是 JSON" }, 400);
  }

  const action = String(body.action || "");

  // 保活路径：客户端会每隔几分钟发 { action: 'ping' } 把 isolate 唤醒。
  // 故意放在 AMAP_WEB_KEY 校验之前，这样即使 key 没设/被 revoke 也不影响保活。
  if (action === "ping") return jsonResponse({ ok: true, pong: true });

  if (!checkRateLimit(rateLimitKey(req))) {
    return jsonResponse({ error: "调用过于频繁，请稍后再试" }, 429);
  }

  const apiKey = Deno.env.get("AMAP_WEB_KEY");
  if (!apiKey) {
    return jsonResponse(
      { error: "AMap 服务未配置（管理员未设置 AMAP_WEB_KEY）" },
      503,
    );
  }

  try {
    switch (action) {
      case "weekend-origin":
      case "weekend-nearby":
      case "weekend-search":
      case "weekend-route": {
        const authorization = req.headers.get("authorization") || "";
        const project = Deno.env.get("SUPABASE_URL");
        const anon = Deno.env.get("SUPABASE_ANON_KEY");
        if (!project || !anon || !authorization.startsWith("Bearer "))
          return jsonResponse({ error: "请先登录" }, 401);
        const verified = await fetch(`${project}/auth/v1/user`, {
          headers: { Authorization: authorization, apikey: anon },
        });
        if (!verified.ok) return jsonResponse({ error: "登录已过期" }, 401);
        if (action === "weekend-origin")
          return jsonResponse(await weekendOrigin(apiKey, body));
        if (action === "weekend-nearby")
          return jsonResponse(await weekendNearby(apiKey, body));
        return jsonResponse(
          action === "weekend-search"
            ? await weekendSearch(
                apiKey,
                String(body.keyword || ""),
                String(body.city || ""),
              )
            : await weekendRoute(apiKey, body),
        );
      }
      case "search-places": {
        const r = await searchPlaces(apiKey, {
          keyword: String(body.keyword ?? ""),
          city: typeof body.city === "string" ? body.city : "",
        });
        return jsonResponse(r);
      }
      case "search-nearby": {
        const r = await searchNearby(apiKey, {
          lat: Number(body.lat),
          lng: Number(body.lng),
          types: String(body.types ?? ""),
          radiusMeters:
            typeof body.radiusMeters === "number"
              ? body.radiusMeters
              : undefined,
          count: typeof body.count === "number" ? body.count : undefined,
        });
        return jsonResponse(r);
      }
      case "regeo": {
        const r = await reverseGeocode(apiKey, {
          lat: Number(body.lat),
          lng: Number(body.lng),
        });
        return jsonResponse(r);
      }
      case "ip-locate": {
        // 优先用客户端传过来的 ip；否则取请求 header 里的真实 IP（被 Supabase 转发过来的）
        const headerIp =
          req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          req.headers.get("cf-connecting-ip") ||
          undefined;
        const ip = typeof body.ip === "string" && body.ip ? body.ip : headerIp;
        const r = await ipLocate(apiKey, ip);
        return jsonResponse(r);
      }
      default:
        return jsonResponse({ error: `未知 action: ${action}` }, 400);
    }
  } catch (e) {
    return jsonResponse({ error: (e as Error)?.message || String(e) }, 500);
  }
});
