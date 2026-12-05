import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  InteractionManager,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../components/Paper";
import { Image } from '../components/CachedImage';
import { supabase } from '../lib/supabase';
import { loadMyPlans, type SavedPlan } from '../lib/plansApi';
import { loadTodayCheckins, type Checkin } from '../lib/checkinApi';
import { loadMyMatches, type Match } from '../lib/matchApi';
import { getStaleHubCache } from '../lib/hubCache';
import { getStaleMatchesCache } from '../lib/matchesCache';
import { getLocalDay } from '../lib/localDay';
import { C } from '../lib/theme';

type Props = {
  userId: string;
  /** 点返回 → 直接回 hub */
  onBack: () => void;
  /** 点某条今日匹配 → 直接进对方聊天框（带 matchId） */
  onOpenMatchChat: (matchId: string) => void;
  /**
   * 点某个"今日收藏计划"卡片 → 进入该计划的 TodayRouteScreen
   * （查看地图、打卡列表、生成分享卡）。返回时回到本"今日总结"页。
   */
  onOpenPlanRoute: (plan: SavedPlan) => void;
};

/**
 * 「今日完成」总览页。
 * 当 Hub 上的"今日卡片"显示「全部打卡完成」时，点进来这里。
 *
 * 这里不是「我的路线计划」(savedPlans)，是当日的、聚合性质的总结：
 *   - 今日全部打卡地点（带时间）
 *   - 今日收藏的所有计划（同一天可能有多份）
 *   - 今天因为相同足迹匹配到的人 → 点击直接进聊天
 */
