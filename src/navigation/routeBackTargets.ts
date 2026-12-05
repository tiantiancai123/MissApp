import type { AuthedScreen, MatchesMode, TodayRouteOrigin } from './types';

export function getMatchesBackScreen(
  matchesMode: MatchesMode,
  todayRouteOrigin: TodayRouteOrigin,
  prevScreen: AuthedScreen,
): AuthedScreen {
  if (matchesMode === 'todayMatch') {
    return todayRouteOrigin === 'todayDone' ? 'todayDone' : 'todayRoute';
  }
  // 全模式：从哪里进来就回哪里
  return prevScreen;
}

export function getTodayRouteBackScreen(todayRouteOrigin: TodayRouteOrigin): AuthedScreen {
  if (todayRouteOrigin === 'planDetail') return 'planDetail';
  if (todayRouteOrigin === 'todayDone') return 'todayDone';
  return 'hub';
}
