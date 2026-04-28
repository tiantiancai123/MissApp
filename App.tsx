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
import { DebugLogModal } from './src/components/DebugLogModal';
import { AmapGeolocationWebView } from './src/components/AmapGeolocationWebView';
import { supabase } from './src/lib/supabase';
import { generateDayOutPlan } from './src/lib/dayOutPlan';
import { savePlan, loadMyPlans, deleteSavedPlan, type SavedPlan } from './src/lib/plansApi';
import { warmupLocation } from './src/lib/locationTask';
import { loadTotalUnread } from './src/lib/matchApi';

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

  /** 登录后屏幕导航 */
  const [authedScreen, setAuthedScreen] = useState<'hub' | 'dayPlan' | 'footprints' | 'savedPlans' | 'planDetail' | 'todayRoute' | 'matches' | 'editProfile'>('hub');
  const [totalUnread, setTotalUnread] = useState(0);
  const [planSteps, setPlanSteps] = useState<string[]>([]);
  const [savedPlans, setSavedPlans] = useState<SavedPlan[]>([]);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [activePlan, setActivePlan] = useState<SavedPlan | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);

  const hubEncouragements = useMemo(
    () => [
      '今天出去走走吧，待着的时间都浪费了。',
      '快去享受世界。',
      '出门晒晒太阳，心情会亮一点。',
      '别辜负好天气，哪怕只走十分钟。',
      '慢一点也没关系，今天先迈出一小步。',
      '世界很大，今天先探索家门口。',
      '你值得被温柔对待，先从对自己温柔开始。',
      '喝口水，深呼吸，再决定要不要出门。',
      '不想社交也没关系，一个人散步也很好。',
      '风会吹走一点烦心事，你只管出门就好。',
      '今天没有任务清单，只有「让自己舒服一点」。',
      '路在脚下，先穿上鞋就已经很棒了。',
      '偶尔迷路也没关系，反正地球是圆的。',
      '给今天的自己点个赞，能点开这个应用就很勇敢。',
      '累了就坐一会儿，休息也是出门的一部分。',
      '耳机里放首喜欢的歌，街道会变成你的背景乐。',
      '买一杯想喝的饮料，当作给自己的小小奖励。',
      '看看树、看看云，眼睛也需要放放假。',
      '不必有趣，不必高效，只要真实。',
      '你已经做得很好了，今天可以更轻松一点。',
      '把「必须」换成「试试」，压力会小很多。',
      '有人爱你，其中应该包括你自己。',
      '晚一点出发也没关系，黄昏的路灯也很温柔。',
      '雨停了再出门，或者带伞也可以。',
      '今天的小目标：呼吸新鲜空气，别的随缘。',
      '你不是机器，不需要一直运转。',
      '世界在等你，不催你，慢慢来。',
      '走一步算一步，也是一种智慧。',
      '把焦虑留在家里，口袋只装手机和钥匙。',
      '若此刻不想动，允许自己躺平一会儿，也很好。',
      '阳光免费，微风免费，你也可以免费开心一下。',
      '去见想见的人，或者先见见久违的自己。',
      '生活偶尔卡壳很正常，你不需要一直顺滑。',
      '今天的你，已经是经历过很多的你了，很了不起。',
    ],
    [],
  );

  const [hubEncouragement, setHubEncouragement] = useState(
    () => hubEncouragements[Math.floor(Math.random() * hubEncouragements.length)],
  );

  useEffect(() => {
    if (authedScreen === 'hub') {
      setHubEncouragement(hubEncouragements[Math.floor(Math.random() * hubEncouragements.length)]);
      if (authUserId) {
        loadTotalUnread(supabase, authUserId).then(setTotalUnread).catch(() => {});
      }
    }
  }, [authedScreen, hubEncouragements, authUserId]);

  // 回到首页时每隔 30 秒刷新一次未读数
  useEffect(() => {
    if (!authUserId || authedScreen !== 'hub') return;
    const id = setInterval(() => {
      loadTotalUnread(supabase, authUserId).then(setTotalUnread).catch(() => {});
    }, 30_000);
    return () => clearInterval(id);
  }, [authedScreen, authUserId]);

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

  function openDayPlan() {
    setPlanSteps(generateDayOutPlan());
    setAuthedScreen('dayPlan');
  }

  async function handleSavePlan() {
    if (!authUserId || planSteps.length === 0) return;
    setSavingPlan(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { data: existing } = await supabase
        .from('saved_plans')
        .select('id')
        .eq('user_id', authUserId)
        .eq('plan_date', today);
      if ((existing?.length ?? 0) >= 3) {
        Alert.alert('今日收藏已满 🌸', '每天最多收藏 3 条出游计划，去「我的路线计划」里看看吧。');
        return;
      }
      const { plan, error } = await savePlan(supabase, authUserId, '今日出游计划', today, planSteps);
      if (error) { Alert.alert('收藏失败', error.message); return; }
      Alert.alert('已收藏 🌸', '去「我的计划」添加具体地点，然后开始今日路线吧！', [
        { text: '去添加地点', onPress: () => { setActivePlanId(plan!.id); setAuthedScreen('planDetail'); } },
        { text: '稍后再说', style: 'cancel' },
      ]);
    } finally {
      setSavingPlan(false);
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

  function regenerateDayPlan() {
    setPlanSteps(generateDayOutPlan());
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
        setPlanSteps([]);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      {isAuthed && authedScreen === 'footprints' && authUserId ? (
        <FootprintsScreen userId={authUserId} onBack={() => setAuthedScreen('hub')} />
      ) : isAuthed && authedScreen === 'matches' && authUserId ? (
        <MatchesScreen
          userId={authUserId}
          onBack={() => setAuthedScreen('hub')}
          onUnreadChange={setTotalUnread}
        />
      ) : isAuthed && authedScreen === 'editProfile' && authUserId ? (
        <EditProfileScreen userId={authUserId} onBack={() => setAuthedScreen('hub')} />
      ) : isAuthed && authedScreen === 'planDetail' && activePlanId && authUserId ? (
        <PlanDetailScreen
          planId={activePlanId}
          userId={authUserId}
          onBack={() => setAuthedScreen('savedPlans')}
          onStartTracking={(plan) => { setActivePlan(plan); setAuthedScreen('todayRoute'); }}
        />
      ) : isAuthed && authedScreen === 'todayRoute' && activePlan && authUserId ? (
        <TodayRouteScreen
          plan={activePlan}
          userId={authUserId}
          onBack={() => setAuthedScreen('planDetail')}
          onGoMatches={() => setAuthedScreen('matches')}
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
            ) : authedScreen === 'hub' ? (
              <>
                <View style={styles.hubHeaderWrap}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="打开设置"
                    onPress={() => setSettingsOpen(true)}
                    style={({ pressed }) => [styles.hubSettingsBtn, pressed && styles.pressed]}
                  >
                    <Text style={styles.hubSettingsBtnText}>⚙ 设置</Text>
                  </Pressable>
                  <View style={styles.flowerHeader}>
                    <Text style={styles.flowerHeaderText}>🌸 🌸 🌸</Text>
                  </View>
                </View>
                <Text style={styles.cardTitle}>欢迎回来</Text>
                <Text style={styles.cardSubtitle}>
                  {userEmail ? userEmail : '已登录'}
                </Text>

                <Text style={styles.hubSectionLabel}>功能</Text>
                <View style={styles.hubTopBar}>
                  <Pressable
                    onPress={openDayPlan}
                    style={({ pressed }) => [styles.hubTopBtn, styles.hubTopBtnPrimary, pressed && styles.pressed]}
                  >
                    <Text style={styles.hubTopBtnPrimaryText}>今日出游计划</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setAuthedScreen('footprints')}
                    style={({ pressed }) => [styles.hubTopBtn, styles.hubTopBtnMuted, pressed && styles.pressed]}
                  >
                    <Text style={styles.hubTopBtnMutedText}>足迹记录</Text>
                    <Text style={styles.hubSoon}>动态 · 我的主页</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setAuthedScreen('matches')}
                    style={({ pressed }) => [styles.hubTopBtn, styles.hubTopBtnMuted, pressed && styles.pressed]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                      <Text style={styles.hubTopBtnMutedText}>心动匹配</Text>
                      {totalUnread > 0 && (
                        <View style={styles.hubUnreadBadge}>
                          <Text style={styles.hubUnreadBadgeText}>
                            {totalUnread > 99 ? '99+' : totalUnread}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.hubSoon}>{totalUnread > 0 ? `${totalUnread} 条未读消息` : '查看所有匹配'}</Text>
                  </Pressable>
                  <Pressable
                    onPress={openSavedPlans}
                    style={({ pressed }) => [styles.hubTopBtn, styles.hubTopBtnMuted, pressed && styles.pressed]}
                  >
                    <Text style={styles.hubTopBtnMutedText}>我的路线计划</Text>
                    <Text style={styles.hubSoon}>查看已收藏计划</Text>
                  </Pressable>
                </View>

                <View style={styles.encouragementBubble} accessibilityLiveRegion="polite">
                  <Text style={styles.encouragementLabel}>💬 今日一句</Text>
                  <Text style={styles.encouragementText}>{hubEncouragement}</Text>
                  <Pressable
                    onPress={() =>
                      setHubEncouragement(
                        hubEncouragements[Math.floor(Math.random() * hubEncouragements.length)],
                      )
                    }
                    style={({ pressed }) => [styles.encouragementRefresh, pressed && styles.pressed]}
                  >
                    <Text style={styles.encouragementRefreshText}>换一句</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <Pressable
                  onPress={() => setAuthedScreen('hub')}
                  style={({ pressed }) => [styles.backRow, pressed && styles.pressed]}
                >
                  <Text style={styles.backText}>‹ 返回</Text>
                </Pressable>
                <View style={styles.planTitleDecor}>
                  <Text style={styles.flowerAccentSmall}>✿ 🌸 · 🌸 ✿</Text>
                </View>
                <Text style={styles.cardTitle}>今日出游计划</Text>
                <Text style={styles.cardSubtitle}>下面是今天可以照做的一套流程；不写死店名和地址，用随机规则帮你少纠结。</Text>

                <View style={styles.planPanel}>
                  {planSteps.map((line, idx) => (
                    <View key={`${idx}-${line.slice(0, 12)}`} style={styles.planStepRow}>
                      <Text style={styles.planStepNum}>{idx + 1}</Text>
                      <Text style={styles.planStepText}>{line}</Text>
                    </View>
                  ))}
                </View>

                <Pressable
                  onPress={regenerateDayPlan}
                  style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.secondaryBtnText}>不满意？重新生成一份</Text>
                </Pressable>
                <Pressable
                  onPress={handleSavePlan}
                  disabled={savingPlan}
                  style={({ pressed }) => [styles.primaryBtn, { marginTop: 10 }, pressed && styles.primaryBtnPressed, savingPlan && styles.primaryBtnDisabled]}
                >
                  {savingPlan ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>收藏这份计划 🌸</Text>}
                </Pressable>
              </>
            )}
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
