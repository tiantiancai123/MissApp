import type { SavedPlan } from '../lib/plansApi';
import type {
  AppNavigationState,
  AuthedScreen,
  MatchesMode,
  PlanDetailOrigin,
  TodayRouteOrigin,
  FootprintsProfileView,
} from './types';

export const initialNavigationState: AppNavigationState = {
  authedScreen: 'hub',
  prevScreen: 'hub',
  totalUnread: 0,
  pendingChatMatchId: null,
  matchesMode: 'full',
  todayRouteOrigin: 'hub',
  planDetailOrigin: 'savedPlans',
  footprintsProfileView: null,
  footprintsOpenCompose: false,
  footprintsDraft: null,
  savedPlans: [],
  activePlanId: null,
  activePlan: null,
  settingsOpen: false,
  debugOpen: false,
};

export type NavigationAction =
  | { type: 'navigate'; screen: AuthedScreen }
  | { type: 'setTotalUnread'; n: number }
  | { type: 'setPendingChatMatchId'; id: string | null }
  | { type: 'setMatchesMode'; mode: MatchesMode }
  | { type: 'setTodayRouteOrigin'; origin: TodayRouteOrigin }
  | { type: 'setPlanDetailOrigin'; origin: PlanDetailOrigin }
  | { type: 'setFootprintsProfileView'; view: FootprintsProfileView }
  | { type: 'openFootprintsCompose'; draft?: string }
  | { type: 'consumeFootprintsCompose' }
  | { type: 'setSavedPlans'; plans: SavedPlan[] }
  | { type: 'setActivePlanId'; id: string | null }
  | { type: 'setActivePlan'; plan: SavedPlan | null }
  | {
      type: 'openPlanDetail';
      planId: string;
      origin: PlanDetailOrigin;
      plan?: SavedPlan | null;
    }
  | { type: 'enterTodayRoute'; plan: SavedPlan; origin: TodayRouteOrigin }
  | { type: 'openMatches'; mode: MatchesMode; matchId?: string | null }
  | { type: 'setSettingsOpen'; open: boolean }
  | { type: 'setDebugOpen'; open: boolean }
  /** 退出登录时恢复导航默认值，避免串号残留 */
  | { type: 'resetNavigationForLogout' };

export function navigationReducer(
  state: AppNavigationState,
  action: NavigationAction,
): AppNavigationState {
  switch (action.type) {
    case 'navigate':
      return { ...state, prevScreen: state.authedScreen, authedScreen: action.screen };
    case 'setTotalUnread':
      // 数值不变时返回同一 state，避免 MatchesScreen 等子组件因 dispatch 反复重渲染
      // 与「内联 onUnreadChange 引用每帧都变」叠加造成死循环卡死。
      return action.n === state.totalUnread ? state : { ...state, totalUnread: action.n };
    case 'setPendingChatMatchId':
      return { ...state, pendingChatMatchId: action.id };
    case 'setMatchesMode':
      return { ...state, matchesMode: action.mode };
    case 'setTodayRouteOrigin':
      return { ...state, todayRouteOrigin: action.origin };
    case 'setPlanDetailOrigin':
      return { ...state, planDetailOrigin: action.origin };
    case 'setFootprintsProfileView':
      return { ...state, footprintsProfileView: action.view };
    case 'openFootprintsCompose':
      return { ...state, prevScreen: state.authedScreen, authedScreen: 'footprints', footprintsProfileView: null, footprintsOpenCompose: true, footprintsDraft: action.draft || null };
    case 'consumeFootprintsCompose':
      return { ...state, footprintsOpenCompose: false, footprintsDraft: null };
    case 'setSavedPlans':
      return { ...state, savedPlans: action.plans };
    case 'setActivePlanId':
      return { ...state, activePlanId: action.id };
    case 'setActivePlan':
      return { ...state, activePlan: action.plan };
    case 'openPlanDetail': {
      const next: AppNavigationState = {
        ...state,
        prevScreen: state.authedScreen,
        activePlanId: action.planId,
        planDetailOrigin: action.origin,
        authedScreen: 'planDetail',
      };
      if (action.plan !== undefined) next.activePlan = action.plan ?? null;
      return next;
    }
    case 'enterTodayRoute':
      return {
        ...state,
        prevScreen: state.authedScreen,
        activePlan: action.plan,
        todayRouteOrigin: action.origin,
        authedScreen: 'todayRoute',
      };
    case 'openMatches':
      return {
        ...state,
        prevScreen: state.authedScreen,
        matchesMode: action.mode,
        pendingChatMatchId: action.matchId ?? null,
        authedScreen: 'matches',
      };
    case 'setSettingsOpen':
      return { ...state, settingsOpen: action.open };
    case 'setDebugOpen':
      return { ...state, debugOpen: action.open };
    case 'resetNavigationForLogout':
      return { ...initialNavigationState };
    default:
      return state;
  }
}
