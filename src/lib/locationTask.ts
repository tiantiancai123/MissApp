import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { distanceMeters } from './checkinApi';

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

/** 读取待处理打卡（App 打开时消费） */
export async function consumePendingCheckins(): Promise<PendingCheckin[]> {
  const raw = await AsyncStorage.getItem(PENDING_CHECKINS_KEY);
  if (!raw) return [];
  await AsyncStorage.removeItem(PENDING_CHECKINS_KEY);
  return JSON.parse(raw) as PendingCheckin[];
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
  const { status: fg } = await Location.requestForegroundPermissionsAsync();
  if (fg !== 'granted') return false;
  const { status: bg } = await Location.requestBackgroundPermissionsAsync();
  if (bg !== 'granted') return false;

  const isRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (!isRunning) {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 3 * 60 * 1000, // 每3分钟更新一次
      distanceInterval: 100,        // 或移动100m更新
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: '一个人的周末',
        notificationBody: '正在追踪今日路线，打卡你到过的地方 🌸',
      },
    });
  }
  return true;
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

/** 获取当前位置 */
export async function getCurrentPosition(): Promise<{ lat: number; lng: number } | null> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: loc.coords.latitude, lng: loc.coords.longitude };
  } catch {
    return null;
  }
}