export function TodayCompletedScreen({ userId, onBack, onOpenMatchChat, onOpenPlanRoute }: Props) {
  const today = getLocalDay();

  /**
   * Mount 时立即尝试从 hubCache + matchesCache 拿现成数据：
   *   - hub 当日 checkins + todayPlan（如果有的话）
   *   - matches 列表里挑 match_date===today 的
   * 三块都能命中时直接 0 RTT 渲染；命不中的部分等下面 useEffect 拉到再补。
   */
  const hubStale = getStaleHubCache(userId);
  const matchesStale = getStaleMatchesCache(userId);
  const initialCheckins = hubStale && hubStale.cacheDay === today ? hubStale.todayCheckins : [];
  // hub 缓存里只保留"今日的第一份"plan；TodayCompletedScreen 要列出当天所有计划，
  // 单条 plan 还不够；先把已知那条放进来，剩余的等 loadMyPlans 回来补
  const initialPlans: SavedPlan[] = hubStale?.todayPlan && hubStale.cacheDay === today ? [hubStale.todayPlan] : [];
  const initialMatches = matchesStale ? matchesStale.matches.filter((m) => m.match_date === today) : [];
  const hadAnyCache = !!hubStale || !!matchesStale;

  const [todayPlans, setTodayPlans] = useState<SavedPlan[]>(initialPlans);
  const [todayCheckins, setTodayCheckins] = useState<Checkin[]>(initialCheckins);
  const [todayMatches, setTodayMatches] = useState<Match[]>(initialMatches);
  const [refreshing, setRefreshing] = useState(!hadAnyCache);

  useEffect(() => {
    let mounted = true;
    const task = InteractionManager.runAfterInteractions(() => {
      (async () => {
        const [{ plans }, { checkins }, { matches }] = await Promise.all([
          loadMyPlans(supabase, userId),
          loadTodayCheckins(supabase, userId),
          loadMyMatches(supabase, userId),
        ]);
        if (!mounted) return;
        setTodayPlans(plans.filter((p) => p.plan_date === today));
        setTodayCheckins(checkins);
        setTodayMatches(matches.filter((m) => m.match_date === today));
        setRefreshing(false);
      })();
    });
    return () => { mounted = false; task.cancel(); };
  }, [userId, today]);

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} hitSlop={10} style={({ pressed }) => [pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.title}>今日总结</Text>
          <Text style={styles.dateText}>📅 {today} · 🎉 全部完成</Text>
        </View>
        <View style={{ width: 50 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {refreshing && (
          <View style={styles.refreshHint}>
            <ActivityIndicator color={C.primary} size="small" />
            <Text style={styles.refreshHintText}>正在更新今日数据…</Text>
          </View>
        )}
        {/* === 1) 今日打卡地点 === */}
        <Text style={styles.sectionLabel}>📍 今日打卡地点 · {todayCheckins.length} 处</Text>
        {todayCheckins.length === 0 ? (
          <Text style={styles.emptyHint}>今天还没有打卡记录</Text>
        ) : (
          <View style={{ gap: 8, marginBottom: 22 }}>
            {todayCheckins.map((c, idx) => (
              <View key={c.id} style={styles.checkinRow}>
                <View style={styles.checkinDot}>
                  <Text style={styles.checkinDotText}>{idx + 1}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.checkinName} numberOfLines={1}>{c.place_name}</Text>
                  <Text style={styles.checkinTime}>
                    🕐 {new Date(c.checked_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                    {c.address ? '  ·  ' + c.address : ''}
                  </Text>
                </View>
                <Text style={styles.checkinTag}>✅</Text>
              </View>
            ))}
          </View>
        )}

        {/* === 2) 今日的收藏计划 === */}
        <Text style={styles.sectionLabel}>🗂 今日收藏计划 · {todayPlans.length} 份</Text>
        {todayPlans.length === 0 ? (
          <Text style={styles.emptyHint}>没有收藏的计划</Text>
        ) : (
          <View style={{ gap: 10, marginBottom: 22 }}>
            {todayPlans.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => onOpenPlanRoute(p)}
                style={({ pressed }) => [styles.planRow, pressed && styles.pressed]}
              >
                <Text style={styles.planTitle}>{p.title}</Text>
                <Text style={styles.planMeta}>
                  含 {p.locations.length} 个地点 · {p.steps.length} 条步骤建议
                </Text>
                <Text style={styles.planMore}>查看详情 →</Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* === 3) 今日匹配到的人 === */}
        <Text style={styles.sectionLabel}>💖 今天匹配到的人 · {todayMatches.length} 位</Text>
        {todayMatches.length === 0 ? (
          <Text style={styles.emptyHint}>今天还没有匹配到合适的人，明天再看看～</Text>
        ) : (
          <View style={{ gap: 10 }}>
            {todayMatches.map((m) => {
              const other = m.other_profile;
              return (
                <Pressable
                  key={m.id}
                  onPress={() => onOpenMatchChat(m.id)}
                  style={({ pressed }) => [styles.matchRow, pressed && styles.pressed]}
                >
                  {other?.avatar_url ? (
                    <Image source={{ uri: other.avatar_url }} style={styles.matchAvatar} />
                  ) : (
                    <View style={[styles.matchAvatar, styles.matchAvatarPh]}>
                      <Text style={styles.matchAvatarPhText}>
                        {(other?.user_name || '?').slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={styles.matchName}>{other?.user_name || '匿名用户'}</Text>
                      {m.unread > 0 && (
                        <View style={styles.unreadDot}>
                          <Text style={styles.unreadDotText}>{m.unread > 9 ? '9+' : m.unread}</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.matchSub}>
                      {m.last_message?.body
                        ? m.last_message.body.slice(0, 24)
                        : '今天去过相同的地方 ✨'}
                    </Text>
                  </View>
                  <Text style={styles.matchAction}>
                    {m.last_message ? '继续聊 →' : '打招呼 →'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "transparent" },
  center: { justifyContent: 'center', alignItems: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 12 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary, width: 50 },
  title: { fontSize: 17, fontWeight: '700', color: C.text },
  dateText: { fontSize: 12, color: C.muted, marginTop: 2 },

  sectionLabel: { fontSize: 13, fontWeight: '700', color: C.muted, marginBottom: 10 },
  emptyHint: { fontSize: 13, color: C.muted, fontStyle: 'italic', marginBottom: 22, paddingVertical: 8 },

  // 打卡行
  checkinRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.successBg, borderWidth: 1, borderColor: C.successBorder, borderRadius: 12, padding: 12, gap: 10 },
  checkinDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.success, alignItems: 'center', justifyContent: 'center' },
  checkinDotText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  checkinName: { fontSize: 14, fontWeight: '600', color: C.text },
  checkinTime: { fontSize: 12, color: C.muted, marginTop: 2 },
  checkinTag: { fontSize: 16 },

  // 计划行
  planRow: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 14 },
  planTitle: { fontSize: 15, fontWeight: '700', color: C.text },
  planMeta: { fontSize: 12, color: C.muted, marginTop: 4 },
  planMore: { fontSize: 12, color: C.primary, fontWeight: '600', marginTop: 6 },

  // 匹配行
  matchRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 12, gap: 12 },
  matchAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.border },
  matchAvatarPh: { alignItems: 'center', justifyContent: 'center' },
  matchAvatarPhText: { color: C.primary, fontSize: 16, fontWeight: '700' },
  matchName: { fontSize: 15, fontWeight: '700', color: C.text },
  matchSub: { fontSize: 12, color: C.muted, marginTop: 3 },
  matchAction: { fontSize: 13, color: C.primary, fontWeight: '700' },
  unreadDot: { minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.primary, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  unreadDotText: { color: '#fff', fontSize: 10, fontWeight: '800' },

  refreshHint: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12, paddingVertical: 6, paddingHorizontal: 10, backgroundColor: C.inputBg, borderRadius: 10 },
  refreshHintText: { fontSize: 12, color: C.muted },

  pressed: { opacity: 0.85 },
});
