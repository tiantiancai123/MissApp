import { requestLocationPermission } from '../privacy/permissions';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { distanceMeters } from './checkinApi';
import { logDebug } from './debugLog';
import { ipLocate, reverseGeocode } from './amapApi';
import { webGeolocate } from './amapWebGeolocation';

export const LOCATION_TASK = 'background-location-task';

// 停留检测：超过此距离(米)算移动到新位置
const DWELL_RADIUS = 200;
// 停留超过此时间(分钟)自动打卡
const DWELL_MINUTES = 30;

type DwellState = {
  lat: number;
  lng: number;
  startedAt: number; // timestamp
  checkedIn: boolean;
};

const DWELL_KEY = '@dwell_state';
const PENDING_CHECKINS_KEY = '@pending_checkins';

export type PendingCheckin = {
  lat: number;
  lng: number;
  place_name: string;
  address: string;
  checkin_type: 'planned' | 'auto';
  plan_location_id?: string;
  timestamp: number;
};

/**
 * 读取待处理打卡队列（**不删除**）。
 *
 * 调用方应逐条 insert 成功后再调 removePendingCheckin 从队列移除；
 * 旧实现"先 removeItem 再返回"会在离线 / RLS 失败时把后台 30 分钟停留打卡
 * 与到点自动打卡直接丢掉。
 */
export async function readPendingCheckins(): Promise<PendingCheckin[]> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_CHECKINS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? (list as PendingCheckin[]) : [];
  } catch {
    return [];
  }
}

/** 两条待处理打卡是否是同一条（队列项没有 id，用 时间戳 + 坐标 + 计划地点 识别） */
function samePending(a: PendingCheckin, b: PendingCheckin): boolean {
  return (
    a.timestamp === b.timestamp &&
    a.lat === b.lat &&
    a.lng === b.lng &&
    (a.plan_location_id ?? null) === (b.plan_location_id ?? null) &&
    a.checkin_type === b.checkin_type
  );
}

/** 从队列移除一条（已成功同步到服务端，或已确认为重复项） */
export async function removePendingCheckin(item: PendingCheckin): Promise<void> {
  const list = await readPendingCheckins();
  const next = list.filter((p) => !samePending(p, item));
  if (next.length === list.length) return;
  if (next.length === 0) {
    await AsyncStorage.removeItem(PENDING_CHECKINS_KEY);
  } else {
    await AsyncStorage.setItem(PENDING_CHECKINS_KEY, JSON.stringify(next));
  }
}

/** 添加一个待处理打卡 */
async function addPendingCheckin(c: PendingCheckin) {
  const raw = await AsyncStorage.getItem(PENDING_CHECKINS_KEY);
  const list: PendingCheckin[] = raw ? JSON.parse(raw) : [];
  list.push(c);
  await AsyncStorage.setItem(PENDING_CHECKINS_KEY, JSON.stringify(list));
}

/** 读取今日计划地点（供后台任务判断） */
async function getTodayPlanLocations(): Promise<{ lat: number; lng: number; name: string; address: string; id: string }[]> {
  const raw = await AsyncStorage.getItem('@today_plan_locations');
  if (!raw) return [];
  return JSON.parse(raw);
}

/** 把今日计划地点写入 AsyncStorage 供后台任务读取 */
export async function saveTodayPlanLocations(
  locations: { lat: number; lng: number; name: string; address: string; id: string }[],
) {
  await AsyncStorage.setItem('@today_plan_locations', JSON.stringify(locations));
}

