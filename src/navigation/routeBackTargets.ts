import type { AuthedScreen, MatchesMode, TodayRouteOrigin } from './types';

export function getMatchesBackScreen(
  matchesMode: MatchesMode,
  todayRouteOrigin: TodayRouteOrigin,
): AuthedScreen {
  if (matchesMode !== 'todayMatch') return 'hub';
  return todayRouteOrigin === 'todayDone' ? 'todayDone' : 'todayRoute';
}

export function getTodayRouteBackScreen(todayRouteOrigin: TodayRouteOrigin): AuthedScreen {
  if (todayRouteOrigin === 'planDetail') return 'planDetail';
  if (todayRouteOrigin === 'todayDone') return 'todayDone';
  return 'hub';
}
