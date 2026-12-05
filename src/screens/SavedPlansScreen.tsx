import { invalidateHubCache } from '../lib/hubCache';
import React from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../components/Paper";
import { C } from '../lib/theme';
import { deleteSavedPlan, type SavedPlan } from '../lib/plansApi';
import { supabase } from '../lib/supabase';

type Props = {
  savedPlans: SavedPlan[];
  onBack: () => void;
  onOpenPlanDetail: (planId: string) => void;
  onPlansChange: (plans: SavedPlan[]) => void;
};

export function SavedPlansScreen({ savedPlans, onBack, onOpenPlanDetail, onPlansChange }: Props) {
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
            invalidateHubCache();
            onPlansChange(savedPlans.filter((p) => p.id !== plan.id));
          },
        },
      ],
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <Text style={styles.title}>我的路线计划</Text>
      </View>
      {savedPlans.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyIcon}>🌸</Text>
          <Text style={styles.emptyTitle}>还没有收藏的计划</Text>
          <Text style={styles.emptyHint}>去「今日出游计划」生成一份，点击「收藏」后回来添加地点</Text>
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
              <View key={date} style={styles.dateGroup}>
                <Text style={styles.dateLabel}>
                  📅 {date}  · 共 {groups[date].length} 条
                </Text>
                {groups[date].map((plan, idx) => (
                  <View key={plan.id} style={styles.planRow}>
                    <Pressable
                      onPress={() => onOpenPlanDetail(plan.id)}
                      style={({ pressed }) => [styles.planContent, pressed && styles.pressed]}
                    >
                      <View style={styles.planIndex}>
                        <Text style={styles.planIndexText}>{idx + 1}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.planTitle}>{plan.title}</Text>
                        <Text style={styles.planLocCount}>{plan.locations.length} 个地点</Text>
                      </View>
                      <Text style={styles.planArrow}>›</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => handleDeletePlan(plan)}
                      hitSlop={8}
                      style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                    >
                      <Text style={styles.deleteBtnText}>删除</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            ));
          })()}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "transparent" },
  topBar: { flexDirection: 'row', alignItems: 'center', padding: 16 },
  backBtn: { paddingRight: 12 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  title: { fontSize: 18, fontWeight: '700', color: C.text },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  emptyIcon: { fontSize: 32, marginBottom: 12 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: C.text, marginBottom: 8 },
  emptyHint: { fontSize: 14, color: C.muted, textAlign: 'center' },
  dateGroup: { marginHorizontal: 16, marginBottom: 18 },
  dateLabel: { fontSize: 13, fontWeight: '700', color: C.primary, marginBottom: 8 },
  planRow: {
    backgroundColor: C.card, borderRadius: 3, marginBottom: 8,
    borderWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'center',
  },
  planContent: { flex: 1, padding: 14, flexDirection: 'row', alignItems: 'center' },
  planIndex: {
    width: 28, height: 28, borderRadius: 3, backgroundColor: C.border,
    alignItems: 'center', justifyContent: 'center', marginRight: 10,
  },
  planIndexText: { fontSize: 13, fontWeight: '700', color: C.primary },
  planTitle: { fontSize: 14, fontWeight: '700', color: C.text },
  planLocCount: { fontSize: 12, color: C.muted, marginTop: 3 },
  planArrow: { fontSize: 20, color: C.muted },
  deleteBtn: { paddingHorizontal: 14, paddingVertical: 14, borderLeftWidth: 1, borderLeftColor: C.border },
  deleteBtnText: { fontSize: 13, color: C.danger, fontWeight: '700' },
  pressed: { opacity: 0.7 },
});