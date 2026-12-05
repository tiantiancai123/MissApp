import { describe, expect, it } from 'vitest';
import { planLocalRoute } from './localPlanner';
import { preferredRoutes } from './preferredPlanner';
import { completeNextStop, continueTrip, endTrip, extendStay, nextStopIndex, nextStopLeg, removePlannedStop, singleStopRoute, skipNextStop, tripJournalDraft } from './tripProgress';
import { soloEligible } from './soloRules';
import type { Place, Preferences } from './model';
const origin: Place = { id: 'origin', name: '真实起点', address: '', lat: 39.9, lng: 116.4 };
const prefs: Preferences = { city: '北京', origin, date: '2026-10-24', start: '10:00', hours: 4, budget: 200, transport: 'walk', radiusKm: 3, interests: 'walk|cafe|culture' };
const points: Place[] = ['walk', 'cafe', 'culture'].map((kind, i) => ({ ...origin, id: `poi${i}`, name: `地点${i}`, kind: kind as Place['kind'], lat: origin.lat + 0.0004 * (i + 1) }));
const route = () => planLocalRoute(prefs, 1, points)!;
describe('flexible solo trip', () => {
  it('skips first and middle stops without claiming they were visited, reconnects the next leg', () => {
    const r = route();
    const skipped = skipNextStop(r);
    expect(skipped.completedPlaceIds).toBeUndefined();
    expect(skipped.skippedPlaceIds).toEqual(['poi0']);
    expect(nextStopIndex(skipped)).toBe(1);
    expect(nextStopLeg(skipped)?.distance).toBeGreaterThan(r.legs[1].distance);
    const visited = completeNextStop(skipped);
    expect(visited.completedPlaceIds).toEqual(['poi1']);
    const ended = skipNextStop(visited);
    expect(nextStopIndex(ended)).toBe(-1);
    expect(ended.endReason).toBe('all-resolved');
    expect(ended.original?.places).toEqual(r.places);
    expect(r.skippedPlaceIds).toBeUndefined();
  });
  it('allows ending before visiting anything and excludes unvisited places from the journal', () => {
    const ended = endTrip(route());
    const draft = tripJournalDraft('一个人的周末', ended);
    expect(ended.endReason).toBe('user-ended');
    expect(draft).toContain('慢时光');
    expect(draft).not.toContain('地点0');
    expect(tripJournalDraft('出门', endTrip(completeNextStop(route())))).toContain('地点0');
    expect(tripJournalDraft('出门', endTrip(completeNextStop(route())))).not.toContain('地点1');
  });
  it('records additional stay without mutating visited stations or guessing location', () => {
    const r = completeNextStop(route());
    const extended = extendStay(r, 'poi0', 30);
    expect(extended.extraStayMinutes?.poi0).toBe(30);
    expect(extended.completedPlaceIds).toEqual(['poi0']);
    expect(extended.places).toEqual(r.places);
    expect(extended.stayMinutes).toEqual(r.stayMinutes);
    expect(() => extendStay(r, 'unknown', 15)).toThrow();
    expect(() => extendStay(r, 'poi0', 0)).toThrow();
    expect(() => extendStay(r, 'poi0', 181)).toThrow();
  });
  it('recalculates single-stop and reduced routes including return travel', () => {
    const r = route();
    const only = singleStopRoute(r, 1)!;
    expect(only.places).toEqual([points[1]]);
    expect(only.legs).toHaveLength(2);
    expect(removePlannedStop(r, 1)?.places).toEqual([points[0], points[2]]);
    expect(removePlannedStop(only, 0)).toBeNull();
    expect(singleStopRoute(r, 99)).toBeNull();
  });
  it('keeps visited and skipped history while adopting only new pending stations', () => {
    const old = skipNextStop(completeNextStop(route()));
    const fresh: Place = { ...points[2], id: 'new', name: '新地方' };
    const continuation = planLocalRoute({ ...prefs, origin: points[0], hours: 2, budget: 80 }, 1, [fresh])!;
    const next = continueTrip(old, continuation);
    expect(next.places.map(p => p.id)).toEqual(['poi0', 'poi1', 'new']);
    expect(next.completedPlaceIds).toEqual(['poi0']);
    expect(next.skippedPlaceIds).toEqual(['poi1']);
    expect(next.legs.length).toBe(next.places.length + 1);
    expect(next.original?.places).toEqual(route().places);
    expect(next.continuation?.preferences.budget).toBe(80);
    expect(() => continueTrip(old, planLocalRoute(prefs, 1, [points[0]])!)).toThrow('已经走过');
    expect(() => continueTrip(old, planLocalRoute(prefs, 1, [points[1]])!)).toThrow('跳过');
  });
  it('uses the explicitly confirmed new origin after changing plans mid-trip', () => {
    const old = completeNextStop(route());
    const newOrigin = { ...origin, id: 'new-origin', lat: 39.905 };
    const fresh = { ...points[2], id: 'fresh', lat: 39.9051 };
    const continuation = planLocalRoute({ ...prefs, origin: newOrigin, hours: 2 }, 1, [fresh])!;
    expect(nextStopLeg(continueTrip(old, continuation))).toEqual(continuation.legs[0]);
  });
  it('does not treat unverified group experiences as solo-ready, and obeys indoor requests', () => {
    expect(soloEligible({ ...points[0], kind: 'craft' })).toBe(false);
    expect(soloEligible({ ...points[0], kind: 'craft', solo: 'verified' })).toBe(true);
    expect(soloEligible({ ...points[0], solo: 'group' })).toBe(false);
    expect(soloEligible(points[0], true)).toBe(false);
    const result = preferredRoutes({ ...prefs, indoorOnly: true }, [...points, { ...points[1], id: 'indoor', category: '咖啡', environment: 'indoor' }]);
    expect(result.length).toBeGreaterThan(0);
    expect(result.every(r => r.places.every(p => p.id === 'indoor'))).toBe(true);
  });
});
