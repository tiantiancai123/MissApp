import React, { Component, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import type { ProfileHeroPrefetch } from './src/lib/profileApi';
import { prewarmHub, clearHubCache } from './src/lib/hubCache';
import { prewarmMatches, clearMatchesCache } from './src/lib/matchesCache';
import { clearMessagesCache } from './src/lib/messagesCache';
import { setupKeepAlive, teardownKeepAlive } from './src/lib/keepAlive';
import { DebugLogModal } from './src/components/DebugLogModal';
import { AmapGeolocationWebView } from './src/components/AmapGeolocationWebView';
import { supabase } from './src/lib/supabase';
import { loadMyPlans, deleteSavedPlan, type SavedPlan } from './src/lib/plansApi';
import { warmupLocation } from './src/lib/locationTask';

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
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32, backgroundColor: '#FFF1F5' }}>
          <Text style={{ fontSize: 18, fontWeight: '700', marginBottom: 12, color: '#DC2626' }}>应用出错了</Text>
          <Text style={{ fontSize: 14, color: '#444', textAlign: 'center' }} selectable>{this.state.error}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const PROFILES_TABLE = 'profiles';

type AuthErrShape = { message: string; code?: string; status?: number };

/** 将 Supabase Auth 错误转成中文；登录接口通常不区分「邮箱错」与「密码错」，会共用 invalid_credentials */
function mapLoginError(err: AuthErrShape): { title: string; message: string } {
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();

  if (code === 'user_not_found' || msg.includes('user not found')) {
    return {
      title: '登录失败',
      message: '该邮箱尚未注册，请先到「注册」创建账号。',
    };
  }

  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return {
      title: '登录失败',
      message: '该邮箱尚未完成验证，请先查收邮件并点击验证链接后再登录。',
    };
  }

  if (
    code === 'email_address_invalid' ||
    code === 'validation_failed' ||
    msg.includes('invalid email') ||
    msg.includes('unable to validate email')
  ) {
    return {
      title: '登录失败',
      message: '邮箱格式不正确，请检查拼写。',
    };
  }

  if (
    code === 'invalid_credentials' ||
    msg.includes('invalid login credentials') ||
    msg.includes('invalid_credentials') ||
    msg.includes('invalid grant')
  ) {
    return {
      title: '登录失败',
      message:
        '密码不正确，或该邮箱未注册/填写有误。\n\n若从未注册，请先切换到「注册」；若已注册，请核对邮箱与密码。',
    };
  }

  if (msg.includes('network') || msg.includes('fetch') || msg.includes('failed to fetch')) {
    return { title: '登录失败', message: '网络异常，请检查网络后重试。' };
  }

  return { title: '登录失败', message: err.message || '登录失败，请稍后重试。' };
}

function mapRegisterError(err: AuthErrShape): { title: string; message: string } {
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();

  if (code === 'user_already_exists' || code === 'email_exists' || msg.includes('already registered')) {
    return {
      title: '注册失败',
      message: '该邮箱已注册，请切换到「登录」。',
    };
  }

  if (code === 'signup_disabled' || msg.includes('signups not allowed')) {
    return { title: '注册失败', message: '当前已关闭新用户注册，请联系管理员。' };
  }

  if (code === 'weak_password' || msg.includes('password')) {
    return {
      title: '注册失败',
      message: err.message || '密码不符合要求，请设置更复杂的密码。',
    };
  }

  if (code === 'email_address_invalid' || msg.includes('invalid email')) {
    return { title: '注册失败', message: '邮箱格式不正确，请检查后重试。' };
  }

  if (msg.includes('network') || msg.includes('fetch')) {
    return { title: '注册失败', message: '网络异常，请检查网络后重试。' };
  }

  return { title: '注册失败', message: err.message || '注册失败，请稍后重试。' };
}

async function ensureProfile(userId: string, userName: string) {
  const { error } = await supabase
    .from(PROFILES_TABLE)
    .upsert([{ id: userId, user_name: userName }], { onConflict: 'id' });
  return { error };
}

