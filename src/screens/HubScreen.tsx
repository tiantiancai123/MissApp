import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { type SavedPlan } from '../lib/plansApi';
import { getHubCache, getStaleHubCache, prewarmHub } from '../lib/hubCache';

const C = {
  bg: '#FFF1F5',
  card: '#FFFFFF',
  primary: '#DB2777',
  text: '#1C1917',
  muted: '#8B6B78',
  border: '#FBCFE8',
  inputBg: '#FFF5F9',
  success: '#059669',
};

const ENCOURAGEMENTS = [
  '今天出去走走吧，待着的时间都浪费了。',
  '快去享受世界。',
  '出门晒晒太阳，心情会亮一点。',
  '别辜负好天气，哪怕只走十分钟。',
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
  onOpenDayPlan: () => void;
  onOpenFootprints: () => void;
  onOpenMatches: () => void;
  onOpenSavedPlans: () => void;
  /** 进入今日计划的"路线模式"（计划地点尚未全部打卡完成） */
  onOpenTodayRoute: (plan: SavedPlan) => void;
  /** 进入"今日完成"总结页（所有计划地点都已打卡） */
  onOpenTodayDone: () => void;
  /** 进入今日计划的"详情模式"（计划存在但还没添加地点） */
  onOpenPlanDetail: (planId: string) => void;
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
    onOpenSettings, onOpenDayPlan, onOpenFootprints,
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
  const refresh = useCallback(async () => {
    const fresh = await prewarmHub(userId, { force: true });
    if (fresh) {
      setTodayPlan(fresh.todayPlan);
      setTodayCheckedCount(fresh.todayCheckedCount);
      setMonthlyVisits(fresh.monthlyVisits);
      onTotalUnreadChangeRef.current(fresh.totalUnread);
    }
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

  // 30 秒轮询
  useEffect(() => {
    const id = setInterval(() => { refresh(); }, 30_000);
    return () => clearInterval(id);
  }, [refresh]);

  const todayCard = useMemo(() => {
    const total = todayPlan?.locations.length ?? 0;
    const checked = Math.min(todayCheckedCount, total);
    const ratio = total > 0 ? Math.round((checked / total) * 100) : 0;
    // 关键修复：首次加载完成前不要渲染"今天还没有计划"——否则会先闪一下"无计划"，
    // 等 loadTodayPlan 回来才变成"今日出游计划"。这里渲染会"呼吸"的骨架卡片
    // 比静态色块更明显地告诉用户"在加载"。
    if (!planLoaded) {
      return (
        <Animated.View style={[styles.overviewCardPrimary, styles.overviewCardSkeleton, { opacity: shimmerOpacity }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator color="#fff" size="small" />
            <Text style={styles.skeletonLoadingText}>正在加载今日总览…</Text>
          </View>
          <View style={styles.skeletonLineWide} />
          <View style={styles.progressBarOuter}>
            <View style={[styles.progressBarInner, { width: '0%' }]} />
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
          onPress={() => onOpenPlanDetail(todayPlan.id)}
          style={({ pressed }) => [styles.overviewCardPrimary, pressed && styles.pressed]}
        >
          <Text style={styles.overviewCardTitlePrimary}>📍 {todayPlan.title}</Text>
          <Text style={styles.overviewCardSubPrimary}>计划已收藏，去添加具体地点 →</Text>
        </Pressable>
      );
    }
    return (
      <Pressable
        onPress={onOpenDayPlan}
        style={({ pressed }) => [styles.overviewCardPrimary, pressed && styles.pressed]}
      >
        <Text style={styles.overviewCardTitlePrimary}>✨ 今天还没有计划</Text>
        <Text style={styles.overviewCardSubPrimary}>给自己安排一份小出游 →</Text>
      </Pressable>
    );
  }, [planLoaded, shimmerOpacity, todayPlan, todayCheckedCount, onOpenTodayRoute, onOpenTodayDone, onOpenPlanDetail, onOpenDayPlan]);

  return (
    <>
      <View style={styles.headerWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="打开设置"
          onPress={onOpenSettings}
          style={({ pressed }) => [styles.settingsBtn, pressed && styles.pressed]}
        >
          <Text style={styles.settingsBtnText}>⚙ 设置</Text>
        </Pressable>
        <View style={styles.flowerHeader}>
          <Text style={styles.flowerHeaderText}>🌸 🌸 🌸</Text>
        </View>
      </View>
      <Text style={styles.cardTitle}>欢迎回来</Text>
      <Text style={styles.cardSubtitle}>{userEmail || '已登录'}</Text>

      {/* === 今日总览 === */}
      <Text style={styles.sectionLabel}>今日总览</Text>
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
            <Text style={styles.overviewCardSubAccent}>有人在等你回复</Text>
          </Pressable>
        )}

        <Pressable
          onPress={onOpenFootprints}
          style={({ pressed }) => [styles.overviewCardMuted, pressed && styles.pressed]}
        >
          <Text style={styles.overviewCardTitleMuted}>🌟 本月足迹</Text>
          <Text style={styles.overviewCardSubMuted}>
            {!extrasLoaded
              ? '加载中...'
              : monthlyVisits > 0
                ? `已经去过 ${monthlyVisits} 个不同的地方`
                : '本月还没去过任何地方，今天出门看看？'}
          </Text>
        </Pressable>
      </View>

      {/* === 更多入口 === */}
      <Text style={styles.sectionLabel}>更多</Text>
      <View style={styles.moreBar}>
        <Pressable
          onPress={onOpenDayPlan}
          style={({ pressed }) => [styles.smBtn, pressed && styles.pressed]}
        >
          <Text style={styles.smBtnText}>📝 重新生成计划</Text>
        </Pressable>
        <Pressable
          onPress={onOpenSavedPlans}
          style={({ pressed }) => [styles.smBtn, pressed && styles.pressed]}
        >
          <Text style={styles.smBtnText}>🗂 我的路线计划</Text>
        </Pressable>
        <Pressable
          onPress={onOpenMatches}
          style={({ pressed }) => [styles.smBtn, pressed && styles.pressed]}
        >
          <View style={styles.smBtnRow}>
            <Text style={styles.smBtnText}>💖 我的伯乐</Text>
            {totalUnread > 0 && (
              <View style={styles.smBtnDot}>
                <Text style={styles.smBtnDotText}>{totalUnread > 99 ? '99+' : totalUnread}</Text>
              </View>
            )}
          </View>
        </Pressable>
      </View>

      {/* === 今日一句鼓励 === */}
      <View style={styles.encouragementBubble} accessibilityLiveRegion="polite">
        <Text style={styles.encouragementLabel}>💬 今日一句</Text>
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
  headerWrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  settingsBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg },
  settingsBtnText: { color: C.muted, fontSize: 13, fontWeight: '600' },
  flowerHeader: { flex: 1, alignItems: 'center' },
  flowerHeaderText: { fontSize: 16, color: C.primary, letterSpacing: 4 },
  cardTitle: { fontSize: 24, fontWeight: '800', color: C.text, marginTop: 8 },
  cardSubtitle: { fontSize: 13, color: C.muted, marginTop: 4, marginBottom: 16 },
  sectionLabel: { fontSize: 13, fontWeight: '700', color: C.muted, marginBottom: 10, marginTop: 4 },
  overviewWrap: { gap: 12, marginBottom: 22 },
  overviewCardPrimary: { backgroundColor: C.primary, borderRadius: 16, paddingVertical: 18, paddingHorizontal: 18, shadowColor: C.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 8, elevation: 3 },
  overviewCardSkeleton: { paddingVertical: 22 },
  skeletonLoadingText: { color: 'rgba(255,255,255,0.95)', fontSize: 13, fontWeight: '700', marginBottom: 8 },
  skeletonLineWide: { height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.4)', width: '60%', marginTop: 10, marginBottom: 12 },
  skeletonLineNarrow: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.3)', width: '45%', marginTop: 12 },
  overviewCardTitlePrimary: { color: '#fff', fontSize: 16, fontWeight: '700', marginBottom: 8 },
  overviewCardSubPrimary: { color: '#FFE4F1', fontSize: 13, marginTop: 6 },
  progressBarOuter: { height: 6, backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden', marginTop: 4 },
  progressBarInner: { height: '100%', backgroundColor: '#fff', borderRadius: 3 },
  overviewCardAccent: { backgroundColor: '#FFF0F6', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, borderWidth: 1, borderColor: C.border },
  overviewCardTitleAccent: { color: C.primary, fontSize: 15, fontWeight: '700' },
  overviewCardSubAccent: { color: C.muted, fontSize: 13, marginTop: 4 },
  overviewCardMuted: { backgroundColor: C.inputBg, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, borderWidth: 1, borderColor: C.border },
  overviewCardTitleMuted: { color: C.text, fontSize: 15, fontWeight: '700' },
  overviewCardSubMuted: { color: C.muted, fontSize: 13, marginTop: 4 },
  overviewCardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  unreadBadge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 7, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  unreadBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  moreBar: { gap: 10, marginBottom: 20 },
  smBtn: { borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg },
  smBtnRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  smBtnText: { color: C.text, fontSize: 14, fontWeight: '600' },
  smBtnDot: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  smBtnDotText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  encouragementBubble: { backgroundColor: C.inputBg, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.border },
  encouragementLabel: { fontSize: 12, color: C.primary, fontWeight: '700', marginBottom: 6 },
  encouragementText: { fontSize: 15, color: C.text, lineHeight: 22 },
  encouragementRefresh: { alignSelf: 'flex-end', marginTop: 6, paddingHorizontal: 10, paddingVertical: 4 },
  encouragementRefreshText: { fontSize: 12, color: C.primary, fontWeight: '600' },
  pressed: { opacity: 0.85 },
});
