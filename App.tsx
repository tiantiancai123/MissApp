import React, { Component, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FootprintsScreen } from './src/components/FootprintsScreen';
import { PlanDetailScreen } from './src/screens/PlanDetailScreen';
import { TodayRouteScreen } from './src/screens/TodayRouteScreen';
import { MatchesScreen } from './src/screens/MatchesScreen';
import { EditProfileScreen } from './src/screens/EditProfileScreen';
import { HubScreen } from './src/screens/HubScreen';
import { DayPlanScreen } from './src/screens/DayPlanScreen';
import { TodayCompletedScreen } from './src/screens/TodayCompletedScreen';
import { UserProfileScreen } from './src/screens/UserProfileScreen';
import { SavedPlansScreen } from './src/screens/SavedPlansScreen';
import { AuthForm } from './src/components/AuthForm';
import { SettingsModal } from './src/components/SettingsModal';
import type { ProfileHeroPrefetch } from './src/lib/profileApi';
import { prewarmHub, clearHubCache, getStalePlanById, hydrateHubCacheFromStorage } from './src/lib/hubCache';
import { prewarmMatches, clearMatchesCache } from './src/lib/matchesCache';
import { clearMessagesCache } from './src/lib/messagesCache';
import { prewarmSavedPlans, getStaleSavedPlans, setSavedPlansCache, clearSavedPlansCache } from './src/lib/savedPlansCache';
import { setupKeepAlive, teardownKeepAlive } from './src/lib/keepAlive';
import { DebugLogModal } from './src/components/DebugLogModal';
import { AmapGeolocationWebView } from './src/components/AmapGeolocationWebView';
import { supabase } from './src/lib/supabase';
import { type SavedPlan } from './src/lib/plansApi';
import { warmupLocation } from './src/lib/locationTask';
import { mapLoginError, mapRegisterError, ensureProfile } from './src/lib/authErrors';
import { C, CARD_BLOOM_BORDER, CARD_BLOOM_BG } from './src/lib/theme';

/* ---------- ErrorBoundary ---------- */

class ErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  state = { hasError: false, error: '' };
  static getDerivedStateFromError(err: Error) {
    return { hasError: true, error: String(err) };
  }
  render() {
    if (this.state.hasError) {
      return (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32, backgroundColor: C.bg }}>
          <Text style={{ fontSize: 18, fontWeight: '700', marginBottom: 12, color: C.danger }}>应用出错了</Text>
          <Text style={{ fontSize: 14, color: '#444', textAlign: 'center' }} selectable>{this.state.error}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

/* ---------- AppInner ---------- */

type AuthedScreen =
  | 'hub'
  | 'dayPlan'
  | 'footprints'
  | 'savedPlans'
  | 'planDetail'
  | 'todayRoute'
  | 'todayDone'
  | 'matches'
  | 'editProfile';

function AppInner() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const isAuthed = useMemo(() => Boolean(authUserId), [authUserId]);

  /**
   * 登录/恢复 session 后：
   *   1. 先 await 一次 hydrateHubCacheFromStorage —— 把上次落盘的 Hub 数据
   *      同步进内存。这样 HubScreen mount 时就能立刻拿到真实卡片，
   *      避免冷启动只能看到"正在加载今日总览…"。
   *   2. 然后再后台 prewarm 拿最新数据 + 预热 Matches + Edge Functions 保活。
   *
   * setHubReady：用来挡住 HubScreen 在 hydrate 完成之前的渲染，
   *   避免出现"先空值闪一下再换缓存值"的二次跳变。
   */
  const [hubHydrated, setHubHydrated] = useState(false);
  useEffect(() => {
    if (!authUserId) {
      setHubHydrated(false);
      return;
    }
    let cancelled = false;
    (async () => {
      await hydrateHubCacheFromStorage(authUserId).catch(() => {});
      if (!cancelled) setHubHydrated(true);
      prewarmHub(authUserId).catch(() => {});
      prewarmMatches(authUserId).catch(() => {});
      setupKeepAlive();
    })();
    return () => { cancelled = true; teardownKeepAlive(); };
  }, [authUserId]);

  /* ---- 导航状态 ---- */
  const [authedScreen, setAuthedScreen] = useState<AuthedScreen>('hub');
  const [totalUnread, setTotalUnread] = useState(0);
  const [pendingChatMatchId, setPendingChatMatchId] = useState<string | null>(null);
  const [matchesMode, setMatchesMode] = useState<'full' | 'todayMatch'>('full');
  const [todayRouteOrigin, setTodayRouteOrigin] = useState<'hub' | 'planDetail' | 'todayDone'>('hub');
  /**
   * 进入 planDetail 的来源：决定它返回时回到哪一屏。
   *   - 'hub'         从首页"今日总览"卡片或"重新生成→收藏"流程进入 → 返回回 hub
   *   - 'savedPlans'  从"我的路线计划"列表进入 → 返回回 savedPlans
   *   - 'todayDone'   从今日总结点某个收藏计划进入（次要路径）→ 返回回 todayDone
   */
  const [planDetailOrigin, setPlanDetailOrigin] = useState<'hub' | 'savedPlans' | 'todayDone'>('savedPlans');
  const [footprintsProfileView, setFootprintsProfileView] = useState<{ id: string; hero: ProfileHeroPrefetch } | null>(null);
  const [savedPlans, setSavedPlans] = useState<SavedPlan[]>([]);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [activePlan, setActivePlan] = useState<SavedPlan | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);

  /* ---- Session ---- */
  useEffect(() => {
    let mounted = true;
    const applySession = (session: { user: { id: string; email?: string | null } } | null) => {
      setAuthUserId(session?.user?.id ?? null);
      setUserEmail(session?.user?.email ?? null);
    };
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) { applySession(null); return; }
      applySession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session);
    });
    void warmupLocation();
    return () => { mounted = false; sub.subscription.unsubscribe(); };
  }, []);

  /* ---- Auth handlers ---- */
  async function handleRegister() {
    setFormError(null);
    if (!email || !password) { setFormError('请填写邮箱和密码'); return; }
    const name = (displayName.trim() || email.split('@')[0]) as string;
    setLoading(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: email.trim(), password, options: { data: { user_name: name } },
      });
      if (authError) {
        const mapped = mapRegisterError(authError);
        setFormError(`${mapped.title}：${mapped.message}`);
        return;
      }
      const uid = authData.user?.id;
      const session = authData.session;
      if (uid && session) {
        const { error: pErr } = await supabase
          .from('profiles')
          .upsert([{ id: uid, user_name: name }], { onConflict: 'id' });
        if (pErr) { setFormError(`资料保存失败：${pErr.message}`); return; }
      }
      setFormError(null);
      if (uid && !session) {
        Alert.alert('请查收邮件', '账号已创建。验证邮箱后登录一次，即可自动补全资料。');
      } else {
        Alert.alert('注册成功', '你可以继续使用应用，或重新登录。');
      }
      setPassword(''); setDisplayName(''); setMode('login');
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }

  async function handleLogin() {
    setFormError(null);
    if (!email || !password) { setFormError('请填写邮箱和密码'); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        const mapped = mapLoginError(error);
        setFormError(`${mapped.title}：${mapped.message}`);
        return;
      }
      const uid = data.user?.id;
      if (!uid) { setFormError('登录失败：未返回用户信息，请重试。'); return; }
      const metaName = (data.user?.user_metadata as { user_name?: string } | undefined)?.user_name;
      const fallbackName = metaName || email.split('@')[0];
      const { error: pErr } = await ensureProfile(uid, fallbackName);
      if (pErr) { setFormError(`资料同步失败：${pErr.message}`); return; }
      setFormError(null); setPassword(''); setAuthedScreen('hub');
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }

  /**
   * 进入"我的路线计划"。
   *
   * 体验目标：用户点完按钮立刻看到列表，不再等一个全屏 await。
   *   1) 优先尝试缓存：getStaleSavedPlans 命中 → 直接 setSavedPlans + 跳屏 → 0 RTT 秒开
   *   2) 同步触发 prewarmSavedPlans 在后台拉最新数据，回来再 setState 一次（无感更新）
   *   3) 缓存未命中（首次进）才会有一小段 loading（已比 await 路径短，因为 prewarm 是单飞 + 缓存）
   */
  async function openSavedPlans() {
    if (!authUserId) return;
    const cached = getStaleSavedPlans(authUserId);
    if (cached) {
      setSavedPlans(cached);
      setAuthedScreen('savedPlans');
      // 后台静默刷新
      prewarmSavedPlans(authUserId, { force: true }).then((plans) => {
        setSavedPlans(plans);
      }).catch(() => {});
      return;
    }
    const plans = await prewarmSavedPlans(authUserId);
    setSavedPlans(plans);
    setAuthedScreen('savedPlans');
  }

  async function handleLogout() {
    setLoading(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) Alert.alert('退出失败', error.message);
      else {
        setFormError(null); setSettingsOpen(false); setAuthedScreen('hub');
        clearHubCache(); clearMatchesCache(); clearMessagesCache(); clearSavedPlansCache();
      }
    } finally { setLoading(false); }
  }

  /* ---- Render ---- */
  return (
    <SafeAreaView style={styles.safe}>
      {isAuthed && authedScreen === 'footprints' && authUserId ? (
        footprintsProfileView ? (
          <UserProfileScreen
            userId={footprintsProfileView.id}
            currentUserId={authUserId}
            initialHero={footprintsProfileView.hero}
            onBack={() => setFootprintsProfileView(null)}
          />
        ) : (
          <FootprintsScreen
            userId={authUserId}
            onBack={() => { setFootprintsProfileView(null); setAuthedScreen('hub'); }}
            onOpenUserProfile={(id, hero) => setFootprintsProfileView({ id, hero })}
          />
        )
      ) : isAuthed && authedScreen === 'matches' && authUserId ? (
        <MatchesScreen
          userId={authUserId}
          initialMatchId={pendingChatMatchId}
          mode={matchesMode}
          onBack={() => {
            setPendingChatMatchId(null);
            const back = matchesMode === 'todayMatch'
              ? (todayRouteOrigin === 'todayDone' ? 'todayDone' : 'todayRoute')
              : 'hub';
            setMatchesMode('full');
            setAuthedScreen(back as AuthedScreen);
          }}
          onUnreadChange={setTotalUnread}
        />
      ) : isAuthed && authedScreen === 'editProfile' && authUserId ? (
        <EditProfileScreen userId={authUserId} onBack={() => setAuthedScreen('hub')} />
      ) : isAuthed && authedScreen === 'planDetail' && activePlanId && authUserId ? (
        <PlanDetailScreen
          planId={activePlanId}
          userId={authUserId}
          initialPlan={activePlan ?? getStalePlanById(authUserId, activePlanId) ?? undefined}
          onBack={() => setAuthedScreen(planDetailOrigin)}
          onStartTracking={(plan) => {
            setActivePlan(plan);
            setTodayRouteOrigin('planDetail');
            setAuthedScreen('todayRoute');
          }}
        />
      ) : isAuthed && authedScreen === 'todayDone' && authUserId ? (
        <TodayCompletedScreen
          userId={authUserId}
          onBack={() => setAuthedScreen('hub')}
          onOpenMatchChat={(matchId) => {
            setPendingChatMatchId(matchId);
            setMatchesMode('todayMatch');
            setAuthedScreen('matches');
          }}
          onOpenPlanRoute={(plan) => {
            setActivePlan(plan);
            setTodayRouteOrigin('todayDone');
            setAuthedScreen('todayRoute');
          }}
        />
      ) : isAuthed && authedScreen === 'todayRoute' && activePlan && authUserId ? (
        <TodayRouteScreen
          plan={activePlan}
          userId={authUserId}
          onBack={() => {
            const back = todayRouteOrigin === 'planDetail'
              ? 'planDetail'
              : todayRouteOrigin === 'todayDone'
                ? 'todayDone'
                : 'hub';
            setAuthedScreen(back);
          }}
          onGoMatches={(matchId) => {
            setPendingChatMatchId(matchId || null);
            setMatchesMode('todayMatch');
            setAuthedScreen('matches');
          }}
          onGoTodayDone={() => setAuthedScreen('todayDone')}
        />
      ) : isAuthed && authedScreen === 'savedPlans' && authUserId ? (
        <SavedPlansScreen
          savedPlans={savedPlans}
          onBack={() => setAuthedScreen('hub')}
          onOpenPlanDetail={(planId) => {
            setActivePlanId(planId);
            setPlanDetailOrigin('savedPlans');
            setAuthedScreen('planDetail');
          }}
          onPlansChange={(plans) => {
            setSavedPlans(plans);
            // 同步写回缓存，避免删除后再次进入又显示老列表
            if (authUserId) setSavedPlansCache(authUserId, plans);
          }}
        />
      ) : (
        <>
          {/* 未登录 → AuthForm；已登录 hub/dayPlan → 卡片布局 */}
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
              {!isAuthed ? null : null /* hero only shown inside AuthForm now */}

              <View style={[styles.card, isAuthed && styles.cardBloom]}>
                {!isAuthed ? (
                  <AuthForm
                    mode={mode}
                    email={email}
                    password={password}
                    displayName={displayName}
                    loading={loading}
                    formError={formError}
                    onModeChange={(m) => { setMode(m); setFormError(null); }}
                    onEmailChange={(t) => { setEmail(t); if (formError) setFormError(null); }}
                    onPasswordChange={(t) => { setPassword(t); if (formError) setFormError(null); }}
                    onDisplayNameChange={(t) => { setDisplayName(t); if (formError) setFormError(null); }}
                    onSubmit={mode === 'login' ? handleLogin : handleRegister}
                  />
                ) : authedScreen === 'hub' && authUserId ? (
                  hubHydrated ? (
                    <HubScreen
                      userId={authUserId}
                      userEmail={userEmail}
                      totalUnread={totalUnread}
                      onTotalUnreadChange={setTotalUnread}
                      onOpenSettings={() => setSettingsOpen(true)}
                      onOpenDayPlan={() => setAuthedScreen('dayPlan')}
                      onOpenFootprints={() => setAuthedScreen('footprints')}
                      onOpenMatches={() => { setMatchesMode('full'); setAuthedScreen('matches'); }}
                      onOpenSavedPlans={openSavedPlans}
                      onOpenTodayRoute={(plan) => {
                        setActivePlan(plan);
                        setTodayRouteOrigin('hub');
                        setAuthedScreen('todayRoute');
                      }}
                      onOpenTodayDone={() => setAuthedScreen('todayDone')}
                      onOpenPlanDetail={(planId, plan) => {
                        setActivePlanId(planId);
                        if (plan) setActivePlan(plan);
                        setPlanDetailOrigin('hub'); // 从首页今日卡片进 → 返回回首页
                        setAuthedScreen('planDetail');
                      }}
                    />
                  ) : null /* 还没 hydrate（极短一帧），不渲染避免 Hub 闪一下默认骨架 */
                ) : authUserId ? (
                  <DayPlanScreen
                    userId={authUserId}
                    onBack={() => setAuthedScreen('hub')}
                    onPlanSaved={(planId) => {
                      setActivePlanId(planId);
                      // 重新生成→收藏 进入 PlanDetail：这条路径来自首页"重新生成计划"按钮，
                      // 用户心里"返回"应该回首页，而不是落到一个他没主动打开的 savedPlans。
                      setPlanDetailOrigin('hub');
                      setAuthedScreen('planDetail');
                    }}
                  />
                ) : null}
              </View>
            </ScrollView>
          </KeyboardAvoidingView>

          <SettingsModal
            visible={isAuthed && settingsOpen}
            userEmail={userEmail}
            loading={loading}
            onClose={() => setSettingsOpen(false)}
            onEditProfile={() => setAuthedScreen('editProfile')}
            onOpenDebug={() => setDebugOpen(true)}
            onLogout={handleLogout}
          />

          <DebugLogModal visible={debugOpen} onClose={() => setDebugOpen(false)} />
        </>
      )}
    </SafeAreaView>
  );
}

/* ---------- Root App ---------- */

export default function App() {
  return (
    <ErrorBoundary>
      <AppInner />
      {/* 隐藏的高德 JS 定位 WebView，常驻整个 App 生命周期 */}
      <AmapGeolocationWebView />
    </ErrorBoundary>
  );
}

/* ---------- Styles ---------- */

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
  /** 登录后主卡片：浅粉描边 + 极淡底色，呼应花朵主题 */
  cardBloom: {
    borderWidth: 1,
    borderColor: CARD_BLOOM_BORDER,
    backgroundColor: CARD_BLOOM_BG,
  },
});