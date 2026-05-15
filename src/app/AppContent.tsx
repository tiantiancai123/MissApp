import React, { type ReactNode, useCallback, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { HubScreen } from '../screens/HubScreen';
import { MyScreen } from '../screens/MyScreen';
import { DayPlanScreen } from '../screens/DayPlanScreen';
import { AuthForm } from '../components/AuthForm';
import { SettingsModal } from '../components/SettingsModal';
import { BlockedUsersModal } from '../components/BlockedUsersModal';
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
  const [blockedUsersOpen, setBlockedUsersOpen] = useState(false);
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
      onOpenMy={() => navigateTo('my')}
      onOpenHome={() => navigateTo('hub')}
      onOpenEditProfile={() => navigateTo('editProfile')}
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
          <MainShell
            cardBloom={isAuthed}
            tabBar={isAuthed ? (
              <MainTabBar
                activeScreen={nav.authedScreen}
                totalUnread={nav.totalUnread}
                onOpenTravel={() => navigateTo('hub')}
                onOpenFootprints={() => navigateTo('footprints')}
                onPublish={() => dispatch({ type: 'openFootprintsCompose' })}
                onOpenMatches={() => openMatches('full')}
                onOpenMy={() => navigateTo('my')}
              />
            ) : null}
          >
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
            onOpenBlockedUsers={() => setBlockedUsersOpen(true)}
            onLogout={handleLogout}
            onDeleteAccount={handleDeleteAccount}
          />

          {authUserId ? (
            <BlockedUsersModal
              visible={blockedUsersOpen}
              userId={authUserId}
              onClose={() => setBlockedUsersOpen(false)}
            />
          ) : null}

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
  tabBar?: ReactNode;
};

function MainShell({ cardBloom, children, tabBar }: MainShellProps) {
  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
    >
      <View style={styles.shellContent}>
        <View style={[styles.card, cardBloom && styles.cardBloom]}>
          <ScrollView
            contentContainerStyle={styles.cardScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          {tabBar}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

type MainTabBarProps = {
  activeScreen: AuthedScreen;
  totalUnread: number;
  onOpenTravel: () => void;
  onOpenFootprints: () => void;
  onPublish: () => void;
  onOpenMatches: () => void;
  onOpenMy: () => void;
};

function MainTabBar({ activeScreen, totalUnread, onOpenTravel, onOpenFootprints, onPublish, onOpenMatches, onOpenMy }: MainTabBarProps) {
  return (
    <View style={styles.mainTabBar}>
      <TabItem label="出游" active={activeScreen === 'hub' || activeScreen === 'dayPlan'} onPress={onOpenTravel} />
      <TabItem label="足迹圈" active={activeScreen === 'footprints'} onPress={onOpenFootprints} />
      <Pressable onPress={onPublish} style={({ pressed }) => [styles.publishTab, pressed && styles.pressed]}>
        <Text style={styles.publishTabText}>发布</Text>
      </Pressable>
      <TabItem label="伯乐" active={activeScreen === 'matches'} badge={totalUnread} onPress={onOpenMatches} />
      <TabItem label="我的" active={activeScreen === 'my'} onPress={onOpenMy} />
    </View>
  );
}

function TabItem({ label, active, badge, onPress }: { label: string; active: boolean; badge?: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tabItem, pressed && styles.pressed]}>
      <View>
        <Text style={[styles.tabItemText, active && styles.tabItemTextActive]}>{label}</Text>
        {!!badge && badge > 0 ? (
          <View style={styles.tabBadge}>
            <Text style={styles.tabBadgeText}>{badge > 99 ? '99+' : badge}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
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
  onOpenMy: () => void;
  onOpenHome: () => void;
  onOpenEditProfile: () => void;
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
  onOpenMy,
  onOpenHome,
  onOpenEditProfile,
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
        onOpenMy={onOpenMy}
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

  if (authedScreen === 'footprints' || authedScreen === 'matches') {
    return <FullscreenRoutes authUserId={authUserId} />;
  }

  if (authedScreen === 'my') {
    return (
      <MyScreen
        userId={authUserId}
        userEmail={userEmail}
        totalUnread={totalUnread}
        onOpenFootprints={onOpenFootprints}
        onOpenMatches={onOpenMatches}
        onOpenSavedPlans={onOpenSavedPlans}
        onOpenSettings={onOpenSettings}
        onOpenEditProfile={onOpenEditProfile}
        onOpenOwnProfile={onOpenEditProfile}
      />
    );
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
  shellContent: {
    flex: 1,
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 24,
    justifyContent: 'center',
  },
  cardScrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 18,
  },
  card: {
    flex: 1,
    backgroundColor: C.card,
    borderRadius: 20,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
    overflow: 'hidden',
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
  mainTabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 18 : 12,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  tabItem: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  tabItemText: { fontSize: 12, fontWeight: '800', color: C.muted },
  tabItemTextActive: { color: C.primary },
  tabBadge: { position: 'absolute', right: -18, top: -10, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  tabBadgeText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  publishTab: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#40D8D2', alignItems: 'center', justifyContent: 'center', marginHorizontal: 4, marginTop: -22 },
  publishTabText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  pressed: { opacity: 0.82 },
});
