import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Easing, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../components/Paper";
import { type SavedPlan } from '../lib/plansApi';
import { getHubCache, getStaleHubCache, prewarmHub } from '../lib/hubCache';
import { BloomArt } from '../components/BloomArt';
import Feather from '@expo/vector-icons/Feather';
import { C } from '../lib/theme';

const ENCOURAGEMENTS = [
  '慢慢来，今天也有属于你的小美好。',
  '给自己留一点时间，去看看喜欢的风景。',
  '出门晒晒太阳，心情会亮一点。',
  '走十分钟也好，按自己的节奏就好。',
  '你今天的小冒险，会变成明天的好回忆。',
  '今天是适合发呆和散步的一天。',
  '走走停停，遇见才有故事。',
  '一个人的周末，也可以很热闹。',
  '心情不好就出门，路会陪你的。',
  '风很自由，你也是。',
] as const;

type Props = {
  userId: string;
  userEmail: string | null;
  totalUnread: number;
  onTotalUnreadChange: (n: number) => void;
  onOpenSettings: () => void;
  onOpenMy: () => void;
  onOpenDayPlan: () => void;
  onOpenFootprints: () => void;
  onOpenMatches: () => void;
  onOpenSavedPlans: () => void;
  /** 进入今日计划的"路线模式"（计划地点尚未全部打卡完成） */
  onOpenTodayRoute: (plan: SavedPlan) => void;
  /** 进入"今日完成"总结页（所有计划地点都已打卡） */
  onOpenTodayDone: () => void;
  /** 进入今日计划的"详情模式"（计划存在但还没添加地点） */
  onOpenPlanDetail: (planId: string, plan?: SavedPlan) => void;
};

/**
 * 首页 Hub。展示「今日总览」卡片 + 快捷入口。
 *
 * 自管所有 hub 数据：今日计划、当日打卡数、本月足迹数、鼓励语；
 * 仅通过回调和父层通信（路由跳转、未读数同步给父层）。
 */
