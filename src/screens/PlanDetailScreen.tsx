import { invalidateHubCache } from '../lib/hubCache';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  InteractionManager,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  StyleProp,
  TextInput,
  TextStyle,
  View,
} from "react-native";
import { Text } from "../components/Paper";
import { supabase } from '../lib/supabase';
import { getLocalDay } from '../lib/localDay';
import { SHOW_DEBUG_UI } from '../lib/debugUi';
import { loadPlanById, addLocationToPlan, removeLocationFromPlan, type SavedPlan, type PlanLocation } from '../lib/plansApi';
import { searchNearby, searchPlaces, type AmapPoi } from '../lib/amapApi';
import { getCurrentPosition, onLocationChange } from '../lib/locationTask';
import { loadTodayCheckins } from '../lib/checkinApi';
import { getStaleTodayCheckinsForCalendarDay } from '../lib/hubCache';
import { DebugLogModal } from '../components/DebugLogModal';
import { logDebug } from '../lib/debugLog';
import { C } from '../lib/theme';

const POI_CATEGORIES = [
  { label: '咖啡厅', types: '050500', icon: '☕', keywords: ['咖啡', '咖啡厅'] },
  { label: '公园', types: '110101', icon: '🌳', keywords: ['公园', '绿地', '河边', '林荫', '步行', '散步', '自然', '高地'] },
  { label: '书店', types: '140700', icon: '📚', keywords: ['书店', '图书馆', '书'] },
  { label: '美术馆', types: '140200', icon: '🎨', keywords: ['美术馆', '展馆', '展厅', '看展', '城市展'] },
  { label: '餐饮', types: '050000', icon: '🍜', keywords: ['吃饭', '用餐', '吃', '餐', '烤鱼', '火锅', '拉面', '轻食', '外卖', '堂食', '便利店'] },
  { label: '景点', types: '110000', icon: '🏛️', keywords: ['景点', '景', '地标', '街区'] },
  { label: '电影院', types: '080601', icon: '🎬', keywords: ['电影', '影院'] },
  { label: '商场', types: '060100', icon: '🛍️', keywords: ['商场', '购物', '超市', '菜市场'] },
  { label: '运动', types: '080000', icon: '⚽', keywords: ['运动', '爬山', '登山', '跑步', '骑行', '共享单车'] },
];

/** 从计划步骤文本中提取命中的类目 */
function pickCategoriesFromSteps(steps: string[]): typeof POI_CATEGORIES {
  const text = steps.join(' ');
  const hit = POI_CATEGORIES.filter((c) => c.keywords.some((k) => text.includes(k)));
  return hit.length > 0 ? hit : POI_CATEGORIES;
}

/** 把步骤文本中的命中关键词包装成高亮段 */
function renderStepWithHighlight(text: string, keywordSet: Set<string>, baseStyle: StyleProp<TextStyle>, hlStyle: StyleProp<TextStyle>) {
  if (keywordSet.size === 0) return <Text style={baseStyle}>{text}</Text>;
  const keywords = [...keywordSet].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  const parts = text.split(pattern);
  return (
    <Text style={baseStyle}>
      {parts.map((part, i) => (keywordSet.has(part) ? <Text key={i} style={hlStyle}>{part}</Text> : part))}
    </Text>
  );
}

type Props = {
  planId: string;
  userId: string;
  onBack: () => void;
  onStartTracking: (plan: SavedPlan) => void;
  /** 从 Hub 传入的缓存 plan，有则立即渲染（0 RTT），后台静默刷新 */
  initialPlan?: SavedPlan;
};

