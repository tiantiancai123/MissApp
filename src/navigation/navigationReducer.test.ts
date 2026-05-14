import { describe, expect, it } from 'vitest';
import type { SavedPlan } from '../lib/plansApi';
import { initialNavigationState, navigationReducer } from './navigationReducer';

const mockPlan: SavedPlan = {
  id: 'p1',
  user_id: 'u1',
  title: '测试',
  plan_date: '2026-05-09',
  steps: [],
  locations: [],
  created_at: '',
};

describe('navigationReducer', () => {
  it('navigate switches screen', () => {
    const next = navigationReducer(initialNavigationState, { type: 'navigate', screen: 'matches' });
    expect(next.authedScreen).toBe('matches');
  });

  it('keeps the same state when total unread is unchanged', () => {
    const next = navigationReducer(initialNavigationState, { type: 'setTotalUnread', n: 0 });
    expect(next).toBe(initialNavigationState);
  });

  it('updates total unread when the value changes', () => {
    const next = navigationReducer(initialNavigationState, { type: 'setTotalUnread', n: 3 });
    expect(next).not.toBe(initialNavigationState);
    expect(next.totalUnread).toBe(3);
  });

  it('enterTodayRoute activates the plan route with origin', () => {
    const next = navigationReducer(initialNavigationState, {
      type: 'enterTodayRoute',
      plan: mockPlan,
      origin: 'planDetail',
    });
    expect(next.activePlan).toBe(mockPlan);
    expect(next.todayRouteOrigin).toBe('planDetail');
    expect(next.authedScreen).toBe('todayRoute');
  });

  it('openMatches sets mode, pending match, and screen', () => {
    const next = navigationReducer(initialNavigationState, {
      type: 'openMatches',
      mode: 'todayMatch',
      matchId: 'm1',
    });
    expect(next.matchesMode).toBe('todayMatch');
    expect(next.pendingChatMatchId).toBe('m1');
    expect(next.authedScreen).toBe('matches');
  });

  it('openMatches clears pending match when no match id is provided', () => {
    const state = navigationReducer(initialNavigationState, {
      type: 'setPendingChatMatchId',
      id: 'm1',
    });
    const next = navigationReducer(state, { type: 'openMatches', mode: 'full' });
    expect(next.matchesMode).toBe('full');
    expect(next.pendingChatMatchId).toBeNull();
  });

  it('updates footprints profile view', () => {
    const view = { id: 'u2', hero: { user_name: '游客' } };
    const next = navigationReducer(initialNavigationState, {
      type: 'setFootprintsProfileView',
      view,
    });
    expect(next.footprintsProfileView).toBe(view);
  });

  it('updates saved plans', () => {
    const plans = [mockPlan];
    const next = navigationReducer(initialNavigationState, { type: 'setSavedPlans', plans });
    expect(next.savedPlans).toBe(plans);
  });

  it('toggles settings and debug modals', () => {
    const withSettings = navigationReducer(initialNavigationState, {
      type: 'setSettingsOpen',
      open: true,
    });
    const withDebug = navigationReducer(withSettings, { type: 'setDebugOpen', open: true });
    expect(withDebug.settingsOpen).toBe(true);
    expect(withDebug.debugOpen).toBe(true);
  });

  it('openPlanDetail keeps activePlan when plan omitted', () => {
    const withPlan = navigationReducer(initialNavigationState, {
      type: 'setActivePlan',
      plan: mockPlan,
    });
    const next = navigationReducer(withPlan, {
      type: 'openPlanDetail',
      planId: 'p2',
      origin: 'hub',
    });
    expect(next.activePlanId).toBe('p2');
    expect(next.authedScreen).toBe('planDetail');
    expect(next.activePlan?.id).toBe('p1');
  });

  it('resetNavigationForLogout restores initial shape', () => {
    let s = navigationReducer(initialNavigationState, {
      type: 'openMatches',
      mode: 'todayMatch',
      matchId: 'm1',
    });
    s = navigationReducer(s, { type: 'resetNavigationForLogout' });
    expect(s).toEqual(initialNavigationState);
  });
});
