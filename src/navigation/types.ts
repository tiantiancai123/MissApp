import type { ProfileHeroPrefetch } from '../lib/profileApi';
import type { SavedPlan } from '../lib/plansApi';

/** 已登录用户的主导航屏（不含 footprints 内的 UserProfile 子层，那层用独立 state 表达） */
export type AuthedScreen =
  | 'hub'
  | 'my'
  | 'dayPlan'
  | 'footprints'
  | 'savedPlans'
  | 'planDetail'
  | 'todayRoute'
  | 'todayDone'
  | 'matches'
  | 'editProfile';

export type MatchesMode = 'full' | 'todayMatch';

export type TodayRouteOrigin = 'hub' | 'planDetail' | 'todayDone';

export type PlanDetailOrigin = 'hub' | 'savedPlans' | 'todayDone';

export type FootprintsProfileView = { id: string; hero: ProfileHeroPrefetch } | null;

export type AppNavigationState = {
  authedScreen: AuthedScreen;
  totalUnread: number;
  pendingChatMatchId: string | null;
  matchesMode: MatchesMode;
  todayRouteOrigin: TodayRouteOrigin;
  planDetailOrigin: PlanDetailOrigin;
  footprintsProfileView: FootprintsProfileView;
  footprintsOpenCompose: boolean;
  savedPlans: SavedPlan[];
  activePlanId: string | null;
  activePlan: SavedPlan | null;
  settingsOpen: boolean;
  debugOpen: boolean;
};
