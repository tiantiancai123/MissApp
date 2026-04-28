import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import WebView from 'react-native-webview';
import { supabase } from '../lib/supabase';
import { type SavedPlan } from '../lib/plansApi';
import { loadTodayCheckins, createCheckin, alreadyCheckedIn, distanceMeters, type Checkin } from '../lib/checkinApi';
import { reverseGeocode, buildMapHtml } from '../lib/amapApi';
import { saveTodayPlanLocations, startBackgroundLocation, stopBackgroundLocation, consumePendingCheckins, getCurrentPosition } from '../lib/locationTask';
import { triggerMatching } from '../lib/matchApi';
import { loadProfile, type Profile } from '../lib/profileApi';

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
  const [lastAutoName, setLastAutoName] = useState<string | null>(null);
  const [matchingDone, setMatchingDone] = useState(false);
  const [myProfile, setMyProfile] = useState<Profile | null>(null);
  const [matchPopup, setMatchPopup] = useState<{ others: Profile[]; placeName: string } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  const reload = useCallback(async () => {
    const { checkins: list } = await loadTodayCheckins(supabase, userId);
    setCheckins(list);
    updateMap(list);
    return list;
  }, [userId]);

  function updateMap(list: Checkin[]) {
    const doneIds = new Set(list.map((c) => c.plan_location_id).filter(Boolean));
    const html = buildMapHtml({
      checkins: list.map((c) => ({ lat: c.lat, lng: c.lng, name: c.place_name, type: c.checkin_type })),
      planLocations: plan.locations.map((l) => ({ lat: l.lat, lng: l.lng, name: l.name, done: doneIds.has(l.id) })),
    });
    setMapHtml(html);
  }

  useEffect(() => {
    reload().then(() => setLoading(false));
  }, [reload]);

  useEffect(() => {
    loadProfile(supabase, userId).then(({ profile }) => setMyProfile(profile));
  }, [userId]);

  async function consumeAndSync() {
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
      setLastAutoName(name);
      setTimeout(() => setLastAutoName(null), 4000);
    }
    await reload();
  }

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
    const prevCount = checkins.length;
    await consumeAndSync();
    pollRef.current = setInterval(consumeAndSync, 15_000);
  }

  async function stopTracking() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    await stopBackgroundLocation();
    setTracking(false);
  }

  const [manualCheckinLoading, setManualCheckinLoading] = useState(false);

  async function manualCheckin() {
    if (manualCheckinLoading) return;
    setManualCheckinLoading(true);
    try {
      const pos = await getCurrentPosition();
      if (!pos) { Alert.alert('获取位置失败', '请确认已允许定位权限。'); return; }
      const { checkins: cur } = await loadTodayCheckins(supabase, userId);
      if (alreadyCheckedIn(cur, pos.lat, pos.lng)) {
        Alert.alert('重复打卡', '你在此地附近已打过卡了。'); return;
      }

      // 判断是否在计划地点 200m 内
      const nearby = plan.locations.find(
        (l) => distanceMeters(pos.lat, pos.lng, l.lat, l.lng) < 200,
      );

      if (!nearby) {
        // 不在任何计划地点附近 → 提示用户
        Alert.alert(
          '不在目标地点附近',
          '你当前不在任何计划地点的 200 米范围内。\n\n到达目标地点后再打卡，或点击「额外打卡」记录当前位置。',
          [
            { text: '取消', style: 'cancel' },
            {
              text: '额外打卡',
              onPress: async () => {
                const geo = await reverseGeocode(pos.lat, pos.lng);
                await createCheckin(supabase, {
                  user_id: userId,
                  plan_id: plan.id,
                  plan_location_id: null,
                  place_name: '额外打卡',
                  address: geo.address || geo.name,
                  lat: pos.lat,
                  lng: pos.lng,
                  checkin_type: 'manual',
                });
                await reload();
              },
            },
          ],
        );
        return;
      }

      // 在计划地点附近 → 正常打卡
      await createCheckin(supabase, {
        user_id: userId,
        plan_id: plan.id,
        plan_location_id: nearby.id,
        place_name: nearby.name,
        address: nearby.address,
        lat: pos.lat,
        lng: pos.lng,
        checkin_type: 'manual',
      });
      await reload();
    } finally {
      setManualCheckinLoading(false);
    }
  }

  async function finishDay() {
    if (!allChecked && !matchingDone) {
      Alert.alert('还没全部打卡', '完成所有计划地点的打卡后再开启匹配吧 🌸');
      return;
    }
    setFinishing(true);
    await stopTracking();
    const dbg = await triggerMatching(supabase, userId, today);
    setMatchingDone(true);
    setFinishing(false);

    // 有新匹配：弹 "It's a Match" 浪漫弹窗
    if (dbg.newlyCreated.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles').select('*').in('id', dbg.newlyCreated);
      const placeName = checkins[0]?.place_name || '你今天去过的地方';
      setMatchPopup({ others: (profiles || []) as Profile[], placeName });
      return;
    }

    // 没有新匹配：简单提示
    if (dbg.matchedUsers === 0) {
      Alert.alert('今日完成 🌸', '还没遇到同频的人～扩大路线或多打几次卡，会更容易遇见哦！', [
        { text: '去看历史匹配', onPress: onGoMatches },
        { text: '好的', style: 'cancel' },
      ]);
    } else {
      Alert.alert('今日完成 🌸', `帮你找到 ${dbg.matchedUsers} 个去过相同地方的人～`, [
        { text: '查看匹配', onPress: onGoMatches },
        { text: '留在这里', style: 'cancel' },
      ]);
    }
  }

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  const checkedLocIds = new Set(checkins.map((c) => c.plan_location_id).filter(Boolean));
  const allChecked = plan.locations.length > 0 && plan.locations.every((loc) => checkedLocIds.has(loc.id));

  if (loading) return <View style={styles.center}><ActivityIndicator color={C.primary} /></View>;

  return (
    <View style={styles.root}>
      {/* It's a Match! 弹窗 */}
      <Modal visible={!!matchPopup} transparent animationType="fade" onRequestClose={() => setMatchPopup(null)}>
        <View style={styles.matchModalRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setMatchPopup(null)} />
          <View style={styles.matchModalCard}>
            <Text style={styles.matchModalEmoji}>💖</Text>
            <Text style={styles.matchModalTitle}>It's a Match!</Text>
            <Text style={styles.matchModalSub}>你们都去了「{matchPopup?.placeName}」</Text>

            <View style={styles.matchAvatarsRow}>
              {myProfile?.avatar_url
                ? <Image source={{ uri: myProfile.avatar_url }} style={styles.matchBigAvatar} />
                : <View style={[styles.matchBigAvatar, styles.matchBigAvatarPh]}>
                    <Text style={styles.matchBigAvatarText}>
                      {(myProfile?.user_name || '我').slice(0, 1).toUpperCase()}
                    </Text>
                  </View>}
              <Text style={styles.matchHeart}>💖</Text>
              {matchPopup?.others?.[0]?.avatar_url
                ? <Image source={{ uri: matchPopup.others[0].avatar_url }} style={styles.matchBigAvatar} />
                : <View style={[styles.matchBigAvatar, styles.matchBigAvatarPh]}>
                    <Text style={styles.matchBigAvatarText}>
                      {(matchPopup?.others?.[0]?.user_name || '?').slice(0, 1).toUpperCase()}
                    </Text>
                  </View>}
            </View>

            {(matchPopup?.others?.length || 0) > 1 && (
              <Text style={styles.matchModalExtra}>还有另外 {matchPopup!.others.length - 1} 个同频的人～</Text>
            )}

            <Pressable
              onPress={() => { setMatchPopup(null); onGoMatches(); }}
              style={({ pressed }) => [styles.matchPrimaryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.matchPrimaryBtnText}>去打招呼 💬</Text>
            </Pressable>
            <Pressable
              onPress={() => setMatchPopup(null)}
              style={({ pressed }) => [styles.matchSecondaryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.matchSecondaryBtnText}>稍后再说</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* 自动打卡弹出提示 */}
      {lastAutoName && (
        <View style={styles.toast}>
          <Text style={styles.toastText}>✅ 已自动打卡：{lastAutoName}</Text>
        </View>
      )}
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
        <Pressable
          onPress={manualCheckin}
          disabled={manualCheckinLoading}
          style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed, manualCheckinLoading && { opacity: 0.6 }]}
        >
          {manualCheckinLoading
            ? <ActivityIndicator color={C.text} size="small" />
            : <Text style={styles.secondaryBtnText}>✋ 手动打卡</Text>}
        </Pressable>
        <Pressable
          onPress={matchingDone ? onGoMatches : finishDay}
          disabled={finishing}
          style={({ pressed }) => [
            (allChecked || matchingDone) ? styles.finishBtnActive : styles.finishBtn,
            pressed && styles.pressed,
          ]}
        >
          {finishing
            ? <ActivityIndicator color={(allChecked || matchingDone) ? '#fff' : C.primary} />
            : (
              <Text style={(allChecked || matchingDone) ? styles.finishBtnActiveText : styles.finishBtnText}>
                {matchingDone
                  ? '🧑‍🤝‍🧑 匹配过的人'
                  : allChecked
                    ? '🎉 全部打卡完成，开始匹配 ✨'
                    : '完成今天 · 开始匹配 ✨'}
              </Text>
            )}
        </Pressable>
      </View>

      {/* 打卡列表 */}
      <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 24 }}>
        <Text style={styles.listTitle}>今日计划地点</Text>
        {plan.locations.map((loc, idx) => {
          const done = checkedLocIds.has(loc.id);
          const matchedCheckin = done ? checkins.find((c) => c.plan_location_id === loc.id) : null;
          return (
            <View key={loc.id} style={[styles.locRow, done && styles.locRowDone]}>
              <View style={[styles.locDot, done && styles.locDotDone]}>
                <Text style={styles.locDotText}>{done ? '✓' : idx + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.locName, done && styles.locNameDone]}>{loc.name}</Text>
                <Text style={styles.locAddr} numberOfLines={1}>{loc.address}</Text>
                {matchedCheckin && (
                  <Text style={styles.checkinTime}>
                    🕐 {new Date(matchedCheckin.checked_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 打卡
                  </Text>
                )}
              </View>
              {done && <Text style={styles.doneTag}>✅ 已打卡</Text>}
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
  finishBtn: { width: '100%', borderWidth: 2, borderColor: C.primary, paddingVertical: 12, borderRadius: 12, alignItems: 'center', opacity: 0.5 },
  finishBtnText: { color: C.primary, fontWeight: '700', fontSize: 14 },
  finishBtnActive: { width: '100%', backgroundColor: C.primary, paddingVertical: 13, borderRadius: 12, alignItems: 'center', shadowColor: C.primary, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4, elevation: 3 },
  finishBtnActiveText: { color: '#fff', fontWeight: '800', fontSize: 14 },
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
  checkinTime: { fontSize: 11, color: '#22C55E', marginTop: 2 },
  toast: { position: 'absolute', top: 60, left: 16, right: 16, zIndex: 100, backgroundColor: '#22C55E', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15, shadowRadius: 4, elevation: 5 },
  toastText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  muted: { fontSize: 13, color: C.muted },
  pressed: { opacity: 0.85 },

  matchModalRoot: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  matchModalCard: { backgroundColor: '#fff', borderRadius: 24, padding: 28, width: '100%', maxWidth: 360, alignItems: 'center', borderWidth: 2, borderColor: '#FBCFE8' },
  matchModalEmoji: { fontSize: 52, marginBottom: 8 },
  matchModalTitle: { fontSize: 26, fontWeight: '800', color: C.primary, letterSpacing: 0.5 },
  matchModalSub: { fontSize: 14, color: C.muted, marginTop: 8, textAlign: 'center' },
  matchAvatarsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22, marginBottom: 14 },
  matchBigAvatar: { width: 76, height: 76, borderRadius: 38, borderWidth: 3, borderColor: '#FBCFE8' },
  matchBigAvatarPh: { backgroundColor: '#FBCFE8', alignItems: 'center', justifyContent: 'center' },
  matchBigAvatarText: { fontSize: 32, fontWeight: '700', color: C.primary },
  matchHeart: { fontSize: 24 },
  matchModalExtra: { fontSize: 13, color: C.primary, marginBottom: 14 },
  matchPrimaryBtn: { backgroundColor: C.primary, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 32, marginTop: 8, alignSelf: 'stretch', alignItems: 'center' },
  matchPrimaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  matchSecondaryBtn: { paddingVertical: 10, marginTop: 4 },
  matchSecondaryBtnText: { color: C.muted, fontSize: 14, fontWeight: '600' },
});