/** 注册后台位置任务 */
TaskManager.defineTask(LOCATION_TASK, async ({ data, error }: any) => {
  if (error) return;
  const locations = data?.locations as Location.LocationObject[];
  if (!locations?.length) return;

  const { latitude: lat, longitude: lng } = locations[locations.length - 1].coords;
  const now = Date.now();

  // --- 1. 检查计划地点是否到达（200m内） ---
  const planLocs = await getTodayPlanLocations();
  for (const loc of planLocs) {
    if (distanceMeters(lat, lng, loc.lat, loc.lng) < 200) {
      // 检查是否已打卡过（防重复）
      const raw = await AsyncStorage.getItem(PENDING_CHECKINS_KEY);
      const pending: PendingCheckin[] = raw ? JSON.parse(raw) : [];
      const alreadyPending = pending.some((p) => p.plan_location_id === loc.id);
      if (!alreadyPending) {
        await addPendingCheckin({
          lat,
          lng,
          place_name: loc.name,
          address: loc.address,
          checkin_type: 'planned',
          plan_location_id: loc.id,
          timestamp: now,
        });
      }
    }
  }

  // --- 2. 停留30分钟自动打卡（非计划地点）---
  const dwellRaw = await AsyncStorage.getItem(DWELL_KEY);
  let dwell: DwellState | null = dwellRaw ? JSON.parse(dwellRaw) : null;

  if (!dwell) {
    dwell = { lat, lng, startedAt: now, checkedIn: false };
  } else if (distanceMeters(lat, lng, dwell.lat, dwell.lng) > DWELL_RADIUS) {
    // 移动了，重置停留
    dwell = { lat, lng, startedAt: now, checkedIn: false };
  } else if (!dwell.checkedIn) {
    const minutesElapsed = (now - dwell.startedAt) / 1000 / 60;
    if (minutesElapsed >= DWELL_MINUTES) {
      dwell.checkedIn = true;
      // 不是计划地点才自动打卡
      const nearPlan = planLocs.some((loc) => distanceMeters(lat, lng, loc.lat, loc.lng) < 300);
      if (!nearPlan) {
        await addPendingCheckin({
          lat,
          lng,
          place_name: '停留地点',
          address: '',
          checkin_type: 'auto',
          timestamp: now,
        });
      }
    }
  }

  await AsyncStorage.setItem(DWELL_KEY, JSON.stringify(dwell));
});

/** 请求并启动后台定位 */
export async function startBackgroundLocation(): Promise<boolean> {
  // 首发版不申请后台位置，使用手动打卡。
  return false;
}

/** 停止后台定位 */
export async function stopBackgroundLocation() {
  const isRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (isRunning) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
  await AsyncStorage.removeItem(DWELL_KEY);
  await AsyncStorage.removeItem('@today_plan_locations');
}

const LAST_POS_KEY = '@last_known_position';

/**
 * 短期缓存（5 分钟内）：
 *   - 5 分钟内进任何需要定位的页面，立即返回缓存坐标 → 体验"瞬间响应"
 *   - 后台静默重定位 + 反查城市
 *     - 城市变了 → 覆盖缓存 + 通过 onLocationChange 通知 UI 刷新
 *     - 城市没变 → 只刷新 timestamp，UI 不动
 *   - 跨城/跨天风险：通过城市名校验后才覆盖，不会出现"郑州显示北京"的问题
 */
const CACHE_TTL_MS = 5 * 60 * 1000;

type CachedPos = {
  lat: number;
  lng: number;
  city: string;
  cityCode?: string;
  savedAt: number;
};

/** 清除本地持久化定位 */
export async function clearLocationCache() {
  try { await AsyncStorage.removeItem(LAST_POS_KEY); } catch {}
}

async function readCache(): Promise<CachedPos | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_POS_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (
      !obj ||
      typeof obj.lat !== 'number' ||
      typeof obj.lng !== 'number' ||
      typeof obj.savedAt !== 'number'
    ) return null;
    return obj as CachedPos;
  } catch { return null; }
}

async function writeCache(p: CachedPos) {
  try { await AsyncStorage.setItem(LAST_POS_KEY, JSON.stringify(p)); } catch {}
}

/** @deprecated 已废弃；保留空实现避免 breaking */
export async function getPersistedPosition(): Promise<{ lat: number; lng: number; savedAt?: number } | null> {
  return null;
}

// ===== 位置变化订阅（跨城刷新 UI 用）=====

export type LocationChangePayload = { lat: number; lng: number; city: string };
type LocationChangeListener = (p: LocationChangePayload) => void;
const _locListeners = new Set<LocationChangeListener>();

/**
 * 订阅位置变化事件。
 * 仅在"后台校验发现城市变化"时触发，UI 应该重新加载基于位置的数据（推荐 POI 等）。
 * 返回一个取消订阅函数。
 */
export function onLocationChange(fn: LocationChangeListener): () => void {
  _locListeners.add(fn);
  return () => { _locListeners.delete(fn); };
}

