import { describe, expect, it } from 'vitest';
import { getMatchesBackScreen, getTodayRouteBackScreen } from './routeBackTargets';

describe('FullscreenRoutes route helpers', () => {
  it('returns hub when leaving full matches', () => {
    expect(getMatchesBackScreen('full', 'hub')).toBe('hub');
  });

  it('returns todayRoute when leaving today match from route flow', () => {
    expect(getMatchesBackScreen('todayMatch', 'hub')).toBe('todayRoute');
    expect(getMatchesBackScreen('todayMatch', 'planDetail')).toBe('todayRoute');
  });

  it('returns todayDone when leaving today match from completed flow', () => {
    expect(getMatchesBackScreen('todayMatch', 'todayDone')).toBe('todayDone');
  });

  it('maps today route origins to back screens', () => {
    expect(getTodayRouteBackScreen('hub')).toBe('hub');
    expect(getTodayRouteBackScreen('planDetail')).toBe('planDetail');
    expect(getTodayRouteBackScreen('todayDone')).toBe('todayDone');
  });
});
