import React, { createContext, useCallback, useContext, useMemo, useReducer } from 'react';
import type { SavedPlan } from '../lib/plansApi';
import {
  initialNavigationState,
  navigationReducer,
  type NavigationAction,
} from './navigationReducer';
import type { AppNavigationState, AuthedScreen, MatchesMode, PlanDetailOrigin, TodayRouteOrigin } from './types';

type NavigateTo = (screen: AuthedScreen) => void;

export type AppNavigationController = {
  state: AppNavigationState;
  dispatch: React.Dispatch<NavigationAction>;
  navigateTo: NavigateTo;
  openPlanDetail: (payload: {
    planId: string;
    origin: PlanDetailOrigin;
    plan?: SavedPlan | null;
  }) => void;
  enterTodayRoute: (plan: SavedPlan, origin: TodayRouteOrigin) => void;
  openMatches: (mode: MatchesMode, matchId?: string | null) => void;
  resetNavigationForLogout: () => void;
};

const AppNavigationContext = createContext<AppNavigationController | null>(null);

export function AppNavigationProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(navigationReducer, initialNavigationState);

  const navigateTo = useCallback((screen: AuthedScreen) => {
    requestAnimationFrame(() => dispatch({ type: 'navigate', screen }));
  }, []);

  const openPlanDetail = useCallback(
    (payload: { planId: string; origin: PlanDetailOrigin; plan?: SavedPlan | null }) => {
      requestAnimationFrame(() => dispatch({ type: 'openPlanDetail', ...payload }));
    },
    [],
  );

  const enterTodayRoute = useCallback((plan: SavedPlan, origin: TodayRouteOrigin) => {
    requestAnimationFrame(() => dispatch({ type: 'enterTodayRoute', plan, origin }));
  }, []);

  const openMatches = useCallback((mode: MatchesMode, matchId?: string | null) => {
    requestAnimationFrame(() => dispatch({ type: 'openMatches', mode, matchId }));
  }, []);

  const resetNavigationForLogout = useCallback(() => {
    dispatch({ type: 'resetNavigationForLogout' });
  }, []);

  const value = useMemo<AppNavigationController>(
    () => ({
      state,
      dispatch,
      navigateTo,
      openPlanDetail,
      enterTodayRoute,
      openMatches,
      resetNavigationForLogout,
    }),
    [state, dispatch, navigateTo, openPlanDetail, enterTodayRoute, openMatches, resetNavigationForLogout],
  );

  return (
    <AppNavigationContext.Provider value={value}>{children}</AppNavigationContext.Provider>
  );
}

export function useAppNavigation(): AppNavigationController {
  const ctx = useContext(AppNavigationContext);
  if (!ctx) {
    throw new Error('useAppNavigation must be used within AppNavigationProvider');
  }
  return ctx;
}
