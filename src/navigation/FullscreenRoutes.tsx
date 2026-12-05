import { PlanRoute } from '../weekend/PlanRoute';
import { Messages } from '../weekend/Messages';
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
    prevScreen,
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

  if (authedScreen === 'footprints' || authedScreen === 'myFootprints') {
    const backFromFootprints = () => {
      dispatch({ type: 'setFootprintsProfileView', view: null });
      go(prevScreen);
    };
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
      <FootprintsScreen
        initialScope="mine"
        userId={authUserId}
        onBack={backFromFootprints}
        openCompose={footprintsOpenCompose}
        initialBody={nav.footprintsDraft || undefined}
        onPlan={() => go('hub')}
        onComposeOpened={() => dispatch({ type: 'consumeFootprintsCompose' })}
        onOpenUserProfile={(id, hero) =>
          dispatch({ type: 'setFootprintsProfileView', view: { id, hero } })
        }
      />
    );
  }

  if (authedScreen === 'matches') {
    const backFromMatches = () => {
      dispatch({ type: 'setPendingChatMatchId', id: null });
      const back = getMatchesBackScreen(matchesMode, todayRouteOrigin, prevScreen);
      dispatch({ type: 'setMatchesMode', mode: 'full' });
      go(back);
    };
    if (matchesMode === 'full') return <Messages userId={authUserId} onBack={backFromMatches} onUnreadChange={reportMatchesUnread} />;
    return (
      <MatchesScreen
        userId={authUserId}
        initialMatchId={pendingChatMatchId}
        mode={matchesMode}
        onBack={backFromMatches}
        onUnreadChange={reportMatchesUnread}
      />
    );
  }

  if (authedScreen === 'editProfile') {
    const backFromEdit = () => go(prevScreen);
    return (
      <GestureBackView onBack={backFromEdit}>
        <EditProfileScreen userId={authUserId} onBack={backFromEdit} />
      </GestureBackView>
    );
  }

  if (authedScreen === 'planDetail' && activePlanId) {
    const backFromPlan = () => go(planDetailOrigin);
    return (
      <GestureBackView onBack={backFromPlan}>
        <PlanRoute id={activePlanId} userId={authUserId} initial={activePlan} onBack={backFromPlan} onStart={(plan) => enterTodayRoute(plan, 'planDetail')} onRecord={draft => dispatch({ type: 'openFootprintsCompose', draft })} />
      </GestureBackView>
    );
  }

  if (authedScreen === 'todayDone') {
    const backFromDone = () => go('hub');
    return (
      <GestureBackView onBack={backFromDone}>
        <TodayCompletedScreen
          userId={authUserId}
          onBack={backFromDone}
          onOpenMatchChat={(matchId) => openMatches('todayMatch', matchId)}
          onOpenPlanRoute={(plan) => enterTodayRoute(plan, 'todayDone')}
        />
      </GestureBackView>
    );
  }

  if (authedScreen === 'todayRoute' && activePlan) {
    const backFromRoute = () => go(getTodayRouteBackScreen(todayRouteOrigin));
    return (
      <GestureBackView onBack={backFromRoute}>
        <TodayRouteScreen
          plan={activePlan}
          userId={authUserId}
          onBack={backFromRoute}
          onGoMatches={(matchId) => openMatches('todayMatch', matchId)}
          onGoTodayDone={() => go('todayDone')}
        />
      </GestureBackView>
    );
  }

  if (authedScreen === 'savedPlans') {
    const backFromSaved = () => go(prevScreen);
    return (
      <GestureBackView onBack={backFromSaved}>
        <SavedPlansScreen
          savedPlans={savedPlans}
          onBack={backFromSaved}
          onOpenPlanDetail={(planId) => openPlanDetail({ planId, origin: 'savedPlans' })}
          onPlansChange={(plans) => {
            dispatch({ type: 'setSavedPlans', plans });
            setSavedPlansCache(authUserId, plans);
          }}
        />
      </GestureBackView>
    );
  }

  return null;
}

export function isFullscreenAuthedRoute(screen: AuthedScreen): boolean {
  return screen !== 'hub' && screen !== 'my' && screen !== 'dayPlan' && screen !== 'footprints' && screen !== 'matches' && screen !== 'savedPlans';
}
