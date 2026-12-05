import type { Place, Preferences, Weekend } from './model';
import { validatePreferences } from './model';
import { distanceMeters, planLocalRoute } from './localPlanner';
import { parseInterests } from './plannerPreferences';
import { SOLO_CONFIG, soloEligible } from './soloRules';

export const routeSignature = (route: Weekend) => route.places.map(x => x.id).join('|');
function candidatePool(p: Preferences, places: Place[]) {
  const seen = new Set<string>();
  return places.filter(place => {
    if (seen.has(place.id) || !soloEligible(place, p.indoorOnly) || !planLocalRoute(p, 1, [place])) return false;
    seen.add(place.id); return true;
  });
}
/** 多选偏好参与实际组路；不靠改变文案伪装成新方案。 */
export function preferredRoutes(p: Preferences, places: Place[]): Weekend[] {
  const error = validatePreferences(p);
  if (error) throw new Error(error);
  const wanted = parseInterests(p.interests);
  const pool = candidatePool(p, places).filter(x => !wanted.length || wanted.includes(x.kind!));
  const results: Weekend[] = [];
  const keys = new Set<string>();
  for (const anchor of pool.slice(0, SOLO_CONFIG.maxAnchors)) {
    const variant = anchor.kind === 'walk' || anchor.kind === 'culture' ? 1 : anchor.kind === 'play' || anchor.kind === 'craft' ? 2 : 0;
    let route = planLocalRoute(p, variant, [anchor])!;
    for (let station = 1; station < (p.hours <= SOLO_CONFIG.shortTripHours ? 1 : p.hours <= 3 ? SOLO_CONFIG.preferredStops : SOLO_CONFIG.maxStops); station++) {
      const current = route;
      const last = current.places[current.places.length - 1];
      const candidates = pool.filter(x => !current.places.some(y => y.id === x.id || y.kind === x.kind))
        .sort((a, b) => distanceMeters(last, a) - distanceMeters(last, b));
      const next = candidates.map(x => planLocalRoute(p, variant, [...current.places, x])).find(x => x && x.legs.reduce((sum, leg) => sum + leg.minutes, 0) <= p.hours * 60 * SOLO_CONFIG.travelFraction);
      if (!next) break;
      route = next;
    }
    const key = routeSignature(route);
    if (!keys.has(key)) { keys.add(key); results.push(route); }
  }
  const score = (r: Weekend) => Math.min(r.places.length, 2) * 25 - r.legs.reduce((n, x) => n + x.minutes, 0) - Math.max(0, r.places.length - 2) * 8;
  return results.sort((a, b) => score(b) - score(a));
}
export function replaceRouteStop(route: Weekend, index: number, places: Place[], excluded: string[] = []): Weekend | null {
  if (!route.places[index]) return null;
  const current = route.places[index];
  const alternatives = candidatePool(route.preferences, places)
    .filter(x => x.kind === current.kind && !excluded.includes(x.id) && !route.places.some(y => y.id === x.id))
    .sort((a, b) => distanceMeters(current, a) - distanceMeters(current, b));
  for (const place of alternatives) {
    const selected = route.places.map((p, i) => i === index ? place : p);
    const next = planLocalRoute(route.preferences, route.variant, selected);
    if (next) return next;
  }
  return null;
}
export function routeTitle(route: Weekend) {
  const labels: Partial<Record<NonNullable<Place['kind']>, string>> = { walk: '散步', cafe: '喝杯咖啡', culture: '看看书和展', food: '吃点喜欢的', craft: '做点手作', play: '玩点新鲜的' };
  const words = route.places.map(p => labels[p.kind!] || p.name);
  return words.length > 1 ? `${words[0]}，再${words[1]}` : `${words[0]}，慢慢过半天`;
}
