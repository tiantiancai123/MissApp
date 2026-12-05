import type { Place, Preferences, Weekend } from './model';
import { estimateLeg, planLocalRoute } from './localPlanner';
import { SOLO_CONFIG } from './soloRules';

export function completedStops(value: Weekend): string[] {
  const ids = new Set(value.places.map(p => p.id));
  return [...new Set(value.completedPlaceIds || [])].filter(id => ids.has(id));
}
export function skippedStops(value: Weekend): string[] {
  const done = new Set(completedStops(value));
  const ids = new Set(value.places.map(p => p.id));
  return [...new Set(value.skippedPlaceIds || [])].filter(id => ids.has(id) && !done.has(id));
}
export function nextStopIndex(value: Weekend) {
  const resolved = new Set([...completedStops(value), ...skippedStops(value)]);
  return value.places.findIndex(p => !resolved.has(p.id));
}
export function nextStopLeg(value: Weekend) {
  const index = nextStopIndex(value);
  if (index < 0) return null;
  const done = new Set(completedStops(value));
  const visited = value.places.filter(p => done.has(p.id));
  const continuationVisits = value.continuation?.places.filter(p => done.has(p.id)) || [];
  const from = value.continuation ? continuationVisits[continuationVisits.length - 1] || value.continuation.preferences.origin : visited[visited.length - 1] || value.preferences.origin;
  return estimateLeg(from, value.places[index], value.continuation?.preferences || value.preferences);
}
export function completeNextStop(value: Weekend) {
  const index = nextStopIndex(value);
  if (index < 0) return value;
  const next = { ...value, completedPlaceIds: [...completedStops(value), value.places[index].id], updatedAt: new Date().toISOString() };
  return nextStopIndex(next) < 0 ? { ...next, endReason: skippedStops(next).length ? 'all-resolved' as const : 'all-visited' as const, endedAt: new Date().toISOString() } : next;
}
function snapshot(value: Weekend): Weekend['original'] {
  return value.original || { preferences: value.preferences, places: value.places, stayMinutes: value.stayMinutes };
}
/** 跳过只处理未去地点；重新连接下一段，不改写已经走过的记录。 */
export function skipNextStop(value: Weekend): Weekend {
  const index = nextStopIndex(value);
  if (index < 0) return value;
  const next = { ...value, original: snapshot(value), skippedPlaceIds: [...skippedStops(value), value.places[index].id], updatedAt: new Date().toISOString() };
  return nextStopIndex(next) < 0 ? { ...next, endReason: 'all-resolved', endedAt: new Date().toISOString() } : next;
}
export function endTrip(value: Weekend): Weekend {
  return { ...value, original: snapshot(value), endReason: 'user-ended', endedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
}
export function extendStay(value: Weekend, placeId: string, minutes: number): Weekend {
  if (!value.places.some(p => p.id === placeId) || !Number.isFinite(minutes) || minutes <= 0 || minutes > SOLO_CONFIG.maxExtraMinutes) throw new Error('请填写 1–180 分钟');
  return { ...value, original: snapshot(value), extraStayMinutes: { ...value.extraStayMinutes, [placeId]: (value.extraStayMinutes?.[placeId] || 0) + minutes }, updatedAt: new Date().toISOString() };
}
export function removePlannedStop(value: Weekend, index: number): Weekend | null {
  if (value.places.length <= 1 || !value.places[index]) return null;
  return planLocalRoute(value.preferences, value.variant, value.places.filter((_, i) => i !== index));
}
export function singleStopRoute(value: Weekend, index: number): Weekend | null {
  const place = value.places[index];
  return place ? planLocalRoute(value.preferences, value.variant, [place]) : null;
}
/** 中途新方案只替换未去部分；过去的地点、停留建议和用户标记保持不变。 */
export function continueTrip(previous: Weekend, continuation: Weekend): Weekend {
  const done = new Set([...completedStops(previous), ...skippedStops(previous)]);
  if (continuation.places.some(p => done.has(p.id))) throw new Error('新安排包含已经走过或跳过的地点，请换一个方案');
  const resolved = new Set([...completedStops(previous), ...skippedStops(previous)]);
  const oldIndices = previous.places.map((_, i) => i).filter(i => resolved.has(previous.places[i].id));
  return {
    ...previous, original: snapshot(previous), continuation,
    places: [...oldIndices.map(i => previous.places[i]), ...continuation.places],
    stayMinutes: [...oldIndices.map(i => previous.stayMinutes[i]), ...continuation.stayMinutes],
    legs: [...oldIndices.map(i => previous.legs[i]), ...continuation.legs],
    activities: previous.activities && continuation.activities ? [...oldIndices.map(i => previous.activities![i]), ...continuation.activities] : undefined,
    completedPlaceIds: completedStops(previous), skippedPlaceIds: skippedStops(previous),
    endReason: undefined, endedAt: undefined, updatedAt: new Date().toISOString(),
  };
}
export function pendingPreferences(value: Weekend, input: { origin: Place; hours: number; budget: number; start: string; date: string }): Preferences {
  return { ...value.preferences, ...input };
}
export function tripJournalDraft(title: string, value: Weekend) {
  const visited = completedStops(value);
  const knownHistory = value.endReason !== undefined || value.completedPlaceIds !== undefined || value.skippedPlaceIds !== undefined;
  const places = knownHistory ? value.places.filter(p => visited.includes(p.id)) : value.places;
  return `${title}\n${value.preferences.date} · ${value.preferences.city || '附近出游'}\n${places.length ? places.map(p => p.name).join(' → ') : '今天给自己留了一段慢时光。'}\n\n记录一下这次出门：`;
}
