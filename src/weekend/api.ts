import { recordCoreEvent } from '../lib/coreDiagnostics';
import { supabase } from "../lib/supabase";
import type { SavedPlan } from "../lib/plansApi";
import type { Leg, Place, Preferences, Transport, Weekend } from "./model";
import { allocateStays, TITLES, routeTransport } from "./model";
import { weekendError } from "./errors";
import { concurrentMap } from "../lib/concurrentMap";
import { distanceMeters } from "./localPlanner";
import { applyPlaceReviews } from './placeReviews';
import { routeTitle } from './preferredPlanner';
export async function invokeMap(body: Record<string, string>) {
  const started = Date.now();
  const { data, error } = await supabase.functions.invoke("amap-proxy", {
    body,
    timeout: 20000,
  });
  recordCoreEvent(error || data?.error || data?.errorMsg ? 'map_failed' : 'map_ok', Date.now() - started);
  if (error) {
    // FunctionsHttpError carries the server's explanation in its response body.
    let detail: { error?: string; errorMsg?: string } | undefined;
    try {
      detail = await error.context?.clone().json();
    } catch {
      /* Network errors have no HTTP response. */
    }
    throw new Error(weekendError(detail?.error || detail?.errorMsg || error));
  }
  if (data?.error || data?.errorMsg)
    throw new Error(weekendError(data.error || data.errorMsg));
  return data;
}
export async function places(keyword: string, city: string): Promise<Place[]> {
  const data = await invokeMap({ action: "weekend-search", keyword, city });
  return data?.pois || [];
}
export async function route(
  from: Place,
  to: Place,
  transport: Transport,
  city: string,
): Promise<Leg> {
  const data = await invokeMap({
    action: "weekend-route",
    origin: `${from.lng},${from.lat}`,
    destination: `${to.lng},${to.lat}`,
    transport: routeTransport(transport),
    city,
  });
  if (!data?.leg) throw new Error("没有可用交通方案，请换地点或交通方式");
  return data.leg;
}
export async function buildWeekend(
  preferences: Preferences,
  variant: number,
  candidates: Place[],
): Promise<Weekend> {
  let selected = candidates.slice(
    0,
    preferences.hours <= 2 ? 1 : variant === 2 ? 2 : 3,
  );
  // Cache only within this calculation; time-dependent routes never persist across plans.
  const legsByPair = new Map<string, Leg>();
  while (selected.length) {
    const points = [preferences.origin, ...selected, preferences.origin];
    const legs = await concurrentMap(
      points.slice(0, -1),
      2,
      async (from, i) => {
        const to = points[i + 1];
        const key = `${from.lng},${from.lat}>${to.lng},${to.lat}`;
        const cached = legsByPair.get(key);
        if (cached) return cached;
        const leg = await route(
          from,
          to,
          preferences.transport,
          preferences.city,
        );
        legsByPair.set(key, leg);
        return leg;
      },
    );
    const stays = allocateStays(preferences.hours, legs, selected.length);
    const knownTransport = legs.reduce((n, l) => n + (l.cost || 0), 0);
    if (knownTransport > preferences.budget)
      throw new Error("已知交通费用已超过预算，请提高预算或更换交通方式");
    if (stays)
      return {
        preferences,
        variant,
        places: selected,
        legs,
        stayMinutes: stays,
        updatedAt: new Date().toISOString(),
        note: "交通按当前地图查询估算，预留20分钟缓冲。门票、餐饮和预约请另行确认；预算是上限，非已核实总价。",
      };
    selected = selected.slice(0, -1);
  }
  throw new Error("往返交通后没有足够游玩时间，请选择更近的地点或增加时间");
}
export async function saveWeekend(weekend: Weekend): Promise<string> {
  const { data, error } = await supabase.rpc("create_weekend_plan", {
    p_title: weekend.version === 2 ? routeTitle(weekend) : TITLES[weekend.variant],
    p_date: weekend.preferences.date,
    p_weekend: weekend,
  });
  if (error) throw new Error(weekendError(error));
  return data as string;
}
export async function setPlanStatus(
  id: string,
  status: "planned" | "active" | "completed",
) {
  const { error } = await supabase
    .from("saved_plans")
    .update({ status })
    .eq("id", id);
  if (error) throw new Error(weekendError(error));
}
export type WeekendPlan = SavedPlan & {
  weekend?: Weekend;
  status?: "planned" | "active" | "completed";
};


export async function nearbyPlaces(
  origin: Place,
  radiusKm: number,
): Promise<{ pois: Place[]; partial: boolean }> {
  if (!Number.isFinite(radiusKm) || radiusKm < 0.5 || radiusKm > 10)
    throw new Error("附近范围请输入0.5至10公里");
  // The deployed proxy accepts fixed search envelopes. Query the next envelope,
  // then strictly filter to the user's exact radius, including decimals.
  const searchKm = [1, 3, 5, 10].find((km) => km >= radiusKm)!;
  const data = await invokeMap({
    action: "weekend-nearby",
    lat: String(origin.lat),
    lng: String(origin.lng),
    radius: String(searchKm * 1000),
  });
  return {
    pois: applyPlaceReviews((data?.pois || []).filter((place: Place) => distanceMeters(origin, place) <= radiusKm * 1000)),
    partial: !!data?.partial,
  };
}
