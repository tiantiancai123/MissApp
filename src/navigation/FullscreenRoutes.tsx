import React, { useCallback } from 'react';
import { GestureBackView } from '../components/GestureBackView';
import { FootprintsScreen } from '../components/FootprintsScreen';
import { PlanDetailScreen } from '../screens/PlanDetailScreen';
import { TodayRouteScreen } from '../screens/TodayRouteScreen';
import { MatchesScreen } from '../screens/MatchesScreen';
import { EditProfileScreen } from '../screens/EditProfileScreen';
import { TodayCompletedScreen } from '../screens/TodayCompletedScreen';
import { UserProfileScreen } from '../screens/UserProfileScreen';
import { SavedPlansScreen } from '../screens/SavedPlansScreen';
import { getStalePlanById } from '../lib/hubCache';
import { setSavedPlansCache } from '../lib/savedPlansCache';
import { useAppNavigation } from './AppNavigationContext';
import type { AuthedScreen } from './types';
import { getMatchesBackScreen, getTodayRouteBackScreen } from './routeBackTargets';

type Props = {
  authUserId: string;
};

/**
 * 需要全屏占满 SafeArea 的已登录路由（hub / dayPlan 仍在 App 主壳里用卡片展示）。
 * 后期接 React Navigation 时，本组件可整体换成 Stack 里的一组 Screen。
 */
export function FullscreenRoutes({ authUserId }: Props) {
  const { state: nav, dispatch, navigateTo, openPlanDetail, enterTodayRoute, openMatches } =
    useAppNavigation();

  const {
    authedScreen,
    pendingChatMatchId,
    matchesMode,
    todayRouteOrigin,
    planDetailOrigin,
    footprintsProfileView,
    footprintsOpenCompose,
    savedPlans,
    activePlanId,
    activePlan,
  } = nav;

  const go = (screen: AuthedScreen) => navigateTo(screen);
  const backToHub = () => go('hub');

  const reportMatchesUnread = useCallback(
    (n: number) => {
      dispatch({ type: 'setTotalUnread', n });
    },
    [dispatch],
  );

  if (authedScreen === 'footprints') {
    return footprintsProfileView ? (
      <GestureBackView onBack={() => dispatch({ type: 'setFootprintsProfileView', view: null })}>
      <UserProfileScreen
        userId={footprintsProfileView.id}
        currentUserId={authUserId}
        initialHero={footprintsProfileView.hero}
        onBack={() => dispatch({ type: 'setFootprintsProfileView', view: null })}
      />
      </GestureBackView>
    ) : (
      <GestureBackView onBack={() => {
        dispatch({ type: 'setFootprintsProfileView', view: null });
        go('hub');
      }}>
      <FootprintsScreen
        userId={authUserId}
        onBack={() => {
          dispatch({ type: 'setFootprintsProfileView', view: null });
          go('hub');
        }}
        openCompose={footprintsOpenCompose}
        onComposeOpened={() => dispatch({ type: 'consumeFootprintsCompose' })}
        onOpenUserProfile={(id, hero) =>
          dispatch({ type: 'setFootprintsProfileView', view: { id, hero } })
        }
      />
      </GestureBackView>
    );
  }

  if (authedScreen === 'matches') {
    return (
      <GestureBackView onBack={() => {
        dispatch({ type: 'setPendingChatMatchId', id: null });
        const back = getMatchesBackScreen(matchesMode, todayRouteOrigin);
        dispatch({ type: 'setMatchesMode', mode: 'full' });
        go(back);
      }}>
      <MatchesScreen
        userId={authUserId}
        initialMatchId={pendingChatMatchId}
        mode={matchesMode}
        onBack={() => {
          dispatch({ type: 'setPendingChatMatchId', id: null });
          const back = getMatchesBackScreen(matchesMode, todayRouteOrigin);
          dispatch({ type: 'setMatchesMode', mode: 'full' });
          go(back);
        }}
        onUnreadChange={reportMatchesUnread}
      />
      </GestureBackView>
    );
  }

  if (authedScreen === 'editProfile') {
    return <EditProfileScreen userId={authUserId} onBack={() => go('hub')} />;
  }

  if (authedScreen === 'planDetail' && activePlanId) {
    return (
      <PlanDetailScreen
        planId={activePlanId}
        userId={authUserId}
        initialPlan={activePlan ?? getStalePlanById(authUserId, activePlanId) ?? undefined}
        onBack={() => go(planDetailOrigin)}
        onStartTracking={(plan) => enterTodayRoute(plan, 'planDetail')}
      />
    );
  }

  if (authedScreen === 'todayDone') {
    return (
      <TodayCompletedScreen
        userId={authUserId}
        onBack={() => go('hub')}
        onOpenMatchChat={(matchId) => openMatches('todayMatch', matchId)}
        onOpenPlanRoute={(plan) => enterTodayRoute(plan, 'todayDone')}
      />
    );
  }

  if (authedScreen === 'todayRoute' && activePlan) {
    return (
      <TodayRouteScreen
        plan={activePlan}
        userId={authUserId}
        onBack={() => {
          go(getTodayRouteBackScreen(todayRouteOrigin));
        }}
        onGoMatches={(matchId) => openMatches('todayMatch', matchId)}
        onGoTodayDone={() => go('todayDone')}
      />
    );
  }

  if (authedScreen === 'savedPlans') {
    return (
      <SavedPlansScreen
        savedPlans={savedPlans}
        onBack={() => go('hub')}
        onOpenPlanDetail={(planId) => openPlanDetail({ planId, origin: 'savedPlans' })}
        onPlansChange={(plans) => {
          dispatch({ type: 'setSavedPlans', plans });
          setSavedPlansCache(authUserId, plans);
        }}
      />
    );
  }

  return null;
}

export function isFullscreenAuthedRoute(screen: AuthedScreen): boolean {
  return screen !== 'hub' && screen !== 'my' && screen !== 'dayPlan' && screen !== 'footprints' && screen !== 'matches';
}
