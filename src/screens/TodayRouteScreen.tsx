import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import WebView from 'react-native-webview';
import { supabase } from '../lib/supabase';
import { type SavedPlan } from '../lib/plansApi';
import { loadTodayCheckins, createCheckin, alreadyCheckedIn, type Checkin } from '../lib/checkinApi';
import { reverseGeocode, buildMapHtml } from '../lib/amapApi';
import { saveTodayPlanLocations, startBackgroundLocation, stopBackgroundLocation, consumePendingCheckins, getCurrentPosition } from '../lib/locationTask';
import { triggerMatching } from '../lib/matchApi';

const C = { bg: '#FFF1F5', card: '#fff', primary: '#DB2777', text: '#1C1917', muted: '#8B6B78', border: '#FBCFE8', inputBg: '#FFF5F9' };

type Props = {
  plan: SavedPlan;
  userId: string;
  onBack: () => void;
  onGoMatches: () => void;
};

export function TodayRouteScreen({ plan, userId, onBack, onGoMatches }: Props) {
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [loading, setLoading] = useState(true);
  const [tracking, setTracking] = useState(false);
  const [mapHtml, setMapHtml] = useState('');
  const [finishing, setFinishing] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  const reload = useCallback(async () => {
    const { checkins: list } = await loadTodayCheckins(supabase, userId);
    setCheckins(list);
    updateMap(list);
  }, [userId]);

  function updateMap(list: Checkin[]) {
    const html = buildMapHtml({
      checkins: list.map((c) => ({ lat: c.lat, lng: c.lng, name: c.place_name, type: c.checkin_type })),
      planLocations: plan.locations.map((l) => ({ lat: l.lat, lng: l.lng, name: l.name })),
    });
    setMapHtml(html);
  }

  useEffect(() => {
    reload().then(() => setLoading(false));
  }, [reload]);

  async function startTracking() {
    await saveTodayPlanLocations(
      plan.locations.map((l) => ({ lat: l.lat, lng: l.lng, name: l.name, address: l.address || '', id: l.id })),
    );
    const ok = await startBackgroundLocation();
    if (!ok) {
      Alert.alert('需要定位权限', '请在系统设置中允许「一个人的周末」在后台使用定位。');
      return;
    }
    setTracking(true);
    // 每分钟消费一次待处理打卡
    pollRef.current = setInterval(async () => {
      const pending = await consumePendingCheckins();
      for (const p of pending) {
        const { checkins: cur } = await loadTodayCheckins(supabase, userId);
        if (alreadyCheckedIn(cur, p.lat, p.lng)) continue;
        let name = p.place_name;
        let address = p.address;
        if (!address) {
          const geo = await reverseGeocode(p.lat, p.lng);
          name = p.checkin_type === 'auto' ? geo.name : name;
          address = geo.address;
        }
        await createCheckin(supabase, {
          user_id: userId,
          plan_id: plan.id,
          plan_location_id: p.plan_location_id ?? null,
          place_name: name,
          address,
          lat: p.lat,
          lng: p.lng,
          checkin_type: p.checkin_type,
        });
        await reload();
      }
    }, 60_000);
  }

  async function stopTracking() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    await stopBackgroundLocation();
    setTracking(false);
  }

  async function manualCheckin() {
    const pos = await getCurrentPosition();
    if (!pos) { Alert.alert('获取位置失败', '请确认已允许定位权限。'); return; }
    const { checkins: cur } = await loadTodayCheckins(supabase, userId);
    if (alreadyCheckedIn(cur, pos.lat, pos.lng)) {
      Alert.alert('重复打卡', '你在此地附近已打过卡了。'); return;
    }
    const geo = await reverseGeocode(pos.lat, pos.lng);
    await createCheckin(supabase, { user_id: userId, plan_id: plan.id, place_name: geo.name, address: geo.address, lat: pos.lat, lng: pos.lng, checkin_type: 'manual' });
    await reload();
  }

  async function finishDay() {
    setFinishing(true);
    await stopTracking();
    await triggerMatching(supabase, userId, today);
    setFinishing(false);
    Alert.alert('今日完成 🌸', '路线已保存，正在为你匹配今天去过相同地方的人～', [
      { text: '查看匹配', onPress: onGoMatches },
      { text: '留在这里', style: 'cancel' },
    ]);
  }

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  const checkedLocIds = new Set(checkins.map((c) => c.plan_location_id).filter(Boolean));

  if (loading) return <View style={styles.center}><ActivityIndicator color={C.primary} /></View>;

  return (
    <View style={styles.root}>
      {/* 顶部栏 */}
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{plan.title}</Text>
          <Text style={styles.dateText}>📅 {plan.plan_date}  · 已打卡 {checkins.length} 处</Text>
        </View>
      </View>

      {/* 地图 */}
      {mapHtml ? (
        <View style={styles.mapWrap}>
          <WebView source={{ html: mapHtml }} style={styles.map} scrollEnabled={false} />
        </View>
      ) : (
        <View style={[styles.mapWrap, styles.center]}>
          <Text style={styles.muted}>打卡后地图将显示路线</Text>
        </View>
      )}

      {/* 操作栏 */}
      <View style={styles.actionBar}>
        {!tracking ? (
          <Pressable onPress={startTracking} style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
            <Text style={styles.primaryBtnText}>📍 开始自动追踪</Text>
          </Pressable>
        ) : (
          <Pressable onPress={stopTracking} style={({ pressed }) => [styles.outlineBtn, pressed && styles.pressed]}>
            <Text style={styles.outlineBtnText}>⏸ 暂停追踪</Text>
          </Pressable>
        )}
        <Pressable onPress={manualCheckin} style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
          <Text style={styles.secondaryBtnText}>✋ 手动打卡</Text>
        </Pressable>
        <Pressable onPress={finishDay} disabled={finishing} style={({ pressed }) => [styles.finishBtn, pressed && styles.pressed]}>
          {finishing ? <ActivityIndicator color={C.primary} /> : <Text style={styles.finishBtnText}>完成今天 · 开始匹配 ✨</Text>}
        </Pressable>
      </View>

      {/* 打卡列表 */}
      <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 24 }}>
        <Text style={styles.listTitle}>今日计划地点</Text>
        {plan.locations.map((loc, idx) => {
          const done = checkedLocIds.has(loc.id);
          return (
            <View key={loc.id} style={[styles.locRow, done && styles.locRowDone]}>
              <View style={[styles.locDot, done && styles.locDotDone]}>
                <Text style={styles.locDotText}>{done ? '✓' : idx + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.locName, done && styles.locNameDone]}>{loc.name}</Text>
                <Text style={styles.locAddr} numberOfLines={1}>{loc.address}</Text>
              </View>
              {done && <Text style={styles.doneTag}>已打卡</Text>}
            </View>
          );
        })}

        {checkins.filter((c) => !c.plan_location_id).length > 0 && (
          <>
            <Text style={[styles.listTitle, { marginTop: 16 }]}>额外打卡</Text>
            {checkins.filter((c) => !c.plan_location_id).map((c) => (
              <View key={c.id} style={styles.extraRow}>
                <Text style={styles.extraIcon}>{c.checkin_type === 'auto' ? '⏱' : '✋'}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.locName}>{c.place_name}</Text>
                  <Text style={styles.locAddr}>{new Date(c.checked_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</Text>
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 12, gap: 8 },
  backBtn: { paddingRight: 8, paddingVertical: 4 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  title: { fontSize: 15, fontWeight: '700', color: C.text },
  dateText: { fontSize: 12, color: C.muted, marginTop: 2 },
  mapWrap: { height: 220, marginHorizontal: 16, borderRadius: 16, overflow: 'hidden', backgroundColor: '#f0f0f0', marginBottom: 12 },
  map: { flex: 1 },
  actionBar: { flexDirection: 'row', paddingHorizontal: 16, gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  primaryBtn: { flex: 1, backgroundColor: C.primary, paddingVertical: 11, borderRadius: 12, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  outlineBtn: { flex: 1, borderWidth: 2, borderColor: C.primary, paddingVertical: 11, borderRadius: 12, alignItems: 'center' },
  outlineBtnText: { color: C.primary, fontWeight: '700', fontSize: 13 },
  secondaryBtn: { flex: 1, backgroundColor: C.inputBg, borderWidth: 1, borderColor: C.border, paddingVertical: 11, borderRadius: 12, alignItems: 'center' },
  secondaryBtnText: { color: C.text, fontWeight: '600', fontSize: 13 },
  finishBtn: { width: '100%', borderWidth: 2, borderColor: C.primary, paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  finishBtnText: { color: C.primary, fontWeight: '700', fontSize: 14 },
  list: { flex: 1, paddingHorizontal: 16 },
  listTitle: { fontSize: 13, fontWeight: '700', color: C.muted, marginBottom: 10 },
  locRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: C.border, gap: 10 },
  locRowDone: { borderColor: '#86EFAC', backgroundColor: '#F0FDF4' },
  locDot: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#E5E7EB', alignItems: 'center', justifyContent: 'center' },
  locDotDone: { backgroundColor: '#22C55E' },
  locDotText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  locName: { fontSize: 14, fontWeight: '600', color: C.text },
  locNameDone: { color: '#15803D' },
  locAddr: { fontSize: 12, color: C.muted, marginTop: 2 },
  doneTag: { fontSize: 11, color: '#22C55E', fontWeight: '700', backgroundColor: '#DCFCE7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  extraRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: C.border, gap: 10 },
  extraIcon: { fontSize: 18 },
  muted: { fontSize: 13, color: C.muted },
  pressed: { opacity: 0.85 },
});
