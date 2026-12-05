import type { ProfileHeroPrefetch } from '../lib/profileApi';
import type { SavedPlan } from '../lib/plansApi';

/** 已登录用户的主导航屏（不含 footprints 内的 UserProfile 子层，那层用独立 state 表达） */
export type AuthedScreen =
  | 'hub'
  | 'my'
  | 'dayPlan'
  | 'footprints'
  | 'myFootprints'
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
  /** 上一个主屏，用于各子页面的「返回」按钮，确保从哪进去从哪回来 */
  prevScreen: AuthedScreen;
  totalUnread: number;
  pendingChatMatchId: string | null;
  matchesMode: MatchesMode;
  todayRouteOrigin: TodayRouteOrigin;
  planDetailOrigin: PlanDetailOrigin;
  footprintsProfileView: FootprintsProfileView;
  footprintsOpenCompose: boolean;
  footprintsDraft: string | null;
  savedPlans: SavedPlan[];
  activePlanId: string | null;
  activePlan: SavedPlan | null;
  settingsOpen: boolean;
  debugOpen: boolean;
};
