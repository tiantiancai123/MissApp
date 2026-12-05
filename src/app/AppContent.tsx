import { PasswordRecoveryModal } from '../components/PasswordRecoveryModal';
import { GuestWeekendScreen } from '../weekend/GuestWeekendScreen';
import { WeekendPlanner } from '../weekend/WeekendPlanner';
import { Trips } from '../weekend/Trips';
import Feather from '@expo/vector-icons/Feather';
import React, { type ReactNode, useCallback, useRef, useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native";
import { PaperCanvas, PaperSheet, Text } from "../components/Paper";
import { MyScreen } from '../screens/MyScreen';
import { DayPlanScreen } from '../screens/DayPlanScreen';
import { AuthForm } from '../components/AuthForm';
import { GestureBackView } from '../components/GestureBackView';
import { SettingsModal } from '../components/SettingsModal';
import { BlockedUsersModal } from '../components/BlockedUsersModal';
import { DebugLogModal } from '../components/DebugLogModal';
import { C } from '../lib/theme';
import { AppNavigationProvider, useAppNavigation } from '../navigation/AppNavigationContext';
import { FullscreenRoutes, isFullscreenAuthedRoute } from '../navigation/FullscreenRoutes';
import { useAuthSession } from './hooks/useAuthSession';
import { useHomePreparation } from './hooks/useHomePreparation';
import { StartupScreen } from './StartupScreen';
import { useAuthForm } from './hooks/useAuthForm';
import { useAuthActions } from './hooks/useAuthActions';
import { useEmailOtp } from './hooks/useEmailOtp';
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

  const scrollRef = useRef<ScrollView>(null);
  const scrollToTop = useCallback(() => { requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: 0, animated: false })); }, []);
  useEffect(scrollToTop, [nav.authedScreen, scrollToTop]);
  const form = useAuthForm();
  const [blockedUsersOpen, setBlockedUsersOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const { authUserId, userEmail, isAuthed: hasSession, sessionResolved } = useAuthSession();
  // 注册过程中等待验证码及资料同步完成，不因中间 session 事件跳离表单。
  const isAuthed = hasSession && form.mode !== 'register' && !recovering;
  useHomePreparation(authUserId);

  const { handleLogin, handleLogout, handleDeleteAccount, openSavedPlans } = useAuthActions({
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

  const otp = useEmailOtp({
    mode: form.mode,
    onVerified: () => form.setMode('login'),
    email: form.email,
    password: form.password,
    setPassword: form.setPassword,
    displayName: form.displayName,
    setFormError: form.setFormError,
    setLoading: form.setLoading,
    setDisplayName: form.setDisplayName,
    navigateTo,
  });

  const showMainShell =
    !isAuthed || (authUserId != null && !isFullscreenAuthedRoute(nav.authedScreen));
  /**
   * footprints / matches 自带 FlatList，绝不能再套进 MainShell 的垂直 ScrollView 里：
   * 同向嵌套会让虚拟化失效（全量渲染）、RefreshControl / scrollToEnd 不可靠，
   * 控制台持续报 "VirtualizedLists should never be nested"。
   * 这两个路由保留底部 TabBar，但内容区用普通 View 承载。
   */
  // MyScreen, like the planner, is plain content and needs the shell's ScrollView.
  // Keep self-scrolling lists outside it to preserve virtualization.
  const shellScrollable = isAuthed && (nav.authedScreen === 'hub' || nav.authedScreen === 'dayPlan' || nav.authedScreen === 'my');
  const Surface = View;

  const reportHubTotalUnread = useCallback(
    (n: number) => {
      dispatch({ type: 'setTotalUnread', n });
    },
    [dispatch],
  );

  const authedHome = authUserId ? (
    <AuthedHomeContent
      onPlannerViewChange={scrollToTop}
      authUserId={authUserId}
      userEmail={userEmail}
      authedScreen={nav.authedScreen}
      totalUnread={nav.totalUnread}
      onTotalUnreadChange={reportHubTotalUnread}
      onOpenSettings={() => dispatch({ type: 'setSettingsOpen', open: true })}
      onOpenMy={() => navigateTo('my')}
      onOpenHome={() => navigateTo('hub')}
      onOpenEditProfile={() => navigateTo('editProfile')}
      onOpenDayPlan={() => navigateTo('dayPlan')}
      onOpenFootprints={() => navigateTo('myFootprints')}
      onOpenMatches={() => openMatches('full')}
      onOpenSavedPlans={openSavedPlans}
      onOpenTodayRoute={(plan) => enterTodayRoute(plan, 'hub')}
      onOpenTodayDone={() => navigateTo('todayDone')}
      onOpenPlanDetail={(planId, plan) => openPlanDetail({ planId, origin: nav.authedScreen === 'savedPlans' ? 'savedPlans' : 'hub', plan: plan ?? undefined })}
      onBackFromDayPlan={() => navigateTo('hub')}
      onPlanSaved={(planId) => openPlanDetail({ planId, origin: 'savedPlans' })}
    />
  ) : null;

  if (!sessionResolved) return <StartupScreen />;

  return (
    <Surface style={{ flex: 1, backgroundColor: C.bg }}>
    <SafeAreaView style={styles.safe}>
      {isAuthed && authUserId && !showMainShell ? (
        <PaperCanvas><FullscreenRoutes authUserId={authUserId} /></PaperCanvas>
      ) : (
        <>
          <MainShell
            scrollRef={scrollRef}
            scrollable={shellScrollable}
            tabBar={isAuthed ? (
              <MainTabBar
                activeScreen={nav.authedScreen}
                totalUnread={nav.totalUnread}
                onOpenTravel={() => navigateTo('hub')}
                onOpenFootprints={openSavedPlans}
                onPublish={() => navigateTo("footprints")}
                onOpenMatches={() => openMatches('full')}
                onOpenMy={() => navigateTo('my')}
              />
            ) : null}
          >
            {!isAuthed && !authOpen ? <GuestWeekendScreen onLogin={() => setAuthOpen(true)} /> : !isAuthed ? (
              <AuthForm
                onRecover={() => setRecovering(true)}
                onBack={() => setAuthOpen(false)}
                mode={form.mode}
                signupFlow={otp.flow}
                onRetrySignup={otp.refreshFlow}
                email={form.email}
                password={form.password}
                displayName={form.displayName}
                loading={form.loading}
                formError={form.formError}
                otpCode={otp.code}
                otpSending={otp.sending}
                otpCountdown={otp.countdown}
                otpSent={otp.sent}
                onModeChange={(m) => {
                  otp.reset();
                  form.setPassword('');
                  form.setMode(m);
                  form.setFormError(null);
                }}
                onOtpCodeChange={(t) => {
                  otp.setCode(t.replace(/\D/g, ''));
                  if (form.formError) form.setFormError(null);
                }}
                onSendOtp={otp.sendCode}
                onSubmitOtp={otp.verifyCode}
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
                onSubmit={handleLogin}
              />
            ) : (
              authedHome
            )}
          </MainShell>

          {isAuthed && nav.settingsOpen && <SettingsModal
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
          />}

          {authUserId && blockedUsersOpen ? (
            <BlockedUsersModal
              visible={blockedUsersOpen}
              userId={authUserId}
              onClose={() => setBlockedUsersOpen(false)}
            />
          ) : null}

          {nav.debugOpen && <DebugLogModal
            visible={nav.debugOpen}
            onClose={() => dispatch({ type: 'setDebugOpen', open: false })}
          />}
        </>
      )}
    {recovering && <PasswordRecoveryModal initialEmail={form.email} onClose={() => setRecovering(false)} />}
    </SafeAreaView>
    </Surface>
  );
}

type MainShellProps = {
  scrollRef?: React.RefObject<ScrollView>;
  children: ReactNode;
  tabBar?: ReactNode;
  /**
   * false 时内容区不包 ScrollView / KeyboardAvoidingView，
   * 交给子页面自己管理滚动与键盘（FlatList 页面必须用这个模式）。
   */
  scrollable?: boolean;
};

function MainShell({ children, tabBar, scrollable = true, scrollRef }: MainShellProps) {
  if (!scrollable) {
    return (
      <View style={styles.shellContent}>
        <PaperCanvas>{children}</PaperCanvas>
        {tabBar}
      </View>
    );
  }
  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
    >
      <View style={styles.shellContent}>
        <ScrollView ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <PaperSheet style={styles.cardScrollContent}>{children}</PaperSheet>
        </ScrollView>
        {tabBar}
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
      <TabItem icon="sun" label="周末" active={activeScreen === 'hub' || activeScreen === 'dayPlan'} onPress={onOpenTravel} />
      <TabItem icon="map" label="行程" active={activeScreen === 'savedPlans'} onPress={onOpenFootprints} />
      <TabItem icon="book-open" label="足迹" active={activeScreen === "footprints"} onPress={onPublish} />
      <TabItem icon="message-circle" label="消息" active={activeScreen === 'matches'} badge={totalUnread} onPress={onOpenMatches} />
      <TabItem icon="user" label="我的" active={activeScreen === 'my'} onPress={onOpenMy} />
    </View>
  );
}

function TabItem({ icon, label, active, badge, onPress }: { icon: React.ComponentProps<typeof Feather>['name']; label: string; active: boolean; badge?: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={badge ? `${label}，${badge} 条未读消息` : label} onPress={onPress} style={({ pressed }) => [styles.tabItem, pressed && styles.pressed]}>
      <View style={styles.tabInner}>
        <View style={[styles.tabIcon, active && styles.tabIconActive]}><Feather name={icon} size={23} color={active ? C.navActive : C.navText} /></View>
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
  onPlannerViewChange: () => void;
  authUserId: string;
  userEmail: string | null;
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
  onPlannerViewChange,
  authUserId,
  userEmail,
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
  if (authedScreen === 'hub' || authedScreen === 'dayPlan') {
    return <WeekendPlanner userId={authUserId} onSaved={onPlanSaved} onViewChange={onPlannerViewChange} onOpenMessages={onOpenMatches} totalUnread={totalUnread} />;
  }
  if (authedScreen === 'savedPlans') {
    return <Trips userId={authUserId} onOpen={plan => onOpenPlanDetail(plan.id, plan)} onCreate={onOpenDayPlan} />;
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

  return (
    <GestureBackView onBack={onBackFromDayPlan}>
      <DayPlanScreen userId={authUserId} onBack={onBackFromDayPlan} onPlanSaved={onPlanSaved} />
    </GestureBackView>
  );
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
    backgroundColor: "transparent",
  },
  flex: {
    flex: 1,
  },
  shellContent: {
    flex: 1,
  },
  cardScrollContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 18,
  },
  mainTabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    backgroundColor: C.navBg,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 18 : 12,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  tabInner: { alignItems: 'center', gap: 5 },
  tabIcon: { width: 44, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  tabIconActive: { backgroundColor: C.navActiveBg },
  tabItem: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  tabItemText: { fontSize: 13, fontWeight: '600', color: '#000000' },
  tabItemTextActive: { fontWeight: '700' },
  tabBadge: { position: 'absolute', right: -18, top: -10, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  tabBadgeText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  publishTab: { width: 54, height: 54, borderRadius: 3, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', marginHorizontal: 4, marginTop: -10 },
  publishTabText: { color: '#fff', fontSize: 10, fontWeight: '600' },
  pressed: { opacity: 0.82 },
});