function _emitLocChange(p: LocationChangePayload) {
  _locListeners.forEach((fn) => { try { fn(p); } catch {} });
}

let _bgRefreshing = false;

/** 后台静默校验：拿一个新坐标 → reverseGeocode → 比对城市 → 决定是否覆盖 + 通知 UI */
async function refreshAndValidateInBackground(prev: CachedPos) {
  if (_bgRefreshing) return;
  _bgRefreshing = true;
  try {
    const fresh = await raceForFreshPosition();
    if (!fresh) {
      logDebug('loc:cache:bg-no-fresh');
      return;
    }
    const r = await reverseGeocode(fresh.lat, fresh.lng);
    const newCity = r.city || '';
    const newCode = r.cityCode || '';
    const cityChanged = !!newCity && !!prev.city && newCity !== prev.city;
    await writeCache({
      lat: fresh.lat,
      lng: fresh.lng,
      city: newCity || prev.city,
      cityCode: newCode || prev.cityCode,
      savedAt: Date.now(),
    });
    if (cityChanged) {
      logDebug('loc:cache:city-changed', { old: prev.city, new: newCity });
      _emitLocChange({ lat: fresh.lat, lng: fresh.lng, city: newCity });
    } else {
      logDebug('loc:cache:bg-refreshed', { city: newCity || prev.city });
    }
  } finally {
    _bgRefreshing = false;
  }
}

/**
 * 首个 fix：双策略——
 *   A) 开 Low + Balanced 两个 watcher，"撩动"系统去定位（不依赖回调，回调在某些国产 ROM 上从来不 tick）
 *   B) 每 700ms 主动 poll 一次 getLastKnownPositionAsync，拿到就 resolve
 * 用 Date.now() 自己算超时，不信 setTimeout（Android 省电模式会把 timer 延后几十秒）。
 */
async function waitFirstFix(maxWaitMs: number): Promise<{ lat: number; lng: number } | null> {
  const startedAt = Date.now();
  const subs: Location.LocationSubscription[] = [];
  let resolved = false;

  const openWatcher = (label: string, accuracy: Location.Accuracy) => {
    Location.watchPositionAsync(
      { accuracy, timeInterval: 1000, distanceInterval: 0 },
      (loc) => {
        // 回调能回最好，不回我们也有 poll 兜着
        logDebug('loc:watch:tick', {
          from: label,
          acc: loc.coords.accuracy,
          lat: loc.coords.latitude.toFixed(5),
          lng: loc.coords.longitude.toFixed(5),
        });
      },
    )
      .then((s) => {
        if (resolved) { try { s.remove(); } catch {} return; }
        subs.push(s);
        logDebug('loc:watch:open', { from: label });
      })
      .catch((e: any) => {
        logDebug('loc:watch:ERR', { from: label, msg: e?.message || String(e) });
      });
  };

  openWatcher('low', Location.Accuracy.Low);
  openWatcher('balanced', Location.Accuracy.Balanced);

  // 轮询 getLastKnownPositionAsync。不限 maxAge/requiredAccuracy，
  // 用 timestamp 判断"是否在这次请求开始后拿到的新 fix"——避免用到其他 App 的老位置。
  // warmupLocation 也会撩动系统，所以接受 startedAt 前 15 秒内的 fix。
  const acceptAfter = startedAt - 15 * 1000;
  try {
    while (Date.now() - startedAt < maxWaitMs) {
      await new Promise<void>((r) => setTimeout(r, 700));
      const last = await Location.getLastKnownPositionAsync({
        maxAge: 30 * 60 * 1000, // 放很宽
      }).catch(() => null);
      const ts = last?.timestamp || 0;
      if (last && ts >= acceptAfter) {
        const elapsed = Date.now() - startedAt;
        logDebug('loc:poll:hit', {
          elapsed_ms: elapsed,
          acc: last.coords.accuracy,
          age_ms: Date.now() - ts,
          lat: last.coords.latitude.toFixed(5),
          lng: last.coords.longitude.toFixed(5),
        });
        resolved = true;
        for (const s of subs) { try { s.remove(); } catch {} }
        return { lat: last.coords.latitude, lng: last.coords.longitude };
      }
      // 调试用：看看 poll 到的是啥（但不用，原因也记一下）
      if (last && ts < acceptAfter) {
        logDebug('loc:poll:stale', { age_ms: Date.now() - ts, acc: last.coords.accuracy });
      }
    }
  } finally {
    resolved = true;
    for (const s of subs) { try { s.remove(); } catch {} }
  }

  logDebug('loc:poll:timeout', { elapsed_ms: Date.now() - startedAt });
  return null;
}

