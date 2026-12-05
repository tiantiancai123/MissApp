import { describe, expect, it } from 'vitest';
import { getMatchesBackScreen, getTodayRouteBackScreen } from './routeBackTargets';

describe('FullscreenRoutes route helpers', () => {
  it('returns prevScreen when leaving full matches', () => {
    expect(getMatchesBackScreen('full', 'hub', 'hub')).toBe('hub');
    expect(getMatchesBackScreen('full', 'hub', 'my')).toBe('my');
    expect(getMatchesBackScreen('full', 'todayDone', 'footprints')).toBe('footprints');
  });

  it('returns todayRoute when leaving today match from route flow', () => {
    expect(getMatchesBackScreen('todayMatch', 'hub', 'hub')).toBe('todayRoute');
    expect(getMatchesBackScreen('todayMatch', 'planDetail', 'hub')).toBe('todayRoute');
  });

  it('returns todayDone when leaving today match from completed flow', () => {
    expect(getMatchesBackScreen('todayMatch', 'todayDone', 'hub')).toBe('todayDone');
  });

  it('maps today route origins to back screens', () => {
    expect(getTodayRouteBackScreen('hub')).toBe('hub');
    expect(getTodayRouteBackScreen('planDetail')).toBe('planDetail');
    expect(getTodayRouteBackScreen('todayDone')).toBe('todayDone');
  });
});
