import { describe, expect, it } from 'vitest';
import { preferredRoutes, replaceRouteStop, routeSignature } from './preferredPlanner';
import { completeNextStop, completedStops, nextStopIndex, tripJournalDraft } from './tripProgress';
import { nextDeparture, readPlannerPreferences } from './plannerPreferences';
import type { Place, Preferences } from './model';
const origin: Place = { id: 'origin', name: '起点', address: '', lat: 30, lng: 120 };
const preferences: Preferences = { origin, city: '杭州', date: '2026-10-24', start: '10:00', hours: 3, budget: 100, radiusKm: 3, transport: 'walk', interests: 'walk|cafe' };
const places: Place[] = ['walk', 'cafe', 'food', 'craft', 'walk', 'cafe', 'culture'].map((kind, i) => ({ ...origin, id: `p${i}`, name: `地点${i}`, kind: kind as Place['kind'], solo: 'verified', lat: 30 + 0.0003 * (i + 1) }));
describe('preferred half-day routes', () => {
  it('uses selected interests, actual candidates, unique routes and all time/budget limits', () => {
    const routes = preferredRoutes(preferences, places);
    expect(routes.length).toBeGreaterThan(1);
    expect(new Set(routes.map(routeSignature)).size).toBe(routes.length);
    for (const r of routes) {
      expect(r.places.every(p => ['walk', 'cafe'].includes(p.kind!))).toBe(true);
      expect(r.activities!.reduce((n, a) => n + a.budget, r.transportBudget!)).toBeLessThanOrEqual(100);
      expect(r.legs.reduce((n, leg) => n + leg.minutes, 20) + r.stayMinutes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(180);
    }
    const craft = preferredRoutes({ ...preferences, interests: 'craft' }, places);
    expect(craft[0].places.map(p => p.kind)).toEqual(['craft']);
    expect(preferredRoutes({ ...preferences, interests: 'play' }, places)).toEqual([]);
  });
  it('replaces one station while preserving others and rejecting far, duplicate or unaffordable candidates', () => {
    const r = preferredRoutes(preferences, places)[0];
    const i = r.places.findIndex(p => p.kind === 'cafe');
    expect(i).toBeGreaterThanOrEqual(0);
    const changed = replaceRouteStop(r, i, places)!;
    expect(changed.places[i].id).not.toBe(r.places[i].id);
    expect(changed.places.filter((_, j) => j !== i)).toEqual(r.places.filter((_, j) => j !== i));
    expect(changed.legs).toHaveLength(changed.places.length + 1);
    const cafe = r.places[i];
    expect(replaceRouteStop(r, i, [{ ...cafe, id: 'expensive', cost: 999 }, { ...cafe, id: 'far', lat: 31 }, cafe])).toBeNull();
    expect(replaceRouteStop(r, i, places, places.map(p => p.id))).toBeNull();
    expect(replaceRouteStop(r, 99, places)).toBeNull();
  });
  it('moves progress exactly one station and journals only completed stops without altering the route', () => {
    const r = preferredRoutes(preferences, places)[0];
    const next = completeNextStop(r);
    expect(completedStops(next)).toEqual([r.places[0].id]);
    expect(nextStopIndex(next)).toBe(1);
    expect(r.completedPlaceIds).toBeUndefined();
    expect(next.places).toEqual(r.places);
    const journal = tripJournalDraft('散步', next);
    expect(journal).toContain(r.places[0].name);
    expect(journal).not.toContain(r.places[1].name);
    const done = completeNextStop(next);
    expect(nextStopIndex(done)).toBe(-1);
    expect(completeNextStop(done)).toBe(done);
    expect(completedStops({ ...r, completedPlaceIds: ['unknown', r.places[0].id, r.places[0].id] })).toEqual([r.places[0].id]);
  });
  it('rounds departure forward, handles year boundary and rejects corrupt saved defaults', () => {
    expect(nextDeparture(new Date(2026, 9, 22, 13, 9))).toEqual({ date: '2026-10-22', start: '13:30' });
    expect(nextDeparture(new Date(2026, 11, 31, 23, 50))).toEqual({ date: '2027-01-01', start: '10:00' });
    expect(readPlannerPreferences('{')).toBeNull();
    expect(readPlannerPreferences(JSON.stringify({ hours: 0, budget: 100, radiusKm: 3, transport: 'walk' }))).toBeNull();
    expect(readPlannerPreferences(JSON.stringify({ hours: 3, budget: 0, radiusKm: 0.5, transport: 'walk', interests: ['craft', 'bogus'] }))?.interests).toEqual(['craft']);
  });
});
