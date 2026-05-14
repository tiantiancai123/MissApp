import React, { type ReactNode, useCallback } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { HubScreen } from '../screens/HubScreen';
import { DayPlanScreen } from '../screens/DayPlanScreen';
import { AuthForm } from '../components/AuthForm';
import { SettingsModal } from '../components/SettingsModal';
import { DebugLogModal } from '../components/DebugLogModal';
import { C, CARD_BLOOM_BORDER, CARD_BLOOM_BG } from '../lib/theme';
import { AppNavigationProvider, useAppNavigation } from '../navigation/AppNavigationContext';
import { FullscreenRoutes, isFullscreenAuthedRoute } from '../navigation/FullscreenRoutes';
import { useAuthSession } from './hooks/useAuthSession';
import { useHubHydration } from './hooks/useHubHydration';
import { useAuthForm } from './hooks/useAuthForm';
import { useAuthActions } from './hooks/useAuthActions';
import type { SavedPlan } from '../lib/plansApi';
import type { AuthedScreen } from '../navigation/types';

const privacyPolicyUrl =
  (process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL && process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL.trim()) || undefined;

function AppContentInner() {
  const {
    state: nav,
    dispatch,
    navigateTo,
    openPlanDetail,
    enterTodayRoute,
    openMatches,
    resetNavigationForLogout,
  } = useAppNavigation();

  const form = useAuthForm();
  const { authUserId, userEmail, isAuthed } = useAuthSession();
  const hubHydrated = useHubHydration(authUserId);

  const { handleRegister, handleLogin, handleLogout, handleDeleteAccount, openSavedPlans } = useAuthActions({
    email: form.email,
    password: form.password,
    displayName: form.displayName,
    authUserId,
    setMode: form.setMode,
    setFormError: form.setFormError,
    setLoading: form.setLoading,
    setPassword: form.setPassword,
    setDisplayName: form.setDisplayName,
    navigateTo,
    dispatch,
    resetNavigationForLogout,
  });

  const showMainShell =
    !isAuthed || (authUserId != null && !isFullscreenAuthedRoute(nav.authedScreen));

  const reportHubTotalUnread = useCallback(
    (n: number) => {
      dispatch({ type: 'setTotalUnread', n });
    },
    [dispatch],
  );

  const authedHome = authUserId ? (
    <AuthedHomeContent
      authUserId={authUserId}
      userEmail={userEmail}
      hubHydrated={hubHydrated}
      authedScreen={nav.authedScreen}
      totalUnread={nav.totalUnread}
      onTotalUnreadChange={reportHubTotalUnread}
      onOpenSettings={() => dispatch({ type: 'setSettingsOpen', open: true })}
      onOpenDayPlan={() => navigateTo('dayPlan')}
      onOpenFootprints={() => navigateTo('footprints')}
      onOpenMatches={() => openMatches('full')}
      onOpenSavedPlans={openSavedPlans}
      onOpenTodayRoute={(plan) => enterTodayRoute(plan, 'hub')}
      onOpenTodayDone={() => navigateTo('todayDone')}
      onOpenPlanDetail={(planId, plan) => openPlanDetail({ planId, origin: 'hub', plan: plan ?? undefined })}
      onBackFromDayPlan={() => navigateTo('hub')}
      onPlanSaved={(planId) => openPlanDetail({ planId, origin: 'hub' })}
    />
  ) : null;

  return (
    <SafeAreaView style={styles.safe}>
      {isAuthed && authUserId && !showMainShell ? (
        <FullscreenRoutes authUserId={authUserId} />
      ) : (
        <>
          <MainShell cardBloom={isAuthed}>
            {!isAuthed ? (
              <AuthForm
                mode={form.mode}
                email={form.email}
                password={form.password}
                displayName={form.displayName}
                loading={form.loading}
                formError={form.formError}
                onModeChange={(m) => {
                  form.setMode(m);
                  form.setFormError(null);
                }}
                onEmailChange={(t) => {
                  form.setEmail(t);
                  if (form.formError) form.setFormError(null);
                }}
                onPasswordChange={(t) => {
                  form.setPassword(t);
                  if (form.formError) form.setFormError(null);
                }}
                onDisplayNameChange={(t) => {
                  form.setDisplayName(t);
                  if (form.formError) form.setFormError(null);
                }}
                onSubmit={form.mode === 'login' ? handleLogin : handleRegister}
              />
            ) : (
              authedHome
            )}
          </MainShell>

          <SettingsModal
            visible={isAuthed && nav.settingsOpen}
            userEmail={userEmail}
            loading={form.loading}
            privacyPolicyUrl={privacyPolicyUrl}
            onClose={() => dispatch({ type: 'setSettingsOpen', open: false })}
            onEditProfile={() => navigateTo('editProfile')}
            onOpenDebug={() => dispatch({ type: 'setDebugOpen', open: true })}
            onLogout={handleLogout}
            onDeleteAccount={handleDeleteAccount}
          />

          <DebugLogModal
            visible={nav.debugOpen}
            onClose={() => dispatch({ type: 'setDebugOpen', open: false })}
          />
        </>
      )}
    </SafeAreaView>
  );
}

