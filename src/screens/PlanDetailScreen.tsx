import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';
import { loadPlanById, addLocationToPlan, removeLocationFromPlan, type SavedPlan, type PlanLocation } from '../lib/plansApi';
import { searchPlaces, type AmapPoi } from '../lib/amapApi';

const C = { bg: '#FFF1F5', card: '#fff', primary: '#DB2777', text: '#1C1917', muted: '#8B6B78', border: '#FBCFE8', inputBg: '#FFF5F9' };

type Props = {
  planId: string;
  userId: string;
  onBack: () => void;
  onStartTracking: (plan: SavedPlan) => void;
};

export function PlanDetailScreen({ planId, userId, onBack, onStartTracking }: Props) {
  const [plan, setPlan] = useState<SavedPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<AmapPoi[]>([]);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);

  async function reload() {
    const { plan: p } = await loadPlanById(supabase, planId);
    setPlan(p);
  }

  useEffect(() => {
    reload().then(() => setLoading(false));
  }, []);

  async function onSearch() {
    if (!searchText.trim()) return;
    setSearching(true);
    const results = await searchPlaces(searchText);
    setSearchResults(results);
    setSearching(false);
  }

  async function onAddPoi(poi: AmapPoi) {
    if (!plan) return;
    setAdding(true);
    const { error } = await addLocationToPlan(supabase, plan.id, {
      name: poi.name,
      address: poi.address,
      lat: poi.lat,
      lng: poi.lng,
      amap_poi_id: poi.id,
      sort_order: plan.locations.length,
    });
    if (error) Alert.alert('添加失败', error.message);
    else {
      setSearchText('');
      setSearchResults([]);
      await reload();
    }
    setAdding(false);
  }

  async function onRemoveLoc(locId: string) {
    const { error } = await removeLocationFromPlan(supabase, locId);
    if (error) Alert.alert('删除失败', error.message);
    else await reload();
  }

  if (loading) return <View style={styles.center}><ActivityIndicator color={C.primary} /></View>;
  if (!plan) return <View style={styles.center}><Text style={styles.muted}>计划不存在</Text></View>;

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{plan.title}</Text>
          <Text style={styles.dateText}>📅 {plan.plan_date}</Text>
        </View>
        <Pressable
          onPress={() => onStartTracking(plan)}
          style={({ pressed }) => [styles.startBtn, pressed && styles.pressed]}
        >
          <Text style={styles.startBtnText}>开始今日路线</Text>
        </Pressable>
      </View>

      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
        {/* 计划步骤 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>📋 出游计划步骤</Text>
          {(plan.steps as string[]).map((s, i) => (
            <View key={i} style={styles.stepRow}>
              <Text style={styles.stepNum}>{i + 1}</Text>
              <Text style={styles.stepText}>{s}</Text>
            </View>
          ))}
        </View>

        {/* 地点列表 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>📍 计划地点（{plan.locations.length} 个）</Text>
          {plan.locations.length === 0 && (
            <Text style={styles.muted}>还没有添加地点，在下方搜索高德地图上的地点并添加。</Text>
          )}
          {plan.locations.map((loc, idx) => (
            <View key={loc.id} style={styles.locRow}>
              <View style={styles.locIndex}><Text style={styles.locIndexText}>{idx + 1}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.locName}>{loc.name}</Text>
                <Text style={styles.locAddr} numberOfLines={1}>{loc.address}</Text>
              </View>
              <Pressable onPress={() => onRemoveLoc(loc.id)} style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}>
                <Text style={styles.removeBtnText}>移除</Text>
              </Pressable>
            </View>
          ))}
        </View>

        {/* 搜索地点 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🔍 搜索并添加地点</Text>
          <View style={styles.searchRow}>
            <TextInput
              style={styles.searchInput}
              placeholder="搜索地名，如「南山公园」"
              placeholderTextColor={C.muted}
              value={searchText}
              onChangeText={setSearchText}
              onSubmitEditing={onSearch}
              returnKeyType="search"
            />
            <Pressable onPress={onSearch} disabled={searching} style={({ pressed }) => [styles.searchBtn, pressed && styles.pressed]}>
              {searching ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.searchBtnText}>搜索</Text>}
            </Pressable>
          </View>
          {searchResults.map((poi) => (
            <Pressable key={poi.id} onPress={() => onAddPoi(poi)} disabled={adding} style={({ pressed }) => [styles.poiRow, pressed && styles.pressed]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.poiName}>{poi.name}</Text>
                <Text style={styles.poiAddr} numberOfLines={1}>{poi.address}</Text>
              </View>
              <Text style={styles.addText}>＋ 添加</Text>
            </Pressable>
          ))}
          {searchResults.length === 0 && searchText.length > 0 && !searching && (
            <Text style={styles.muted}>没有找到相关地点，换个关键词试试。</Text>
          )}
        </View>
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
  title: { fontSize: 16, fontWeight: '700', color: C.text },
  dateText: { fontSize: 12, color: C.muted, marginTop: 2 },
  startBtn: { backgroundColor: C.primary, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  startBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  section: { margin: 16, marginTop: 0, backgroundColor: C.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.border },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: C.text, marginBottom: 12 },
  stepRow: { flexDirection: 'row', marginBottom: 10 },
  stepNum: { width: 22, fontSize: 13, fontWeight: '800', color: C.primary },
  stepText: { flex: 1, fontSize: 14, lineHeight: 20, color: C.text },
  locRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 10 },
  locIndex: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  locIndexText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  locName: { fontSize: 14, fontWeight: '600', color: C.text },
  locAddr: { fontSize: 12, color: C.muted, marginTop: 2 },
  removeBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  removeBtnText: { fontSize: 12, color: '#DC2626' },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  searchInput: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: C.text, backgroundColor: C.inputBg },
  searchBtn: { backgroundColor: C.primary, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  searchBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  poiRow: { flexDirection: 'row', alignItems: 'center', padding: 10, backgroundColor: C.inputBg, borderRadius: 10, marginBottom: 8 },
  poiName: { fontSize: 14, fontWeight: '600', color: C.text },
  poiAddr: { fontSize: 12, color: C.muted, marginTop: 2 },
  addText: { fontSize: 13, color: C.primary, fontWeight: '700', paddingLeft: 8 },
  muted: { fontSize: 13, color: C.muted, lineHeight: 20 },
  pressed: { opacity: 0.85 },
});