/**
 * 获取当前位置（外层）。
 *
 * 默认走 5 分钟短期缓存：
 *   - cache 命中（5 分钟内）→ 立即返回缓存坐标 + 后台静默校验（跨城会通过 onLocationChange 通知）
 *   - cache 未命中 → 走完整赛跑（GPS / Web / IP）→ 拿到后异步反查城市并写缓存
 *
 * 调 getCurrentPosition({ forceRefresh: true }) 强制跳过缓存（如用户点"重试定位"按钮）。
 */
export async function getCurrentPosition(opts?: { forceRefresh?: boolean }): Promise<{ lat: number; lng: number } | null> {
  const permission = await requestLocationPermission();
  if (!permission.granted) { await clearLocationCache(); return null; }
  const cached = await readCache();
  if (!opts?.forceRefresh && cached && Date.now() - cached.savedAt < CACHE_TTL_MS) {
    logDebug('loc:cache:fast-hit', {
      age_ms: Date.now() - cached.savedAt,
      city: cached.city,
    });
    // fire-and-forget：后台静默校验，不阻塞返回
    refreshAndValidateInBackground(cached).catch(() => {});
    return { lat: cached.lat, lng: cached.lng };
  }

  const fresh = await raceForFreshPosition();
  if (fresh) {
    // 异步反查城市后写缓存，不阻塞 UI
    (async () => {
      const r = await reverseGeocode(fresh.lat, fresh.lng);
      await writeCache({
        lat: fresh.lat,
        lng: fresh.lng,
        city: r.city || '',
        cityCode: r.cityCode || '',
        savedAt: Date.now(),
      });
      logDebug('loc:cache:write', { city: r.city || '(empty)', code: r.cityCode || '(empty)' });
    })().catch(() => {});
  }
  return fresh;
}

/**
 * 跑一次实时定位赛跑（内部）。**只用本次会话内的实时数据**，不读缓存。
 * 策略——GPS / Web / IP 三路并行：
 *   - 阶段 1 (0–3s)  : GPS 或 Web 任一出就用（高精度）
 *   - 阶段 2 (3–10s) : 等 Web（基站/WiFi 混合定位）
 *   - 阶段 3        : IP 兜底
 *   - 阶段 4        : 最后再等 GPS / Web 超时完成
 */