export function HubScreen(props: Props) {
  const {
    userId, userEmail, totalUnread, onTotalUnreadChange,
    onOpenSettings, onOpenMy, onOpenDayPlan, onOpenFootprints,
    onOpenMatches, onOpenSavedPlans, onOpenTodayRoute, onOpenTodayDone, onOpenPlanDetail,
  } = props;

  /**
   * Mount 时立即从全局 hubCache 拿一份缓存（App.tsx 在登录成功那一刻已经预热过）。
   * 有缓存 → 直接秒显真实卡片；没缓存 → 先显示骨架，等首次 prewarm 完成再切。
   */
  const cachedAtMount = getStaleHubCache(userId);
  const [todayPlan, setTodayPlan] = useState<SavedPlan | null>(cachedAtMount?.todayPlan ?? null);
  const [todayCheckedCount, setTodayCheckedCount] = useState(cachedAtMount?.todayCheckedCount ?? 0);
  const [monthlyVisits, setMonthlyVisits] = useState(cachedAtMount?.monthlyVisits ?? 0);
  /**
   * planLoaded：核心卡片是否可以渲染真实内容（true 后不再显示骨架）；
   * extrasLoaded：本月足迹卡片是否可以显示真实数字（false 时显示"加载中..."）。
   * 有缓存的情况下两个直接初始化为 true，跳过骨架。
   */
  const [planLoaded, setPlanLoaded] = useState(!!cachedAtMount);
  const [extrasLoaded, setExtrasLoaded] = useState(!!cachedAtMount);
  const [encouragement, setEncouragement] = useState<string>(
    () => ENCOURAGEMENTS[Math.floor(Math.random() * ENCOURAGEMENTS.length)],
  );

  // 骨架卡片的 shimmer 动画（让"加载中"看起来在动，而不是静态色块）
  const shimmer = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (planLoaded) return; // 加载完就停
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmer, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(shimmer, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [planLoaded, shimmer]);
  const shimmerOpacity = shimmer.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.85] });

  // 用 ref 把"上报未读"的函数固化下来，避免 effect 反复触发
  const onTotalUnreadChangeRef = useRef(onTotalUnreadChange);
  useEffect(() => { onTotalUnreadChangeRef.current = onTotalUnreadChange; }, [onTotalUnreadChange]);

  /**
   * 刷新数据。统一走全局 hubCache.prewarmHub —— 多次调用会被合并去重，
   * 跑完后用缓存结果一次性 setState（4 个查询并行，其实最多比单个独立 loading 慢 50ms 没问题）。
   */
  /** 最近一次刷新失败（网络 / RLS 报错）：有旧数据就继续显示旧数据 + 一行"刷新失败"提示 */
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { data: fresh, error } = await prewarmHub(userId);
    if (fresh) {
      setTodayPlan(fresh.todayPlan);
      setTodayCheckedCount(fresh.todayCheckedCount);
      setMonthlyVisits(fresh.monthlyVisits);
      onTotalUnreadChangeRef.current(fresh.totalUnread);
    }
    setRefreshError(error ? (error.message || '刷新失败') : null);
    // 失败且完全没有旧数据：也结束骨架态，但卡片会显示"刷新失败"而不是"今天还没有计划"
    setPlanLoaded(true);
    setExtrasLoaded(true);
  }, [userId]);

  // 进入页面时换鼓励语 + 同步缓存的未读数到父层 + 后台静默刷新
  useEffect(() => {
    setEncouragement(ENCOURAGEMENTS[Math.floor(Math.random() * ENCOURAGEMENTS.length)]);
    // 如果已经有新鲜缓存（30 秒内），先把缓存的 totalUnread 上报给父层（红点立刻准）
    const cached = getHubCache(userId);
    if (cached) onTotalUnreadChangeRef.current(cached.totalUnread);
    refresh();
  }, [refresh, userId]);

  // 轮询：拉长到 60 秒，且只在 App 处于前台时跑；回到前台时立刻刷一次
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer) return;
      timer = setInterval(() => { refresh(); }, 60_000);
    };
    const stop = () => {
      if (timer) { clearInterval(timer); timer = null; }
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh();
        start();
      } else {
        stop();
      }
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [refresh]);

  const todayCard = useMemo(() => {
    const total = todayPlan?.locations.length ?? 0;
    const checked = Math.min(todayCheckedCount, total);
    const ratio = total > 0 ? Math.round((checked / total) * 100) : 0;
    // 关键修复：首次加载完成前不要渲染"今天还没有计划"——否则会先闪一下"无计划"，
    // 等 loadTodayPlan 回来才变成"今日出游计划"。这里渲染会"呼吸"的骨架卡片
    // 比静态色块更明显地告诉用户"在加载"。
    if (!planLoaded) {
      // 极少数路径会走到（冷启动 + 没有持久化缓存）。文案改成更柔和的引导，
      // 用户即便短暂看到也像"动效卡片"而不是"在转圈等数据"。
      return (
        <Animated.View style={[styles.overviewCardPrimary, styles.overviewCardSkeleton, { opacity: shimmerOpacity }]}>
          <Text style={styles.overviewCardTitlePrimary}>📍 今日总览</Text>
          <View style={styles.skeletonLineWide} />
          <View style={styles.progressBarOuter}>
            <View style={[styles.progressBarInner, { width: '15%' }]} />
          </View>
          <View style={styles.skeletonLineNarrow} />
        </Animated.View>
      );
    }
    if (todayPlan && total > 0) {
      const allDone = checked === total;
      return (
        <Pressable
          onPress={() => allDone ? onOpenTodayDone() : onOpenTodayRoute(todayPlan)}
          style={({ pressed }) => [styles.overviewCardPrimary, pressed && styles.pressed]}
        >
          <Text style={styles.overviewCardTitlePrimary}>📍 {todayPlan.title}</Text>
          <View style={styles.progressBarOuter}>
            <View style={[styles.progressBarInner, { width: `${ratio}%` }]} />
          </View>
          <Text style={styles.overviewCardSubPrimary}>
            {allDone
              ? '🎉 全部打卡完成 · 点击查看今日总结'
              : `已打卡 ${checked} / ${total} · 点击继续路线`}
          </Text>
        </Pressable>
      );
    }
    if (todayPlan && total === 0) {
      return (
        <Pressable
          onPress={() => onOpenPlanDetail(todayPlan.id, todayPlan)}
          style={({ pressed }) => [styles.overviewCardPrimary, pressed && styles.pressed]}
        >
          <Text style={styles.overviewCardTitlePrimary}>📍 {todayPlan.title}</Text>
          <Text style={styles.overviewCardSubPrimary}>计划已收藏，去添加具体地点 →</Text>
        </Pressable>
      );
    }
    if (refreshError) {
      // 没有任何可用数据且刷新失败：明确告诉用户是"没加载出来"，而不是"没有计划"
      return (
        <Pressable
          onPress={() => { refresh(); }}
          style={({ pressed }) => [styles.overviewCardPrimary, pressed && styles.pressed]}
        >
          <Text style={styles.overviewCardTitlePrimary}>⚠️ 今日总览刷新失败</Text>
          <Text style={styles.overviewCardSubPrimary}>请检查网络后点击重试</Text>
        </Pressable>
      );
    }
    return (
      <Pressable
        onPress={onOpenDayPlan}
        style={({ pressed }) => [styles.overviewCardPrimary, pressed && styles.pressed]}
      >
        <Text style={styles.overviewCardTitlePrimary}>把今天，过成喜欢的样子</Text>
        <Text style={styles.overviewCardSubPrimary}>从一份轻松的小出游开始  →</Text>
      </Pressable>
    );
  }, [planLoaded, shimmerOpacity, todayPlan, todayCheckedCount, refreshError, refresh, onOpenTodayRoute, onOpenTodayDone, onOpenPlanDetail, onOpenDayPlan]);

  return (
    <>
      <View style={styles.headerWrap}>
        <View>
          <Text style={styles.eyebrow}>MISS · 日常里的小美好</Text>
          <Text style={styles.cardTitle}>和美好，不期而遇</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="打开个人主页" onPress={onOpenMy} style={styles.avatarEntry}>
          <Feather name="user" size={21} color={C.primary} />
        </Pressable>
      </View>
      <View style={styles.welcome}>
        <View style={styles.welcomeCopy}>
          <Text style={styles.welcomeTitle}>出门走走，{ '\n' }让心情透透气。</Text>
          <Text style={styles.cardSubtitle}>一段散步，一次相遇，{ '\n' }收藏生活里温柔的瞬间。</Text>
        </View>
        <BloomArt small />
      </View>

      {/* === 今日总览 === */}
      <Text style={styles.sectionLabel}>今日总览</Text>
      {refreshError && (todayPlan || todayCheckedCount > 0 || monthlyVisits > 0) ? (
        <Text style={styles.refreshErrorText} accessibilityLiveRegion="polite">
          ⚠️ 刷新失败，显示的是上次的数据
        </Text>
      ) : null}
      <View style={styles.overviewWrap}>
        {todayCard}

        {totalUnread > 0 && (
          <Pressable
            onPress={onOpenMatches}
            style={({ pressed }) => [styles.overviewCardAccent, pressed && styles.pressed]}
          >
            <View style={styles.overviewCardRow}>
              <Text style={styles.overviewCardTitleAccent}>💌 {totalUnread} 条新消息</Text>
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadBadgeText}>
                  {totalUnread > 99 ? '99+' : totalUnread}
                </Text>
              </View>
            </View>
            <Text style={styles.overviewCardSubAccent}>有新的问候，空闲时来看看吧</Text>
          </Pressable>
        )}

        <Pressable
          onPress={onOpenFootprints}
          style={({ pressed }) => [styles.overviewCardMuted, pressed && styles.pressed]}
        >
          <Text style={styles.overviewCardTitleMuted}>本月的小小足迹</Text>
          <Text style={styles.overviewCardSubMuted}>
            {!extrasLoaded
              ? '加载中...'
              : monthlyVisits > 0
                ? `已经去过 ${monthlyVisits} 个不同的地方`
                : '第一段美好回忆，等你慢慢开启'}
          </Text>
        </Pressable>
      </View>

      {/* === 出游入口 === */}
      <Text style={styles.sectionLabel}>给出游一点灵感</Text>
      <View style={styles.moreBar}>
        <Pressable
          onPress={onOpenDayPlan}
          style={({ pressed }) => [styles.smBtn, pressed && styles.pressed]}
        >
          <View style={[styles.toolIcon, { backgroundColor: C.primaryBg }]}><Feather name="compass" size={22} color={C.primary} /></View>
          <Text style={styles.smBtnText}>出游灵感</Text>
          <Text style={styles.toolHint}>安排喜欢的一天 ↗</Text>
        </Pressable>
        <Pressable
          onPress={onOpenSavedPlans}
          style={({ pressed }) => [styles.smBtn, pressed && styles.pressed]}
        >
          <View style={[styles.toolIcon, { backgroundColor: C.sage }]}><Feather name="bookmark" size={22} color={C.success} /></View>
          <Text style={styles.smBtnText}>我的路线</Text>
          <Text style={styles.toolHint}>收藏下次的小期待 ↗</Text>
        </Pressable>
      </View>

      {/* === 今日一句鼓励 === */}
      <View style={styles.encouragementBubble} accessibilityLiveRegion="polite">
        <Text style={styles.encouragementLabel}>写给今天的你</Text>
        <Text style={styles.encouragementText}>{encouragement}</Text>
        <Pressable
          onPress={() => setEncouragement(ENCOURAGEMENTS[Math.floor(Math.random() * ENCOURAGEMENTS.length)])}
          style={({ pressed }) => [styles.encouragementRefresh, pressed && styles.pressed]}
        >
          <Text style={styles.encouragementRefreshText}>换一句</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontSize: 10, letterSpacing: 2, color: C.primary, marginBottom: 10, fontWeight: '600' },
  welcome: { flexDirection: 'row', alignItems: 'center', marginBottom: 24, paddingVertical: 10 },
  welcomeCopy: { flex: 1 },
  welcomeTitle: { fontSize: 24, lineHeight: 35, color: C.text, fontWeight: '600' },
  toolIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  toolHint: { fontSize: 11, color: C.muted, marginTop: 8, lineHeight: 17 },
  headerWrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  settingsBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 3, borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg },
  settingsBtnText: { color: C.muted, fontSize: 13, fontWeight: '600' },
  soulLabel: { color: C.primary, fontSize: 13, fontWeight: '900', letterSpacing: 0.5 },
  avatarEntry: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primaryBg },
  avatarEntryText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  flowerHeader: { flex: 1, alignItems: 'center' },
  flowerHeaderText: { fontSize: 16, color: C.primary, letterSpacing: 4 },
  cardTitle: { fontSize: 22, fontWeight: '600', color: C.text, marginTop: 2 },
  cardSubtitle: { fontSize: 13, lineHeight: 23, color: C.muted, marginTop: 12 },
  sectionLabel: { fontSize: 15, fontWeight: '600', color: C.text, marginBottom: 14, marginTop: 4 },
  refreshErrorText: { fontSize: 12, color: C.danger, marginBottom: 8 },
  overviewWrap: { gap: 12, marginBottom: 22 },
  overviewCardPrimary: { backgroundColor: C.primary, borderRadius: 3, paddingVertical: 26, paddingHorizontal: 22, shadowColor: C.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 8, elevation: 3 },
  overviewCardSkeleton: { paddingVertical: 22 },
  skeletonLoadingText: { color: 'rgba(255,255,255,0.95)', fontSize: 13, fontWeight: '700', marginBottom: 8 },
  skeletonLineWide: { height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.4)', width: '60%', marginTop: 10, marginBottom: 12 },
  skeletonLineNarrow: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.3)', width: '45%', marginTop: 12 },
  overviewCardTitlePrimary: { color: '#fff', fontSize: 16, fontWeight: '700', marginBottom: 8 },
  overviewCardSubPrimary: { color: '#FFF1F4', fontSize: 13, lineHeight: 21, marginTop: 6 },
  progressBarOuter: { height: 6, backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden', marginTop: 4 },
  progressBarInner: { height: '100%', backgroundColor: '#fff', borderRadius: 3 },
  overviewCardAccent: { backgroundColor: C.primaryBg, borderRadius: 3, paddingVertical: 14, paddingHorizontal: 16, borderWidth: 1, borderColor: C.border },
  overviewCardTitleAccent: { color: C.primary, fontSize: 15, fontWeight: '700' },
  overviewCardSubAccent: { color: C.muted, fontSize: 13, marginTop: 4 },
  overviewCardMuted: { backgroundColor: C.sage, borderRadius: 3, paddingVertical: 14, paddingHorizontal: 16, borderWidth: 1, borderColor: C.border },
  overviewCardTitleMuted: { color: C.text, fontSize: 15, fontWeight: '700' },
  overviewCardSubMuted: { color: C.muted, fontSize: 13, marginTop: 4 },
  overviewCardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  unreadBadge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 7, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  unreadBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  moreBar: { flexDirection: 'row', gap: 12, marginBottom: 20 },
  smBtn: { flex: 1, borderRadius: 22, padding: 18, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  smBtnRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  smBtnText: { color: C.text, fontSize: 14, fontWeight: '600' },
  smBtnDot: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  smBtnDotText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  encouragementBubble: { backgroundColor: C.peach, borderRadius: 22, padding: 22, marginBottom: 12 },
  encouragementLabel: { fontSize: 12, color: C.primary, fontWeight: '700', marginBottom: 6 },
  encouragementText: { fontSize: 15, color: C.text, lineHeight: 22 },
  encouragementRefresh: { alignSelf: 'flex-end', marginTop: 6, paddingHorizontal: 10, paddingVertical: 4 },
  encouragementRefreshText: { fontSize: 12, color: C.primary, fontWeight: '600' },
  pressed: { opacity: 0.85 },
});