function AppInner() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  /** 表单内错误（Web 上 Alert 常不显示，用界面文案） */
  const [formError, setFormError] = useState<string | null>(null);

  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const isAuthed = useMemo(() => Boolean(authUserId), [authUserId]);

  // 一旦认证成功，立刻在后台并行预热两个高频屏幕的数据：
  //   - Hub 主页（4 个查询 → 进 hub 秒显）
  //   - 我的伯乐列表（matches + profiles + reads + messages → 进 MatchesScreen 秒显）
  // 用户从登录界面切到任意主屏的两三百毫秒里，请求已经先跑起来了。
  useEffect(() => {
    if (!authUserId) return;
    prewarmHub(authUserId).catch(() => {});
    prewarmMatches(authUserId).catch(() => {});
    // 同时让两个 Edge Function 保持温热，避免下次用户用 AI / 搜地点踩到冷启动
    setupKeepAlive();
    return () => { teardownKeepAlive(); };
  }, [authUserId]);

  /** 登录后屏幕导航 */
  const [authedScreen, setAuthedScreen] = useState<'hub' | 'dayPlan' | 'footprints' | 'savedPlans' | 'planDetail' | 'todayRoute' | 'todayDone' | 'matches' | 'editProfile'>('hub');
  const [totalUnread, setTotalUnread] = useState(0);
  /** 进入聊天列表时是否要直接打开某个 match 的聊天框（来自"今日总结"或"It's a Match"弹窗） */
  const [pendingChatMatchId, setPendingChatMatchId] = useState<string | null>(null);
  /**
   * 进入「我的伯乐 / 匹配列表」时的模式：
   *   - 'full'        从首页"我的伯乐"按钮进入：完整 UI（心动匹配 + 通讯录 主 Tab）
   *   - 'todayMatch'  从今日打卡完成弹窗"查看匹配"进入：只显示今天匹配到的人，无通讯录
   */
  const [matchesMode, setMatchesMode] = useState<'full' | 'todayMatch'>('full');
  /**
   * 进入 todayRoute 的来源：
   *   - 'hub'：从首页"今日卡片"进入 → 返回时回首页 Hub
   *   - 'planDetail'：从"我的路线计划 → 详情"进入 → 返回时回 PlanDetail（按原路退回）
   *   - 'todayDone'：从"今日总结"页里点击"今日出游计划"卡片进入 → 返回时回今日总结页
   */
  const [todayRouteOrigin, setTodayRouteOrigin] = useState<'hub' | 'planDetail' | 'todayDone'>('hub');
  /** 朋友圈叠在个人主页上；带 hero 快照点头像秒显 */
  const [footprintsProfileView, setFootprintsProfileView] = useState<{ id: string; hero: ProfileHeroPrefetch } | null>(null);
  const [savedPlans, setSavedPlans] = useState<SavedPlan[]>([]);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [activePlan, setActivePlan] = useState<SavedPlan | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);

  useEffect(() => {
    let mounted = true;

    const applySession = (session: { user: { id: string; email?: string | null } } | null) => {
      setAuthUserId(session?.user?.id ?? null);
      setUserEmail(session?.user?.email ?? null);
    };

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        applySession(null);
        return;
      }
      applySession(data.session);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session);
    });

    // 预热定位：App 启动时偷偷跑一次，之后进详情页秒命中
    void warmupLocation();

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  async function handleRegister() {
    setFormError(null);
    if (!email || !password) {
      setFormError('请填写邮箱和密码');
      return;
    }
    const name = (displayName.trim() || email.split('@')[0]) as string;
    setLoading(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { user_name: name },
        },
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
          .from(PROFILES_TABLE)
          .upsert([{ id: uid, user_name: name }], { onConflict: 'id' });
        if (pErr) {
          setFormError(`资料保存失败：${pErr.message}`);
          return;
        }
      }

      setFormError(null);
      if (uid && !session) {
        Alert.alert(
          '请查收邮件',
          '账号已创建。验证邮箱后登录一次，即可自动补全资料。',
        );
      } else {
        Alert.alert('注册成功', '你可以继续使用应用，或重新登录。');
      }
      setPassword('');
      setDisplayName('');
      setMode('login');
    } catch (e: any) {
      setFormError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin() {
    setFormError(null);
    if (!email || !password) {
      setFormError('请填写邮箱和密码');
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        const mapped = mapLoginError(error);
        setFormError(`${mapped.title}：${mapped.message}`);
        return;
      }

      const uid = data.user?.id;
      if (!uid) {
        setFormError('登录失败：未返回用户信息，请重试。');
        return;
      }

      const metaName = (data.user?.user_metadata as { user_name?: string } | undefined)?.user_name;
      const fallbackName = metaName || email.split('@')[0];
      const { error: pErr } = await ensureProfile(uid, fallbackName);
      if (pErr) {
        setFormError(`资料同步失败：${pErr.message}`);
        return;
      }

      setFormError(null);
      setPassword('');
      setAuthedScreen('hub');
    } catch (e: any) {
      setFormError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  async function openSavedPlans() {
    if (!authUserId) return;
    const { plans } = await loadMyPlans(supabase, authUserId);
    setSavedPlans(plans);
    setAuthedScreen('savedPlans');
  }

  async function handleDeletePlan(plan: SavedPlan) {
    Alert.alert(
      '删除这条计划？',
      `确定要删除「${plan.title}」（${plan.plan_date}）吗？已打卡的记录不会被影响，但计划内容和收藏的地点会被删除。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: async () => {
            const { error } = await deleteSavedPlan(supabase, plan.id);
            if (error) { Alert.alert('删除失败', error.message); return; }
            setSavedPlans((prev) => prev.filter((p) => p.id !== plan.id));
          },
        },
      ],
    );
  }

  async function handleLogout() {
    setLoading(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) Alert.alert('退出失败', error.message);
      else {
        setFormError(null);
        setSettingsOpen(false);
        setAuthedScreen('hub');
        clearHubCache();
        clearMatchesCache();
        clearMessagesCache();
      }
    } finally {
      setLoading(false);
    }
  }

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
            // 从"今日匹配"视图返回应回到打卡页或今日总结页（看用户是哪条路径来的）
            const back = matchesMode === 'todayMatch'
              ? (todayRouteOrigin === 'todayDone' ? 'todayDone' : 'todayRoute')
              : 'hub';
            setMatchesMode('full');
            setAuthedScreen(back as typeof authedScreen);
          }}
          onUnreadChange={setTotalUnread}
        />
      ) : isAuthed && authedScreen === 'editProfile' && authUserId ? (
        <EditProfileScreen userId={authUserId} onBack={() => setAuthedScreen('hub')} />
      ) : isAuthed && authedScreen === 'planDetail' && activePlanId && authUserId ? (
        <PlanDetailScreen
          planId={activePlanId}
          userId={authUserId}
          onBack={() => setAuthedScreen('savedPlans')}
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
            // 从今日总结点某条今日匹配 → 直接进聊天，仍属于"今日匹配"视图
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
            // 打卡完成弹窗 / "查看共同足迹的人" → 今日匹配视图（无通讯录）
            setMatchesMode('todayMatch');
            setAuthedScreen('matches');
          }}
          onGoTodayDone={() => setAuthedScreen('todayDone')}
        />
      ) : isAuthed && authedScreen === 'savedPlans' && authUserId ? (
        <SafeAreaView style={styles.safe}>
          <View style={{ flex: 1, backgroundColor: '#FFF1F5' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16 }}>
              <Pressable onPress={() => setAuthedScreen('hub')} style={({ pressed }) => [{ paddingRight: 12 }, pressed && { opacity: 0.7 }]}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: '#DB2777' }}>‹ 返回</Text>
              </Pressable>
              <Text style={{ fontSize: 18, fontWeight: '700', color: '#1C1917' }}>我的路线计划</Text>
            </View>
            {savedPlans.length === 0 ? (
              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 }}>
                <Text style={{ fontSize: 32, marginBottom: 12 }}>🌸</Text>
                <Text style={{ fontSize: 16, fontWeight: '700', color: '#1C1917', marginBottom: 8 }}>还没有收藏的计划</Text>
                <Text style={{ fontSize: 14, color: '#8B6B78', textAlign: 'center' }}>去「今日出游计划」生成一份，点击「收藏」后回来添加地点</Text>
              </View>
            ) : (
              <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
                {(() => {
                  const groups = savedPlans.reduce<Record<string, SavedPlan[]>>((acc, p) => {
                    (acc[p.plan_date] = acc[p.plan_date] || []).push(p);
                    return acc;
                  }, {});
                  const dates = Object.keys(groups).sort((a, b) => b.localeCompare(a));
                  return dates.map((date) => (
                    <View key={date} style={{ marginHorizontal: 16, marginBottom: 18 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: '#DB2777', marginBottom: 8 }}>
                        📅 {date}  · 共 {groups[date].length} 条
                      </Text>
                      {groups[date].map((plan, idx) => (
                        <View
                          key={plan.id}
                          style={{
                            backgroundColor: '#fff', borderRadius: 14, marginBottom: 8,
                            borderWidth: 1, borderColor: '#FBCFE8',
                            flexDirection: 'row', alignItems: 'center',
                          }}
                        >
                          <Pressable
                            onPress={() => { setActivePlanId(plan.id); setAuthedScreen('planDetail'); }}
                            style={({ pressed }) => [{
                              flex: 1, padding: 14, flexDirection: 'row', alignItems: 'center',
                              opacity: pressed ? 0.85 : 1,
                            }]}
                          >
                            <View style={{
                              width: 28, height: 28, borderRadius: 14, backgroundColor: '#FBCFE8',
                              alignItems: 'center', justifyContent: 'center', marginRight: 10,
                            }}>
                              <Text style={{ fontSize: 13, fontWeight: '700', color: '#DB2777' }}>{idx + 1}</Text>
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 14, fontWeight: '700', color: '#1C1917' }}>{plan.title}</Text>
                              <Text style={{ fontSize: 12, color: '#8B6B78', marginTop: 3 }}>
                                {plan.locations.length} 个地点
                              </Text>
                            </View>
                            <Text style={{ fontSize: 20, color: '#8B6B78' }}>›</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => handleDeletePlan(plan)}
                            hitSlop={8}
                            style={({ pressed }) => [{
                              paddingHorizontal: 14, paddingVertical: 14,
                              borderLeftWidth: 1, borderLeftColor: '#FBCFE8',
                              opacity: pressed ? 0.6 : 1,
                            }]}
                          >
                            <Text style={{ fontSize: 13, color: '#DC2626', fontWeight: '700' }}>删除</Text>
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  ));
                })()}
              </ScrollView>
            )}
          </View>
        </SafeAreaView>
      ) : (
        <>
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
          {!isAuthed ? (
            <View style={styles.hero}>
              <Text style={styles.flowerAccentLine} accessibilityLabel="装饰">
                ✿ 🌸 · 🌸 · 🌸 ✿
              </Text>
              <Text style={styles.brand}>Missed Encounters</Text>
              <Text style={styles.tagline}>安全登录，资料保存在云端</Text>
            </View>
          ) : null}

          <View style={[styles.card, isAuthed && styles.cardBloom]}>
            {!isAuthed ? (
              <>
                <Text style={styles.cardTitle}>{mode === 'login' ? '欢迎回来' : '创建账号'}</Text>
                <Text style={styles.cardSubtitle}>
                  {mode === 'login' ? '使用邮箱与密码登录' : '填写信息完成注册'}
                </Text>

                <View style={styles.segment}>
                  <Pressable
                    onPress={() => {
                      setMode('login');
                      setFormError(null);
                    }}
                    disabled={loading}
                    style={({ pressed }) => [
                      styles.segmentItem,
                      mode === 'login' && styles.segmentItemActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.segmentText, mode === 'login' && styles.segmentTextActive]}>登录</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setMode('register');
                      setFormError(null);
                    }}
                    disabled={loading}
                    style={({ pressed }) => [
                      styles.segmentItem,
                      mode === 'register' && styles.segmentItemActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.segmentText, mode === 'register' && styles.segmentTextActive]}>注册</Text>
                  </Pressable>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>邮箱</Text>
                  <TextInput
                    placeholder="name@example.com"
                    placeholderTextColor={colors.placeholder}
                    value={email}
                    onChangeText={(t) => {
                      setEmail(t);
                      if (formError) setFormError(null);
                    }}
                    style={styles.input}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoCorrect={false}
                  />
                </View>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>密码</Text>
                  <TextInput
                    placeholder="••••••••"
                    placeholderTextColor={colors.placeholder}
                    value={password}
                    onChangeText={(t) => {
                      setPassword(t);
                      if (formError) setFormError(null);
                    }}
                    style={styles.input}
                    secureTextEntry
                  />
                </View>
                {mode === 'register' ? (
                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>显示名（可选）</Text>
                    <TextInput
                      placeholder="例如：Daney"
                      placeholderTextColor={colors.placeholder}
                      value={displayName}
                      onChangeText={(t) => {
                        setDisplayName(t);
                        if (formError) setFormError(null);
                      }}
                      style={styles.input}
                      autoCapitalize="none"
                    />
                  </View>
                ) : null}

                <Pressable
                  onPress={mode === 'login' ? handleLogin : handleRegister}
                  disabled={loading}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    loading && styles.primaryBtnDisabled,
                    pressed && !loading && styles.primaryBtnPressed,
                  ]}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>{mode === 'login' ? '登录' : '注册'}</Text>
                  )}
                </Pressable>

                {formError ? (
                  <View style={styles.formErrorBox} accessibilityLiveRegion="polite">
                    <Text style={styles.formErrorText}>{formError}</Text>
                  </View>
                ) : null}
              </>
            ) : authedScreen === 'hub' && authUserId ? (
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
                onOpenPlanDetail={(planId) => { setActivePlanId(planId); setAuthedScreen('planDetail'); }}
              />
            ) : authUserId ? (
              <DayPlanScreen
                userId={authUserId}
                onBack={() => setAuthedScreen('hub')}
                onPlanSaved={(planId) => { setActivePlanId(planId); setAuthedScreen('planDetail'); }}
              />
            ) : null}
          </View>

          {!isAuthed ? <Text style={styles.footer}>由 Supabase 提供身份与数据服务</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={isAuthed && settingsOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <View style={styles.settingsModalRoot}>
          <Pressable
            style={styles.settingsModalBackdrop}
            onPress={() => setSettingsOpen(false)}
            accessibilityLabel="关闭设置"
            accessibilityRole="button"
          />
          <View style={styles.settingsModalCardOuter} pointerEvents="box-none">
            <View style={styles.settingsModalCard}>
              <View style={styles.settingsModalHeaderRow}>
                <Text style={styles.settingsModalTitle}>设置</Text>
                <Pressable
                  onPress={() => setSettingsOpen(false)}
                  hitSlop={12}
                  style={({ pressed }) => [styles.settingsModalCloseBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.settingsModalCloseText}>✕</Text>
                </Pressable>
              </View>
              <Text style={styles.settingsModalFlower}>✿ 🌸 ✿</Text>
              <Text style={styles.settingsModalHint}>账号与登录</Text>

              <View style={styles.infoBlock}>
                <Text style={styles.infoLabel}>用户名（邮箱）</Text>
                <Text style={styles.infoValue} selectable>
                  {userEmail ?? '—'}
                </Text>
              </View>

              <Pressable
                onPress={() => { setSettingsOpen(false); setAuthedScreen('editProfile'); }}
                style={({ pressed }) => [
                  styles.outlineBtn,
                  { marginTop: 4, borderColor: colors.primary },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.outlineBtnText, { color: colors.primary }]}>编辑个人资料</Text>
              </Pressable>

              <Pressable
                onPress={() => { setSettingsOpen(false); setDebugOpen(true); }}
                style={({ pressed }) => [
                  styles.outlineBtn,
                  { marginTop: 4 },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.outlineBtnText}>🐞 查看调试日志</Text>
              </Pressable>

              <Pressable
                onPress={handleLogout}
                disabled={loading}
                style={({ pressed }) => [
                  styles.outlineBtn,
                  { marginTop: 4 },
                  pressed && styles.pressed,
                  loading && styles.outlineBtnDisabled,
                ]}
              >
                {loading ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Text style={styles.outlineBtnText}>退出登录</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <DebugLogModal visible={debugOpen} onClose={() => setDebugOpen(false)} />
        </>
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppInner />
      {/* 隐藏的高德 JS 定位 WebView，常驻整个 App 生命周期，供 webGeolocate() 调用 */}
      <AmapGeolocationWebView />
    </ErrorBoundary>
  );
}

const colors = {
  bg: '#FFF1F5',
  card: '#FFFFFF',
  primary: '#DB2777',
  primaryDark: '#BE185D',
  text: '#1C1917',
  muted: '#8B6B78',
  border: '#FBCFE8',
  inputBg: '#FFF5F9',
  placeholder: '#A89098',
  success: '#059669',
  successBg: '#ECFDF5',
  danger: '#DC2626',
  dangerBg: '#FEF2F2',
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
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
  hero: {
    marginBottom: 22,
    alignItems: 'center',
  },
  brand: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.3,
  },
  tagline: {
    marginTop: 8,
    fontSize: 14,
    color: colors.muted,
  },
  card: {
    backgroundColor: colors.card,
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
      android: {
        elevation: 6,
      },
      default: {},
    }),
  },
  /** 登录后主卡片：浅粉描边 + 极淡底色，呼应花朵主题 */
  cardBloom: {
    borderWidth: 1,
    borderColor: '#F9A8D4',
    backgroundColor: '#FFFBFC',
  },
  /** 顶部轻量粉色花朵点缀（樱花系 emoji，各端偏粉） */
  flowerAccentLine: {
    fontSize: 15,
    letterSpacing: 4,
    marginBottom: 12,
    color: '#E879A9',
    opacity: 0.92,
  },
  flowerHeader: {
    alignItems: 'center',
    marginBottom: 12,
  },
  flowerHeaderText: {
    fontSize: 17,
    letterSpacing: 10,
    color: '#E879A9',
    opacity: 0.88,
  },
  hubHeaderWrap: {
    width: '100%',
    position: 'relative',
    alignItems: 'center',
    marginBottom: 4,
    minHeight: 40,
    justifyContent: 'center',
    paddingTop: 2,
  },
  hubSettingsBtn: {
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 2,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hubSettingsBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primary,
  },
  /** 设置：半透明遮罩 + 居中竖向小卡片，不整页盖住首页 */
  settingsModalRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  settingsModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.22)',
  },
  settingsModalCardOuter: {
    width: '100%',
    maxWidth: 300,
    paddingHorizontal: 28,
    zIndex: 1,
  },
  settingsModalCard: {
    width: '100%',
    maxWidth: 280,
    alignSelf: 'center',
    backgroundColor: colors.card,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#F9A8D4',
    ...Platform.select({
      ios: {
        shadowColor: '#BE185D',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.12,
        shadowRadius: 20,
      },
      android: { elevation: 8 },
      default: {},
    }),
  },
  settingsModalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  settingsModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  settingsModalCloseBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  settingsModalCloseText: {
    fontSize: 18,
    color: colors.muted,
    fontWeight: '600',
  },
  settingsModalFlower: {
    textAlign: 'center',
    fontSize: 13,
    letterSpacing: 3,
    color: '#E879A9',
    marginBottom: 6,
    opacity: 0.9,
  },
  settingsModalHint: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    marginBottom: 14,
  },
  encouragementBubble: {
    marginTop: 8,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#FFF5F9',
    borderWidth: 1,
    borderColor: '#F9D0E3',
    borderLeftWidth: 4,
    borderLeftColor: '#F472B6',
  },
  encouragementLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.muted,
    marginBottom: 8,
    letterSpacing: 0.3,
  },
  encouragementText: {
    fontSize: 15,
    lineHeight: 24,
    color: colors.text,
  },
  encouragementRefresh: {
    alignSelf: 'flex-end',
    marginTop: 12,
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  encouragementRefreshText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  planTitleDecor: {
    alignItems: 'center',
    marginBottom: 6,
  },
  flowerAccentSmall: {
    fontSize: 13,
    letterSpacing: 5,
    color: '#E879A9',
    opacity: 0.78,
  },
  cardTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  cardSubtitle: {
    marginTop: 8,
    fontSize: 15,
    color: colors.muted,
    textAlign: 'center',
    marginBottom: 22,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    padding: 4,
    marginBottom: 22,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 11,
    alignItems: 'center',
  },
  segmentItemActive: {
    backgroundColor: colors.card,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06,
        shadowRadius: 3,
      },
      android: { elevation: 2 },
      default: {},
    }),
  },
  segmentText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.muted,
  },
  segmentTextActive: {
    color: colors.primary,
  },
  fieldGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 8,
  },
  input: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: Platform.OS === 'ios' ? 14 : 12,
    fontSize: 16,
    color: colors.text,
  },
  primaryBtn: {
    marginTop: 8,
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },
  primaryBtnPressed: {
    backgroundColor: colors.primaryDark,
  },
  primaryBtnDisabled: {
    opacity: 0.75,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  formErrorBox: {
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  formErrorText: {
    color: colors.danger,
    fontSize: 14,
    lineHeight: 20,
  },
  pressed: {
    opacity: 0.92,
  },
  successBadge: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  successIcon: {
    fontSize: 28,
    color: colors.success,
    fontWeight: '700',
  },
  infoBlock: {
    backgroundColor: colors.inputBg,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  infoLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  infoValue: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  idHint: {
    marginTop: 8,
    fontSize: 12,
    color: colors.muted,
    lineHeight: 18,
  },
  outlineBtn: {
    marginTop: 12,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    minHeight: 50,
    justifyContent: 'center',
  },
  outlineBtnDisabled: {
    opacity: 0.7,
  },
  outlineBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  footer: {
    marginTop: 20,
    textAlign: 'center',
    fontSize: 12,
    color: colors.muted,
  },
  hubSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
    marginBottom: 10,
    marginTop: 4,
  },
  hubTopBar: {
    gap: 10,
    marginBottom: 20,
  },
  hubTopBtn: {
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
  },
  hubTopBtnPrimary: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  hubTopBtnPrimaryText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  hubTopBtnMuted: {
    opacity: 0.85,
  },
  hubTopBtnMutedText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  hubSoon: {
    marginTop: 4,
    fontSize: 12,
    color: colors.muted,
    textAlign: 'center',
  },
  hubUnreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 7,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubUnreadBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  // ========= 今日总览卡片 =========
  hubOverview: {
    gap: 12,
    marginBottom: 22,
  },
  overviewCardPrimary: {
    backgroundColor: colors.primary,
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 18,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  overviewCardTitlePrimary: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 8,
  },
  overviewCardSubPrimary: {
    color: '#FFE4F1',
    fontSize: 13,
    marginTop: 6,
  },
  progressBarOuter: {
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.25)',
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 4,
  },
  progressBarInner: {
    height: '100%',
    backgroundColor: '#fff',
    borderRadius: 3,
  },
  overviewCardAccent: {
    backgroundColor: '#FFF0F6',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  overviewCardTitleAccent: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  overviewCardSubAccent: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 4,
  },
  overviewCardMuted: {
    backgroundColor: colors.inputBg,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  overviewCardTitleMuted: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  overviewCardSubMuted: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 4,
  },
  overviewCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // ========= AI 输入框区 =========
  aiInputWrap: {
    backgroundColor: '#FFF8FB',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  aiInputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 8,
  },
  aiInputBox: {
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 60,
    maxHeight: 120,
    textAlignVertical: 'top',
  },
  aiGenerateBtn: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 10,
  },
  aiGenerateBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  aiHintOk: {
    fontSize: 12,
    color: colors.success,
    marginTop: 8,
    textAlign: 'center',
  },
  aiHintWarn: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 8,
    textAlign: 'center',
  },
  // ========= 紧凑版快捷入口（"更多"区域）=========
  hubTopBtnSm: {
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
  },
  hubTopBtnSmText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  backRow: {
    alignSelf: 'flex-start',
    marginBottom: 12,
    paddingVertical: 4,
    paddingRight: 12,
  },
  backText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.primary,
  },
  planPanel: {
    backgroundColor: colors.inputBg,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  planStepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  planStepNum: {
    width: 26,
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
    marginTop: 2,
  },
  planStepText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
  },
  secondaryBtn: {
    backgroundColor: colors.inputBg,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.primary,
  },
});