async function raceForFreshPosition(): Promise<{ lat: number; lng: number } | null> {
  const t0 = Date.now();

  const perm = await requestLocationPermission().catch(() => ({ status: 'denied' as const }));
  logDebug('loc:perm', perm.status);
  if (perm.status !== 'granted') return null;

  const svcOn = await Location.hasServicesEnabledAsync().catch(() => true);
  logDebug('loc:svc', svcOn ? 'on' : 'off');

  // 先查一把 fresh 系统缓存——30 秒内、精度 500m 以内（用户 30s 不可能跨城，安全）
  if (perm.status === 'granted' && svcOn) {
    const fresh = await Location.getLastKnownPositionAsync({ maxAge: 30 * 1000, requiredAccuracy: 500 }).catch(() => null);
    if (fresh) {
      logDebug('loc:cache-hit', {
        lat: fresh.coords.latitude.toFixed(5),
        lng: fresh.coords.longitude.toFixed(5),
        acc: fresh.coords.accuracy,
        age_ms: Date.now() - (fresh.timestamp || Date.now()),
      });
      return { lat: fresh.coords.latitude, lng: fresh.coords.longitude };
    }
    logDebug('loc:cache-miss', { waitedMs: Date.now() - t0 });
  }

  // ==== GPS + Web(AMap.Geolocation) + IP 三路并行赛跑 ====
  //
  // 三条路各自独立：
  //   GPS  : expo-location 轮询 getLastKnownPositionAsync，依赖手机 GPS/WiFi，最多 15s
  //          精度最高（5–50m），但在部分机型上不稳定
  //   Web  : WebView 里跑 AMap.Geolocation 插件 → 浏览器 GPS → 高德 WiFi/基站混合 → IP
  //          精度中等（50–500m），**不依赖 expo-location 是否可用**，国内手机成功率最高
  //   IP   : restapi.amap.com/v3/ip，纯 IP 解析，500ms 出结果
  //          精度最差（1–5km），对部分 IP 根本识别不出来
  //
  // 优先级（按精度）：GPS > Web > IP
  // 策略：
  //   阶段 1 (0–3s)  : GPS/Web 谁先出都用（此时段返回的都是高精度结果）
  //   阶段 2 (3–10s) : 再等 Web（基站混合定位），有就用（精度仍 OK）
  //   阶段 3 (10s+)  : IP 兜底
  //   阶段 4        : 实在不行，最后再等 GPS 到 15s

  const gpsPromise = (perm.status === 'granted' && svcOn)
    ? waitFirstFix(15000)
    : Promise.resolve<{ lat: number; lng: number } | null>(null);

  logDebug('loc:web:start');
  const webPromise = webGeolocate(12000).catch((e: any) => {
    logDebug('loc:web:ERR', e?.message || String(e));
    return null;
  });

  logDebug('loc:ip:start');
  const ipPromise = ipLocate().catch((e: any) => {
    logDebug('loc:ip:ERR', e?.message || String(e));
    return null;
  });

  // 阶段 1：3 秒内，GPS 或 Web 任一出结果就用
  const fast = await Promise.race([
    gpsPromise.then((r) => (r ? { ...r, _src: 'gps' as const } : null)),
    webPromise.then((r) => (r ? { lat: r.lat, lng: r.lng, _src: 'web' as const, acc: r.accuracy, sub: r.source } : null)),
    new Promise<null>((r) => setTimeout(() => r(null), 3000)),
  ]);
  if (fast) {
    logDebug('loc:fast-hit', { src: fast._src, elapsed_ms: Date.now() - t0, ...fast });
    return { lat: fast.lat, lng: fast.lng };
  }

  // 阶段 2：再等 Web 最多 7 秒（基站/WiFi 混合定位一般 3–8 秒）
  const webMid = await Promise.race([
    webPromise,
    new Promise<null>((r) => setTimeout(() => r(null), 7000)),
  ]);
  if (webMid) {
    logDebug('loc:web:hit', {
      lat: webMid.lat.toFixed(5), lng: webMid.lng.toFixed(5),
      acc: webMid.accuracy, src: webMid.source,
      elapsed_ms: Date.now() - t0,
    });
    return { lat: webMid.lat, lng: webMid.lng };
  }

  // 阶段 3：Web 也没出，用 IP 兜底
  const ip = await ipPromise;
  if (ip) {
    logDebug('loc:ip:hit', { city: ip.city, lat: ip.lat.toFixed(5), lng: ip.lng.toFixed(5), elapsed_ms: Date.now() - t0 });
    return { lat: ip.lat, lng: ip.lng };
  }
  logDebug('loc:ip:miss', { elapsed_ms: Date.now() - t0 });

  // 阶段 4：IP 也挂，最后再等 GPS / Web 超时完成
  const finalGps = await gpsPromise;
  if (finalGps) {
    logDebug('loc:gps-slow', { ...finalGps, elapsed_ms: Date.now() - t0 });
    return finalGps;
  }
  const finalWeb = await webPromise;
  if (finalWeb) {
    logDebug('loc:web:slow', {
      lat: finalWeb.lat.toFixed(5), lng: finalWeb.lng.toFixed(5),
      acc: finalWeb.accuracy, src: finalWeb.source,
      elapsed_ms: Date.now() - t0,
    });
    return { lat: finalWeb.lat, lng: finalWeb.lng };
  }

  // 彻底失败——UI 应提示用户，不再用任何历史位置兜底
  logDebug('loc:all-failed', { elapsed_ms: Date.now() - t0 });
  return null;
}

/**
 * App 启动/登录后调用：仅触发一次 GPS 预热，让系统缓存里有新鲜定位。
 * 不再持久化到 AsyncStorage。
 */
export async function warmupLocation() {
  try {
    const perm = await Location.getForegroundPermissionsAsync().catch(() => ({ status: 'denied' as const }));
    if (perm.status !== 'granted') return;
    await waitFirstFix(10000);
  } catch {}
}