type MainShellProps = {
  cardBloom: boolean;
  children: ReactNode;
};

function MainShell({ cardBloom, children }: MainShellProps) {
  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.card, cardBloom && styles.cardBloom]}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type AuthedHomeContentProps = {
  authUserId: string;
  userEmail: string | null;
  hubHydrated: boolean;
  authedScreen: AuthedScreen;
  totalUnread: number;
  onTotalUnreadChange: (n: number) => void;
  onOpenSettings: () => void;
  onOpenDayPlan: () => void;
  onOpenFootprints: () => void;
  onOpenMatches: () => void;
  onOpenSavedPlans: () => void;
  onOpenTodayRoute: (plan: SavedPlan) => void;
  onOpenTodayDone: () => void;
  onOpenPlanDetail: (planId: string, plan?: SavedPlan | null) => void;
  onBackFromDayPlan: () => void;
  onPlanSaved: (planId: string) => void;
};

function AuthedHomeContent({
  authUserId,
  userEmail,
  hubHydrated,
  authedScreen,
  totalUnread,
  onTotalUnreadChange,
  onOpenSettings,
  onOpenDayPlan,
  onOpenFootprints,
  onOpenMatches,
  onOpenSavedPlans,
  onOpenTodayRoute,
  onOpenTodayDone,
  onOpenPlanDetail,
  onBackFromDayPlan,
  onPlanSaved,
}: AuthedHomeContentProps) {
  if (authedScreen === 'hub') {
    return hubHydrated ? (
      <HubScreen
        userId={authUserId}
        userEmail={userEmail}
        totalUnread={totalUnread}
        onTotalUnreadChange={onTotalUnreadChange}
        onOpenSettings={onOpenSettings}
        onOpenDayPlan={onOpenDayPlan}
        onOpenFootprints={onOpenFootprints}
        onOpenMatches={onOpenMatches}
        onOpenSavedPlans={onOpenSavedPlans}
        onOpenTodayRoute={onOpenTodayRoute}
        onOpenTodayDone={onOpenTodayDone}
        onOpenPlanDetail={onOpenPlanDetail}
      />
    ) : null;
  }

  return <DayPlanScreen userId={authUserId} onBack={onBackFromDayPlan} onPlanSaved={onPlanSaved} />;
}

/** 根内容：包一层导航 Provider，便于单测时只 mock Provider / 或后续换路由实现。 */
export function AppContent() {
  return (
    <AppNavigationProvider>
      <AppContentInner />
    </AppNavigationProvider>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: C.bg,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 32,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: C.card,
    borderRadius: 20,
    padding: 24,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#BE185D',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.09,
        shadowRadius: 22,
      },
      android: { elevation: 6 },
      default: {},
    }),
  },
  cardBloom: {
    borderWidth: 1,
    borderColor: CARD_BLOOM_BORDER,
    backgroundColor: CARD_BLOOM_BG,
  },
});
