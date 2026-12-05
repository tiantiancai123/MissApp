import { NativeModules, Platform } from "react-native";
import * as Location from "expo-location";
import { requestLocationPermission } from "../privacy/permissions";
import { invokeMap } from "./api";
import type { Place } from "./model";

export type WeekendLocation = {
  origin: Place;
  city: string;
  capturedAt: number;
  nearby: Place[];
};
const MAX_AGE_MS = 30000;
const MAX_ACCURACY_METERS = 500;
let cached: WeekendLocation | null = null;
let pending: Promise<WeekendLocation> | null = null;
let generation = 0;
/** Recent, permission-checked in-memory fix prepared before the planner mounts. */
export function getCachedWeekendLocation(): WeekendLocation | null {
  return cached && Date.now() - cached.capturedAt < MAX_AGE_MS ? cached : null;
}
export function clearWeekendLocationCache() {
  generation++;
  cached = null;
  pending = null;
}

export function currentWeekendLocation(force = false): Promise<WeekendLocation> {
  if (pending) return pending;
  const startedGeneration = generation;
  const work = resolveLocation(force).then((value) => {
    if (generation !== startedGeneration) throw new Error("定位已取消，请重新获取位置。");
    cached = value;
    return value;
  }).finally(() => { if (pending === work) pending = null; });
  pending = work;
  return work;
}
async function resolveLocation(force: boolean): Promise<WeekendLocation> {
  const permission = await requestLocationPermission();
  if (!permission.granted) {
    cached = null;
    throw new Error("未开启位置权限，可以直接输入地点搜索，也可以在系统设置中允许定位。");
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    cached = null;
    throw new Error("请先打开手机的位置服务，也可以直接输入地点搜索。");
  }
  if (!force && cached && Date.now() - cached.capturedAt < MAX_AGE_MS) return cached;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const getPosition = async (): Promise<Location.LocationObject> => {
      if (Platform.OS === "android" && NativeModules.WeekendLocation)
        return NativeModules.WeekendLocation.getCurrentPosition();
      const recent = await Location.getLastKnownPositionAsync({ maxAge: MAX_AGE_MS, requiredAccuracy: MAX_ACCURACY_METERS }).catch(() => null);
      return recent || Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    };
    const position = await Promise.race([
      getPosition(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("定位暂时较慢，可以输入地点搜索，或稍后重试。")), 13000);
      }),
    ]);
    if (
      !Number.isFinite(position.coords.latitude) || !Number.isFinite(position.coords.longitude) ||
      (position.coords.accuracy != null && position.coords.accuracy > MAX_ACCURACY_METERS)
    ) throw new Error("当前位置精度不足，请开启精确位置后重试，或输入地点搜索。");
    const data = await invokeMap({
      action: "weekend-origin",
      lat: String(position.coords.latitude),
      lng: String(position.coords.longitude),
      includeNearby: "true",
    });
    if (!data?.origin || !Number.isFinite(data.origin.lat) || !Number.isFinite(data.origin.lng))
      throw new Error("未获取到有效位置，请重新定位。");
    return {
      origin: data.origin,
      city: data.city || "",
      capturedAt: Number.isFinite(position.timestamp) ? Math.min(position.timestamp, Date.now()) : Date.now(),
      nearby: (Array.isArray(data.nearby) ? data.nearby : []).filter((p: Place) => p.id && p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng)).slice(0, 6),
    };
  } finally { if (timer) clearTimeout(timer); }
}