export function PlanDetailScreen({ planId, userId, onBack, onStartTracking, initialPlan }: Props) {
  const [plan, setPlan] = useState<SavedPlan | null>(initialPlan ?? null);
  const [loading, setLoading] = useState(!initialPlan);
  const [nearbyPois, setNearbyPois] = useState<AmapPoi[]>([]);
  const [loadingNearby, setLoadingNearby] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(true);
  const [checkedLocIds, setCheckedLocIds] = useState<Set<string>>(new Set());
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchResults, setSearchResults] = useState<AmapPoi[]>([]);
  const [searching, setSearching] = useState(false);
  const [manualAdding, setManualAdding] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const nearbyReqIdRef = useRef(0);
  const searchReqIdRef = useRef(0);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const matchedCategoryTypes = plan
    ? new Set(pickCategoriesFromSteps(plan.steps).map((c) => c.types))
    : new Set<string>();
  const highlightSet = new Set<string>(
    POI_CATEGORIES.filter((c) => matchedCategoryTypes.has(c.types)).flatMap((c) => c.keywords),
  );
  const allChecked = !!plan && plan.locations.length > 0 && plan.locations.every((l) => checkedLocIds.has(l.id));

  async function reload() {
    // 并行加载 plan + checkins，省 1 个 RTT
    const [planRes, checkinRes] = await Promise.all([
      loadPlanById(supabase, planId),
      loadTodayCheckins(supabase, userId),
    ]);
    if (planRes.plan) setPlan(planRes.plan);
    setCheckedLocIds(new Set(checkinRes.checkins.map((c) => c.plan_location_id).filter((id): id is string => id != null)));
  }

  /**
   * @param force 用户主动点"重试定位"时传 true，跳过 5 分钟缓存重新跑赛跑
   */
  async function fetchPos(force = false) {
    logDebug('plan:fetchPos:start', { force });
    setLocating(true);
    if (force) setUserPos(null);
    const pos = await getCurrentPosition({ forceRefresh: force });
    logDebug('plan:fetchPos:done', pos ? { lat: pos.lat.toFixed(5), lng: pos.lng.toFixed(5) } : 'null');
    if (pos) setUserPos(pos);
    setLocating(false);
  }

  useEffect(() => {
    // 把重请求延后到页面过渡结束后，减少“点进来卡一下”的主线程抢占。
    const task = InteractionManager.runAfterInteractions(() => {
      if (initialPlan) {
        // 有缓存：立即渲染，后台静默刷新 + 加载 checkins
        reload().catch(() => {});
        // 顺便从 hubCache 拿今日 checkins 填充 checkedLocIds（0 RTT）
        const today = getLocalDay();
        const staleCheckins = getStaleTodayCheckinsForCalendarDay(userId, today);
        if (staleCheckins) {
          setCheckedLocIds(new Set(staleCheckins.map((c) => c.plan_location_id).filter((id): id is string => id != null)));
        }
      } else {
        // 无缓存：走网络加载
        (async () => {
          await reload();
          setLoading(false);
        })();
      }
      // 位置仅由用户点击定位按钮时请求。
    });

    // 跨城检测：后台静默校验如果发现城市变了，自动刷新坐标 + 清除已加载的 POI
    // 上层 effect（监听 userPos）会自动重新加载附近 POI
    const off = onLocationChange((p) => {
      logDebug('plan:loc:city-changed', { city: p.city });
      setUserPos({ lat: p.lat, lng: p.lng });
      setNearbyPois([]);
      setActiveCategory(null);
    });
    return () => {
      task.cancel();
      off();
    };
  }, []);

  async function loadNearby(types: string) {
    if (!userPos) {
      logDebug('plan:loadNearby:no-pos');
      Alert.alert('定位中', '正在获取你的位置，请稍等几秒再试。');
      return;
    }
    logDebug('plan:loadNearby:start', { types, lat: userPos.lat.toFixed(5), lng: userPos.lng.toFixed(5) });
    setActiveCategory(types);
    setLoadingNearby(true);
    setNearbyError(null);
    const rid = ++nearbyReqIdRef.current;
    const { pois, errorMsg } = await searchNearby(userPos.lat, userPos.lng, types, 10000, 10);
    // 丢弃旧请求结果：用户快速切换类型时，只接受最后一次点击对应的返回
    if (rid !== nearbyReqIdRef.current) return;
    logDebug('plan:loadNearby:done', { types, count: pois.length, err: errorMsg || null });
    setNearbyPois(pois);
    setNearbyError(errorMsg || null);
    setLoadingNearby(false);
  }

  // 定位一好，自动加载"命中类别"的第一项（用户打开页面通常就想看推荐的）
  useEffect(() => {
    if (!userPos || !plan || activeCategory) return;
    const hits = pickCategoriesFromSteps(plan.steps);
    const firstHit = hits[0];
    if (firstHit) {
      logDebug('plan:autoLoad', { types: firstHit.types, label: firstHit.label });
      loadNearby(firstHit.types);
    }
  }, [userPos, plan?.id]);

  async function onAddPoi(poi: AmapPoi) {
    if (!plan) return;
    const alreadyAdded = plan.locations.some((l) => l.amap_poi_id === poi.id);
    if (alreadyAdded) {
      Alert.alert('已添加', '这个地点已在计划中了');
      return;
    }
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
    else { invalidateHubCache(); await reload(); }
    setAdding(false);
  }

  async function onRemoveLoc(locId: string) {
    const { error } = await removeLocationFromPlan(supabase, locId);
    if (error) Alert.alert('删除失败', error.message);
    else { invalidateHubCache(); await reload(); }
  }

  async function onSearchPlace(rawKeyword?: string) {
    const keyword = (rawKeyword ?? searchKeyword).trim();
    if (!keyword) return;
    const rid = ++searchReqIdRef.current;
    setSearching(true);
    setSearchResults([]);
    setSearchError(null);
    const { pois, errorMsg } = await searchPlaces(keyword);
    // 只更新最后一次检索，避免“先搜 A 再搜 B，A 的慢返回把 B 覆盖”
    if (rid !== searchReqIdRef.current) return;
    setSearchResults(pois);
    setSearchError(errorMsg || (pois.length === 0 ? '没有找到匹配的地点，换个关键词试试' : null));
    setSearching(false);
  }

  // 输入防抖：减少每个字符都触发一次高德搜索导致的掉帧。
  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    const q = searchKeyword.trim();
    if (!q) {
      searchReqIdRef.current += 1; // 让尚未返回的旧请求自动失效
      setSearchResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }
    // 至少两个字再自动搜，避免单字噪音请求
    if (q.length < 2) return;
    searchDebounceRef.current = setTimeout(() => {
      onSearchPlace(q);
    }, 280);
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [searchKeyword]);

  async function onAddSearchResult(poi: AmapPoi) {
    if (!plan) return;
    if (plan.locations.some((l) => l.amap_poi_id === poi.id)) {
      Alert.alert('已添加', '这个地点已在计划中了');
      return;
    }
    setManualAdding(true);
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
      invalidateHubCache();
      setSearchKeyword('');
      setSearchResults([]);
      await reload();
    }
    setManualAdding(false);
  }

  function distKm(poi: AmapPoi): string {
    if (!userPos) return '';
    const R = 6371;
    const dLat = ((poi.lat - userPos.lat) * Math.PI) / 180;
    const dLng = ((poi.lng - userPos.lng) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((userPos.lat * Math.PI) / 180) * Math.cos((poi.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    const km = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return km < 1 ? `${Math.round(km * 1000)}m` : `${km.toFixed(1)}km`;
  }

  // 故意不再用 `if (loading) return <ActivityIndicator/>` 整页拦截 ——
  // 那种全屏转圈是体感"卡"的主因。无 plan 时只渲染顶栏 + 一行小提示，
  // 等首次 reload() 回来后真正内容自动填上。
  if (!plan) {
    return (
      <View style={styles.root}>
        <View style={styles.topBar}>
          <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <Text style={styles.backText}>‹ 返回</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>路线计划</Text>
          </View>
        </View>
        <View style={[styles.center, { paddingHorizontal: 24 }]}>
          {loading ? (
            <ActivityIndicator color={C.primary} />
          ) : (
            <Text style={styles.muted}>这条计划暂时找不到，可能已经被删除。</Text>
          )}
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{plan.title}</Text>
          <Text style={styles.dateText}>📅 {plan.plan_date}</Text>
        </View>
        {SHOW_DEBUG_UI ? (
          <Pressable
            onPress={() => setDebugOpen(true)}
            hitSlop={10}
            style={({ pressed }) => [styles.debugBtn, pressed && styles.pressed]}
          >
            <Text style={styles.debugBtnText}>🐞</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => onStartTracking(plan)}
          style={({ pressed }) => [styles.startBtn, pressed && styles.pressed, plan.locations.length === 0 && styles.startBtnDisabled]}
          disabled={plan.locations.length === 0}
        >
          <Text style={styles.startBtnText}>{allChecked ? '📍 去过的地方' : '开始今日路线'}</Text>
        </Pressable>
      </View>

      {SHOW_DEBUG_UI ? <DebugLogModal visible={debugOpen} onClose={() => setDebugOpen(false)} /> : null}

      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
        {/* 计划步骤 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>📋 出游计划步骤</Text>
          {plan.steps.map((s, i) => (
            <View key={i} style={styles.stepRow}>
              <Text style={styles.stepNum}>{i + 1}</Text>
              {renderStepWithHighlight(s, highlightSet, styles.stepText, styles.stepHighlight)}
            </View>
          ))}
        </View>

        {/* 已选地点 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>📍 计划地点（{plan.locations.length} 个）</Text>
          {plan.locations.length === 0 && (
            <Text style={styles.muted}>还没有添加地点，在下方选择感兴趣的类型，系统会自动推荐你附近 10 公里内的地点。</Text>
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

        {/* 搜索添加地点 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🔍 搜索添加地点</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={[styles.manualInput, { flex: 1 }]}
              placeholder="输入地点名称，如：星巴克"
              placeholderTextColor={C.muted}
              value={searchKeyword}
              onChangeText={setSearchKeyword}
              onSubmitEditing={() => onSearchPlace()}
              returnKeyType="search"
            />
            <Pressable
              onPress={() => onSearchPlace()}
              disabled={searching}
              style={({ pressed }) => [styles.searchBtn, pressed && styles.pressed]}
            >
              {searching
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={styles.searchBtnText}>搜索</Text>}
            </Pressable>
          </View>
          {searchError && (
            <Text style={styles.errorText}>⚠️ {searchError}</Text>
          )}
          {searchResults.map((poi) => {
            const alreadyAdded = plan.locations.some((l) => l.amap_poi_id === poi.id);
            return (
              <Pressable
                key={poi.id}
                onPress={() => !alreadyAdded && onAddSearchResult(poi)}
                disabled={manualAdding || alreadyAdded}
                style={({ pressed }) => [
                  styles.poiRow,
                  { marginTop: 8 },
                  pressed && !alreadyAdded && styles.pressed,
                  alreadyAdded && styles.poiRowAdded,
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.poiName}>{poi.name}</Text>
                  <Text style={styles.poiAddr} numberOfLines={1}>{poi.address}</Text>
                </View>
                {alreadyAdded
                  ? <Text style={styles.addedText}>✓ 已添加</Text>
                  : <Text style={styles.addText}>＋ 添加</Text>}
              </Pressable>
            );
          })}
        </View>

        {/* 附近推荐 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🗺️ 附近 10 公里推荐</Text>

          {/* 类别按钮：不等定位就先显示，让用户先看到能选什么 */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoryScroll} contentContainerStyle={styles.categoryContent}>
            {POI_CATEGORIES.map((cat) => {
              const isHit = matchedCategoryTypes.has(cat.types);
              const isActive = activeCategory === cat.types;
              const disabled = !userPos;
              return (
                <Pressable
                  key={cat.types}
                  onPress={() => loadNearby(cat.types)}
                  disabled={disabled}
                  style={[
                    styles.categoryChip,
                    isHit && styles.categoryChipHit,
                    isActive && styles.categoryChipActive,
                    disabled && styles.categoryChipDisabled,
                  ]}
                >
                  <Text style={[
                    styles.categoryChipText,
                    isHit && styles.categoryChipTextHit,
                    isActive && styles.categoryChipTextActive,
                  ]}>
                    {cat.icon} {cat.label}
                  </Text>
                  {isHit && !isActive && (
                    <View style={styles.hitDot} />
                  )}
                </Pressable>
              );
            })}
          </ScrollView>

          {/* 定位状态提示 */}
          {!userPos && locating && (
            <Text style={styles.muted}>📡 正在获取你的位置...</Text>
          )}
          {!userPos && !locating && (
            <View>
              <Text style={styles.muted}>📍 定位失败，请点击重试。</Text>
              <Pressable onPress={() => fetchPos(true)} style={({ pressed }) => [styles.retryBtn, { marginTop: 8 }, pressed && styles.pressed]}>
                <Text style={styles.retryBtnText}>🔄 重试定位</Text>
              </Pressable>
            </View>
          )}

          {/* POI 列表 */}
          {userPos && loadingNearby && <ActivityIndicator color={C.primary} style={{ marginVertical: 12 }} />}
          {userPos && !loadingNearby && nearbyError && (
            <Text style={styles.errorText}>⚠️ {nearbyError}</Text>
          )}
          {userPos && !loadingNearby && !nearbyError && nearbyPois.length === 0 && activeCategory && (
            <Text style={[styles.muted, { marginTop: 8 }]}>附近 10 公里内暂无此类地点</Text>
          )}
          {userPos && !loadingNearby && nearbyPois.map((poi) => {
            const alreadyAdded = plan.locations.some((l) => l.amap_poi_id === poi.id);
            return (
              <Pressable
                key={poi.id}
                onPress={() => !alreadyAdded && onAddPoi(poi)}
                disabled={adding || alreadyAdded}
                style={({ pressed }) => [styles.poiRow, pressed && !alreadyAdded && styles.pressed, alreadyAdded && styles.poiRowAdded]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.poiName}>{poi.name}</Text>
                  <Text style={styles.poiAddr} numberOfLines={1}>{poi.address}</Text>
                </View>
                <View style={styles.poiRight}>
                  <Text style={styles.distText}>{distKm(poi)}</Text>
                  {alreadyAdded ? (
                    <Text style={styles.addedText}>✓ 已添加</Text>
                  ) : (
                    <Text style={styles.addText}>＋ 添加</Text>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "transparent" },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 12, gap: 8 },
  backBtn: { paddingRight: 8, paddingVertical: 4 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  debugBtn: { width: 36, height: 36, borderRadius: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: C.inputBg, borderWidth: 1, borderColor: C.border },
  debugBtnText: { fontSize: 16 },
  title: { fontSize: 16, fontWeight: '700', color: C.text },
  dateText: { fontSize: 12, color: C.muted, marginTop: 2 },
  startBtn: { backgroundColor: C.primary, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  startBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  startBtnDisabled: { opacity: 0.4 },
  section: { margin: 16, marginTop: 0, backgroundColor: C.card, borderRadius: 3, padding: 16, borderWidth: 1, borderColor: C.border },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: C.text, marginBottom: 12 },
  stepRow: { flexDirection: 'row', marginBottom: 10 },
  stepNum: { width: 22, fontSize: 13, fontWeight: '800', color: C.primary },
  stepText: { flex: 1, fontSize: 14, lineHeight: 20, color: C.text },
  stepHighlight: { fontWeight: '800', color: C.primary, backgroundColor: C.primaryLight },
  locRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 10 },
  locIndex: { width: 28, height: 28, borderRadius: 3, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  locIndexText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  locName: { fontSize: 14, fontWeight: '600', color: C.text },
  locAddr: { fontSize: 12, color: C.muted, marginTop: 2 },
  removeBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  removeBtnText: { fontSize: 12, color: C.danger },
  categoryScroll: { marginBottom: 12 },
  categoryContent: { gap: 8 },
  categoryChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 3, backgroundColor: C.inputBg, borderWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'center', gap: 4 },
  categoryChipHit: { backgroundColor: C.primaryLight, borderColor: C.primary, borderWidth: 1.5 },
  categoryChipActive: { backgroundColor: C.primary, borderColor: C.primary },
  categoryChipDisabled: { opacity: 0.5 },
  categoryChipText: { fontSize: 13, fontWeight: '600', color: C.text },
  categoryChipTextHit: { color: C.primary, fontWeight: '700' },
  categoryChipTextActive: { color: '#fff' },
  hitDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.primary },
  poiRow: { flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: C.inputBg, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: C.border },
  poiRowAdded: { borderColor: C.successBorder, backgroundColor: C.successBg },
  poiName: { fontSize: 14, fontWeight: '600', color: C.text },
  poiAddr: { fontSize: 12, color: C.muted, marginTop: 2 },
  poiRight: { alignItems: 'flex-end', paddingLeft: 8, gap: 2 },
  distText: { fontSize: 11, color: C.muted },
  addText: { fontSize: 13, color: C.primary, fontWeight: '700' },
  addedText: { fontSize: 12, color: C.success, fontWeight: '700' },
  manualInput: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, color: C.text, backgroundColor: C.inputBg },
  errorText: { marginTop: 10, padding: 10, borderRadius: 8, backgroundColor: C.dangerBg, color: C.dangerText, fontSize: 13, lineHeight: 19, borderWidth: 1, borderColor: C.dangerBorder },
  searchBtn: { backgroundColor: C.primary, paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center', alignItems: 'center', minWidth: 60 },
  searchBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  muted: { fontSize: 13, color: C.muted, lineHeight: 20 },
  pressed: { opacity: 0.85 },
  retryBtn: { marginTop: 10, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: C.primary },
  retryBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },
});
