import type { Place, Transport } from './model';

// 首页默认条件与轮播节奏集中配置；不以城市中心替代真实出发点。
export const PLANNER_DEFAULTS = { hours: 3, budget: 100, radiusKm: 3, transport: 'walk' as Transport };
export const CAROUSEL_CONFIG = { intervalMs: 8000, resumeDelayMs: 20000, aspectRatio: 2.4 };
export const INTEREST_OPTIONS = [
  { id: 'walk', label: '散步放空' }, { id: 'cafe', label: '咖啡小坐' },
  { id: 'food', label: '吃喝逛逛' }, { id: 'culture', label: '书店看展' },
  { id: 'craft', label: '手作体验' }, { id: 'play', label: '轻松娱乐' },
] as const;
export type Interest = typeof INTEREST_OPTIONS[number]['id'];
export function parseInterests(text: string): Interest[] {
  const tokens = text.split(/[|,，、·\s]+/);
  return INTEREST_OPTIONS.filter(x => tokens.includes(x.id) || tokens.includes(x.label)).map(x => x.id);
}
export function interestSummary(values: readonly string[]) {
  return INTEREST_OPTIONS.filter(x => values.includes(x.id)).map(x => x.label).join(' · ');
}
export function nextDeparture(now = new Date()) {
  const next = new Date(now);
  next.setMinutes(Math.floor(next.getMinutes() / 30) * 30 + 30, 0, 0);
  // 夜间不偷偷安排跨日路线，明确提供次日上午的出发条件。
  if (next.getHours() >= 21 || next.getDate() !== now.getDate()) {
    next.setFullYear(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    next.setHours(10, 0, 0, 0);
  }
  return { date: `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`, start: `${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}` };
}
export type StoredPlannerPreferences = { hours: number; budget: number; radiusKm: number; transport: Transport; interests: Interest[] };
export function readPlannerPreferences(raw: string | null): StoredPlannerPreferences | null {
  try {
    const p = JSON.parse(raw || 'null');
    if (!p || !Number.isFinite(p.hours) || p.hours < 1 || p.hours > 12 || !Number.isFinite(p.budget) || p.budget < 0 || p.budget > 10000 || !Number.isFinite(p.radiusKm) || p.radiusKm < 0.5 || p.radiusKm > 10 || !['walk', 'bike', 'shared_bike', 'transit', 'taxi', 'drive'].includes(p.transport)) return null;
    const interests = parseInterests(Array.isArray(p.interests) ? p.interests.join('|') : '');
    return { hours: p.hours, budget: p.budget, radiusKm: p.radiusKm, transport: p.transport, interests: interests.length ? interests : ['walk', 'cafe'] };
  } catch { return null; }
}
export function preferenceReason(place: Place, interests: string) {
  const label = INTEREST_OPTIONS.find(x => x.id === place.kind && parseInterests(interests).includes(x.id))?.label;
  return label ? `符合你选择的「${label}」，已纳入本次时间与预算。` : '位于所选范围内，已纳入本次时间与预算。';
}
