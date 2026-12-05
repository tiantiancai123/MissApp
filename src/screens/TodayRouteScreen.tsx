import { protectedImageUri } from '../lib/protectedImages';
import { requestPhotoPermission } from '../privacy/permissions';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  InteractionManager,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Text } from "../components/Paper";
import { Image } from '../components/CachedImage';
import WebView from 'react-native-webview';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../lib/supabase';
import { type SavedPlan } from '../lib/plansApi';
import { loadTodayCheckins, createCheckin, deleteCheckin, alreadyCheckedIn, distanceMeters, type Checkin } from '../lib/checkinApi';
import { reverseGeocode, buildMapHtml } from '../lib/amapApi';
import {
  saveTodayPlanLocations, startBackgroundLocation, stopBackgroundLocation,
  readPendingCheckins, removePendingCheckin, getCurrentPosition,
} from '../lib/locationTask';
import { triggerMatching } from '../lib/matchApi';
import { loadProfile, type Profile } from '../lib/profileApi';
import { createPostWithImages, POST_IMAGES_BUCKET, type PostVisibility } from '../lib/footprintsApi';
import { logDebug } from '../lib/debugLog';
import { getStaleTodayCheckinsForCalendarDay, upsertStaleHubTodayCheckins } from '../lib/hubCache';
import { getLocalDay, getLocalDayRange } from '../lib/localDay';
import { captureException } from '../lib/monitoring';
import { DayShareCardModal } from '../components/DayShareCardModal';
import { C } from '../lib/theme';

/** 抽出给首屏 hydrate 与 updateMap 复用（避免 hydrate 时再建一套 map 拼装逻辑分叉） */
function buildRouteMapHtml(p: SavedPlan, list: Checkin[]): string {
  const doneIds = new Set(list.map((c) => c.plan_location_id).filter(Boolean));
  const planLocs = p.locations.map((l) => ({ lat: l.lat, lng: l.lng, name: l.name, done: doneIds.has(l.id) }));
  // 尚无打卡点时以「计划第一项」居中，避免 buildMapHtml 默认落在北京
  const first = p.locations[0];
  const center =
    list.length === 0 && first ? { lat: first.lat, lng: first.lng } : undefined;
  return buildMapHtml({
    checkins: list.map((c) => ({ lat: c.lat, lng: c.lng, name: c.place_name, type: c.checkin_type })),
    planLocations: planLocs,
    center,
  });
}

type Props = {
  plan: SavedPlan;
  userId: string;
  onBack: () => void;
  /**
   * 跳转到聊天页。
   * 如果传了 matchId 则直接打开对应的聊天框（"打招呼"流程）；
   * 不传则进聊天列表（"查看所有匹配"流程）。
   */
  onGoMatches: (matchId?: string) => void;
  /** 匹配完成后点"查看共同足迹的人"跳转到今日总结页 */
  onGoTodayDone: () => void;
};

export function TodayRouteScreen({ plan, userId, onBack, onGoMatches, onGoTodayDone }: Props) {
  /**
   * 首屏 0 转圈：永远不拦全屏 ActivityIndicator。
   *   - 有 hub 当日缓存 → 直接满数据；
   *   - 无缓存 → 用「计划地点 + 空打卡」立刻拼一版地图 HTML，WebView 当场开画，
   *     等 reload() 静默回来再换成带打卡点的图（与微信先进壳子再填数据一致）。
   */
  const today = getLocalDay();
  const [checkins, setCheckins] = useState<Checkin[]>(() =>
    getStaleTodayCheckinsForCalendarDay(userId, getLocalDay()) ?? [],
  );
  const [tracking, setTracking] = useState(false);
  /** 「开始自动追踪」进行中：防止连点两次把 pollRef 覆盖造成双倍轮询 */
  const [startingTracking, setStartingTracking] = useState(false);
  const startingRef = useRef(false);
  /** 待同步队列里有同步失败的项：显示一条温和提示，并限频 Alert */
  const [pendingSyncFailed, setPendingSyncFailed] = useState(0);
  const lastSyncAlertAtRef = useRef(0);
  const [mapHtml, setMapHtml] = useState(() =>
    buildRouteMapHtml(
      plan,
      getStaleTodayCheckinsForCalendarDay(userId, getLocalDay()) ?? [],
    ),
  );
  const [mapMounted, setMapMounted] = useState(false);
  const mapSigRef = useRef('');
  const [finishing, setFinishing] = useState(false);
  const [lastAutoName, setLastAutoName] = useState<string | null>(null);
  const [matchingDone, setMatchingDone] = useState(false);
  const [myProfile, setMyProfile] = useState<Profile | null>(null);
  const [matchPopup, setMatchPopup] = useState<{ others: Profile[]; placeName: string; matchId: string | null } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function checkinsSig(list: Checkin[]): string {
    // 轻量签名：避免同一份数据重复重建 mapHtml / 触发 WebView 重绘
    return list.map((c) => `${c.id}:${c.checked_at}:${c.plan_location_id || ''}`).join('|');
  }

  const reload = useCallback(async () => {
    const d = getLocalDay();
    const { checkins: list } = await loadTodayCheckins(supabase, userId);
    setCheckins(list);
    const sig = checkinsSig(list);
    if (sig !== mapSigRef.current) {
      mapSigRef.current = sig;
      setMapHtml(buildRouteMapHtml(plan, list));
    }
    upsertStaleHubTodayCheckins(userId, d, list);
    return list;
  }, [userId, plan]);

  function updateMap(list: Checkin[]) {
    const sig = checkinsSig(list);
    if (sig !== mapSigRef.current) {
      mapSigRef.current = sig;
      setMapHtml(buildRouteMapHtml(plan, list));
    }
    upsertStaleHubTodayCheckins(userId, today, list);
  }

  useEffect(() => {
    // 延后到交互后执行，减少切页瞬间的卡顿感
    const task = InteractionManager.runAfterInteractions(() => {
      setMapMounted(true);
      reload().catch(() => {});
      loadProfile(supabase, userId).then(({ profile }) => setMyProfile(profile));
    });
    return () => task.cancel();
  }, [reload, userId]);

  const syncingRef = useRef(false);

  /**
   * 把后台任务攒下的待处理打卡同步到服务端。
   *
   * 策略：读队列 → 逐条 insert → **成功后才从队列删除**；失败的留在队列等下次轮询重试。
   * 旧实现先清空队列再逐条写，离线 / RLS 报错时打卡会直接丢。
   */
  async function consumeAndSync() {
    if (syncingRef.current) return; // 15s 轮询与手动触发重叠时不要并发跑两份
    syncingRef.current = true;
    try {
      const pending = await readPendingCheckins();
      if (pending.length === 0) {
        setPendingSyncFailed(0);
        return;
      }
      let failed = 0;
      let lastError: Error | null = null;
      let anySynced = false;
      let { checkins: cur } = await loadTodayCheckins(supabase, userId);
      for (const p of pending) {
        if (alreadyCheckedIn(cur, p.lat, p.lng)) {
          // 服务端已有同位置打卡（比如用户手动打过了）→ 当作已完成，直接出队
          await removePendingCheckin(p);
          continue;
        }
        let name = p.place_name;
        let address = p.address;
        if (!address) {
          try {
            const geo = await reverseGeocode(p.lat, p.lng);
            name = p.checkin_type === 'auto' ? geo.name || name : name;
            address = geo.address;
          } catch {
            // 逆地理失败不阻塞打卡，用原始名字
          }
        }
        const { checkin, error } = await createCheckin(supabase, {
          user_id: userId,
          plan_id: plan.id,
          plan_location_id: p.plan_location_id ?? null,
          place_name: name,
          address,
          lat: p.lat,
          lng: p.lng,
          checkin_type: p.checkin_type,
        });
        if (error || !checkin) {
          failed += 1;
          lastError = error;
          continue; // 留在队列里，下次轮询重试
        }
        await removePendingCheckin(p);
        cur = [...cur, checkin];
        anySynced = true;
        setLastAutoName(name);
        setTimeout(() => setLastAutoName(null), 4000);
      }
      setPendingSyncFailed(failed);
      if (failed > 0) {
        logDebug('checkin:pending-sync-failed', { failed, msg: lastError?.message });
        // 最多 5 分钟弹一次，避免每 15 秒轮询都打断用户
        const now = Date.now();
        if (now - lastSyncAlertAtRef.current > 5 * 60 * 1000) {
          lastSyncAlertAtRef.current = now;
          Alert.alert(
            '有打卡尚未同步',
            `${failed} 条自动打卡暂时没能保存到服务器（${lastError?.message || '网络不可用'}）。已保留在本地，联网后会自动重试。`,
          );
        }
      }
      if (anySynced || failed === 0) await reload();
    } finally {
      syncingRef.current = false;
    }
  }

  async function startTracking() {
    if (startingRef.current || tracking) return;
    startingRef.current = true;
    setStartingTracking(true);
    try {
      await saveTodayPlanLocations(
        plan.locations.map((l) => ({ lat: l.lat, lng: l.lng, name: l.name, address: l.address || '', id: l.id })),
      );
      const ok = await startBackgroundLocation();
      if (!ok) {
        Alert.alert(
          '需要「始终允许」定位权限',
          '自动追踪需要后台定位。请在系统设置中把「一个人的周末」的位置权限改为「始终允许」。',
          [
            { text: '稍后', style: 'cancel' },
            { text: '去设置', onPress: () => { Linking.openSettings().catch(() => {}); } },
          ],
        );
        return;
      }
      setTracking(true);
      // 先清掉可能残留的旧定时器，再建新的，避免叠加
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => { consumeAndSync().catch(() => {}); }, 15_000);
      await consumeAndSync();
    } catch (e) {
      // Android 10+ / iOS 未配置 Always 权限、或系统定位服务关闭时 startLocationUpdatesAsync 会 throw
      const err = e instanceof Error ? e : new Error(String(e));
      captureException(err, { tags: { source: 'startTracking' } });
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      setTracking(false);
      Alert.alert(
        '无法开启自动追踪',
        `${err.message || '系统拒绝了后台定位'}\n\n请确认已开启定位服务，并在系统设置中允许本应用「始终」使用位置。`,
        [
          { text: '知道了', style: 'cancel' },
          { text: '去设置', onPress: () => { Linking.openSettings().catch(() => {}); } },
        ],
      );
    } finally {
      startingRef.current = false;
      setStartingTracking(false);
    }
  }

  async function stopTracking() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    try {
      await stopBackgroundLocation();
    } catch (e) {
      captureException(e, { tags: { source: 'stopTracking' } });
    } finally {
      setTracking(false);
    }
  }

  const [manualCheckinLoading, setManualCheckinLoading] = useState(false);

  // ========= 拍照打卡相关 state =========
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [pickingImage, setPickingImage] = useState(false);
  const [pickedImages, setPickedImages] = useState<string[]>([]);
  const [photoNote, setPhotoNote] = useState('');
  /** 朋友圈可见性：默认 public（全站可见） */
  const [photoVisibility, setPhotoVisibility] = useState<PostVisibility>('public');
  const [photoSubmitting, setPhotoSubmitting] = useState(false);
  const [photoCheckinTarget, setPhotoCheckinTarget] = useState<{
    lat: number;
    lng: number;
    placeName: string;
    address: string;
    planLocationId: string | null;
  } | null>(null);

  // ========= 一日总结 分享卡 =========
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [todayPhotoUrls, setTodayPhotoUrls] = useState<string[]>([]);

  /** 加载今日 posts 的图片 url（用于在分享卡里展示拍的照片） */
  const loadTodayPhotoUrls = useCallback(async (): Promise<string[]> => {
    const { start, end } = getLocalDayRange(today);
    const { data: posts } = await supabase
      .from('posts')
      .select('id')
      .eq('author_id', userId)
      .gte('created_at', start)
      .lt('created_at', end);
    if (!posts?.length) return [];
    const { data: imgs } = await supabase
      .from('post_images')
      .select('storage_path')
      .in('post_id', posts.map((p) => p.id))
      .order('sort_order', { ascending: true });
    if (!imgs?.length) return [];
    return imgs.map((i) => protectedImageUri(i.storage_path));
  }, [userId, today]);

  async function openShareCard() {
    const urls = await loadTodayPhotoUrls();
    setTodayPhotoUrls(urls);
    setShareCardOpen(true);
  }

  /**
   * 选下一个该打卡的目标。
   *
   * 规则（按优先级）：
   *   1. 在 200m 内 **且** 还没打过卡的计划地点：按 plan.locations 的"用户添加顺序"返回第 1 个；
   *      → 这样即便两个计划地点彼此挨得很近，也是按顺序逐个打，不会再被「重复打卡」拦下。
   *   2. 200m 内有计划地点，但全都已经打过卡 → 返回 'all-checked'，调用方提示用户。
   *   3. 200m 内一个计划地点都没有 → 返回 'free'，调用方走"额外打卡 / 自由打卡"。
   */
  type PickedTarget =
    | { kind: 'plan'; location: SavedPlan['locations'][number] }
    | { kind: 'all-checked'; names: string[] }
    | { kind: 'free' };

  function pickNextCheckinTarget(
    pos: { lat: number; lng: number },
    cur: Checkin[],
  ): PickedTarget {
    const checkedLocIds = new Set(cur.map((c) => c.plan_location_id).filter((id): id is string => id != null));
    const within200 = plan.locations.filter(
      (l) => distanceMeters(pos.lat, pos.lng, l.lat, l.lng) < 200,
    );
    const within200Unchecked = within200.filter((l) => !checkedLocIds.has(l.id));
    if (within200Unchecked.length > 0) {
      return { kind: 'plan', location: within200Unchecked[0] };
    }
    if (within200.length > 0) {
      return { kind: 'all-checked', names: within200.map((l) => l.name) };
    }
    return { kind: 'free' };
  }

  /**
   * 用户点"📸 拍照打卡"流程：
   *   1. 拿一次实时位置（forceRefresh）
   *   2. 用 pickNextCheckinTarget 决定本次打哪个：未打卡的计划地点优先（按用户添加顺序）
   *   3. 200m 内的计划地点都打过 → 不让继续；不在任何计划地点 → 自由打卡（reverseGeocode 取地名）
   *   4. 弹 ImagePicker 选/拍照 → 选完图打开 Modal 让用户加文字 → 提交（写 checkin + 写 post）
   */
  async function startPhotoCheckin() {
    if (pickingImage || photoSubmitting) return;
    setPickingImage(true);
    try {
      const pos = await getCurrentPosition({ forceRefresh: true });
      if (!pos) {
        Alert.alert('获取位置失败', '请确认已允许定位权限。');
        return;
      }
      const { checkins: cur } = await loadTodayCheckins(supabase, userId);
      const target = pickNextCheckinTarget(pos, cur);
      if (target.kind === 'all-checked') {
        Alert.alert(
          '附近的计划地点都已打卡',
          `「${target.names.join('、')}」附近的计划地点你都已经打过卡啦，继续向下一个地点出发吧～`,
        );
        return;
      }

      let placeName = '当前位置';
      let address = '';
      let planLocationId: string | null = null;
      if (target.kind === 'plan') {
        placeName = target.location.name;
        address = target.location.address;
        planLocationId = target.location.id;
      } else {
        const geo = await reverseGeocode(pos.lat, pos.lng);
        placeName = geo.name || '当前位置';
        address = geo.address || '';
      }

      // 申请相册权限并选图
      const perm = await requestPhotoPermission();
      if (perm.status !== 'granted') {
        Alert.alert('需要相册权限', '请在系统设置里允许访问相册，再来选图打卡。');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        selectionLimit: 3,
        quality: 0.7,
      });
      if (res.canceled || !res.assets?.length) return;

      const uris = res.assets.map((a) => a.uri).slice(0, 3);
      logDebug('photoCheckin:picked', { count: uris.length, place: placeName });
      setPhotoCheckinTarget({ lat: pos.lat, lng: pos.lng, placeName, address, planLocationId });
      setPickedImages(uris);
      setPhotoNote('');
      setPhotoModalOpen(true);
    } finally {
      setPickingImage(false);
    }
  }

  /** 用户在 Modal 里点"打卡发布"：提交 checkin + post */
  async function submitPhotoCheckin() {
    if (!photoCheckinTarget || photoSubmitting) return;
    setPhotoSubmitting(true);
    try {
      const t = photoCheckinTarget;
      const noteTrim = photoNote.trim();
      // 1. 写 checkin
      const cr = await createCheckin(supabase, {
        user_id: userId,
        plan_id: plan.id,
        plan_location_id: t.planLocationId,
        place_name: t.placeName,
        address: t.address,
        lat: t.lat,
        lng: t.lng,
        checkin_type: t.planLocationId ? 'manual' : 'manual',
      });
      if (cr.error) { Alert.alert('打卡失败', cr.error.message); return; }

      // 2. 写 post（带图片）→ 出现在足迹动态里
      const body = noteTrim
        ? `📍 在「${t.placeName}」打卡\n${noteTrim}`
        : `📍 在「${t.placeName}」打卡了`;
      const pr = await createPostWithImages(supabase, userId, body, pickedImages, photoVisibility);
      if (pr.error) {
        // checkin 已经成功，post 失败仅给个温和提示
        Alert.alert('打卡成功，但发布动态失败', pr.error.message);
      }
      setPhotoModalOpen(false);
      setPickedImages([]);
      setPhotoNote('');
      setPhotoCheckinTarget(null);
      await reload();
    } finally {
      setPhotoSubmitting(false);
    }
  }

  async function manualCheckin() {
    if (manualCheckinLoading) return;
    setManualCheckinLoading(true);
    try {
      // 打卡必须用实时位置（不能用 5 分钟缓存：用户可能已经从家走到了目的地）
      const pos = await getCurrentPosition({ forceRefresh: true });
      if (!pos) { Alert.alert('获取位置失败', '请确认已允许定位权限。'); return; }

      const { checkins: cur } = await loadTodayCheckins(supabase, userId);
      const target = pickNextCheckinTarget(pos, cur);

      // 情况 A：当前 200m 内有一个还没打卡的计划地点 → 按 plan.locations 顺序优先打它
      if (target.kind === 'plan') {
        const { error } = await createCheckin(supabase, {
          user_id: userId,
          plan_id: plan.id,
          plan_location_id: target.location.id,
          place_name: target.location.name,
          address: target.location.address,
          lat: pos.lat,
          lng: pos.lng,
          checkin_type: 'manual',
        });
        if (error) { Alert.alert('打卡失败', error.message || '请稍后重试'); return; }
        await reload();
        return;
      }

      // 情况 B：200m 内有计划地点，但都已经打过 → 提示并停手
      if (target.kind === 'all-checked') {
        Alert.alert(
          '附近的计划地点都已打卡',
          `「${target.names.join('、')}」附近的计划地点你都已经打过卡啦，继续向下一个地点出发吧～`,
        );
        return;
      }

      // 情况 C：200m 内一个计划地点都没有 → 走"额外打卡"流程
      Alert.alert(
        '不在目标地点附近',
        '你当前不在任何计划地点的 200 米范围内。\n\n到达目标地点后再打卡，或点击「额外打卡」记录当前位置。',
        [
          { text: '取消', style: 'cancel' },
          {
            text: '额外打卡',
            onPress: async () => {
              try {
                const geo = await reverseGeocode(pos.lat, pos.lng).catch(() => ({ name: '', address: '' }));
                const { error } = await createCheckin(supabase, {
                  user_id: userId,
                  plan_id: plan.id,
                  plan_location_id: null,
                  place_name: geo.name || '额外打卡',
                  address: geo.address || geo.name,
                  lat: pos.lat,
                  lng: pos.lng,
                  checkin_type: 'manual',
                });
                if (error) { Alert.alert('打卡失败', error.message || '请稍后重试'); return; }
                await reload();
              } catch (e) {
                Alert.alert('打卡失败', e instanceof Error ? e.message : '请稍后重试');
              }
            },
          },
        ],
      );
    } finally {
      setManualCheckinLoading(false);
    }
  }

  /**
   * 删除一条打卡记录（用户在打卡列表里点"删除"）。
   * 注意：删除"计划地点打卡"会让该地点重新变成"未打卡"，意味着用户如果还在 200m 范围内，
   * 下一次手动打卡会重新打它（和需求 #1 一致）。
   */
  function handleDeleteCheckin(c: Checkin) {
    Alert.alert(
      '删除打卡记录',
      `确认要删除「${c.place_name}」的打卡吗？删除后该地点会变回"未打卡"。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: async () => {
            const r = await deleteCheckin(supabase, c.id);
            if (r.error) { Alert.alert('删除失败', r.error.message); return; }
            // 用户主动删了打卡，说明他想"重置当天进度"——把已经触发过的匹配也复位
            // 这样底部按钮会从"查看共同足迹的人"重新变回"完成今天 · 开始匹配"
            setMatchingDone(false);
            await reload();
          },
        },
      ],
    );
  }

  async function finishDay() {
    if (!allChecked && !matchingDone) {
      Alert.alert('还没全部打卡', '完成所有计划地点的打卡后再开启匹配吧 🌸');
      return;
    }
    if (finishing) return;
    setFinishing(true);
    let dbg: Awaited<ReturnType<typeof triggerMatching>>;
    try {
      await stopTracking();
      dbg = await triggerMatching(supabase, userId, today);
    } catch (e) {
      captureException(e, { tags: { source: 'finishDay' } });
      Alert.alert('匹配失败', e instanceof Error ? e.message : '请稍后重试');
      return;
    } finally {
      // 无论 stopTracking / triggerMatching 是否抛错，都要把转圈停掉
      setFinishing(false);
    }

    // 匹配 RPC 报错：不要把按钮切成"查看共同足迹的人"——那会让用户以为匹配已经跑完
    if (dbg.insertErrors.length > 0) {
      Alert.alert('匹配失败', `${dbg.insertErrors[0]}\n\n请检查网络后再试一次。`);
      return;
    }
    setMatchingDone(true);

    // 有新匹配。把"真新人"和"再次相遇"分开处理：
    //   - 真新人 trulyNew：弹 "It's a Match" 浪漫弹窗（保留原来的高调体验）
    //   - 再次相遇 reunited：弹普通 Alert "TA 已经在你的匹配列表里"
    //   - 两者并存：浪漫弹窗只展示真新人；reunited 用 Alert 一次性带过
    if (dbg.newlyCreated.length > 0) {
      const reunitedSet = new Set(dbg.reunited);
      const trulyNewIds = dbg.newlyCreated.filter((id) => !reunitedSet.has(id));

      // 拿所有相关用户的 profile 一次性查回来
      const { data: profiles } = await supabase
        .from('profiles').select('*').in('id', dbg.newlyCreated);
      const profileMap: Record<string, Profile> = {};
      for (const p of (profiles || []) as Profile[]) profileMap[p.id] = p;

      // 情况 A：今天匹配到的人，全部都是"以前已经在我列表里的旧朋友" → 不弹浪漫弹窗，弹温和提示
      if (trulyNewIds.length === 0 && dbg.reunited.length > 0) {
        const names = dbg.reunited
          .map((id) => profileMap[id]?.user_name || '一位老朋友')
          .slice(0, 3)
          .join('、');
        const more = dbg.reunited.length > 3 ? ` 等 ${dbg.reunited.length} 位` : '';
        Alert.alert(
          '老朋友又遇见啦 🌸',
          `${names}${more} 已经在你的匹配列表里啦～今天又一起去过相同的地方。`,
          [
            { text: '去看看', onPress: () => onGoMatches() },
            { text: '好的', style: 'cancel' },
          ],
        );
        return;
      }

      // 情况 B：有真新人 → 弹 "It's a Match"（如果同时还有 reunited 的，就在这之后追个轻提示）
      const popupId = trulyNewIds[0];
      const [ua, ub] = userId < popupId ? [userId, popupId] : [popupId, userId];
      const { data: matchRow } = await supabase
        .from('matches').select('id')
        .eq('user_a', ua).eq('user_b', ub).eq('match_date', today)
        .maybeSingle();
      const placeName = checkins[0]?.place_name || '你今天去过的地方';
      setMatchPopup({
        others: trulyNewIds.map((id) => profileMap[id]).filter(Boolean) as Profile[],
        placeName,
        matchId: matchRow?.id || null,
      });
      if (dbg.reunited.length > 0) {
        // 顺带告诉用户，今天还有几位是旧匹配重新出现
        setTimeout(() => {
          Alert.alert('顺带一提', `还有 ${dbg.reunited.length} 位老朋友也已在你的匹配列表里。`);
        }, 600);
      }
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
              onPress={() => {
                const mid = matchPopup?.matchId || undefined;
                setMatchPopup(null);
                onGoMatches(mid);
              }}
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

      {/* 📸 拍照打卡 Modal：选完图后让用户加文字描述并提交 */}
      <Modal
        visible={photoModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !photoSubmitting && setPhotoModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.photoModalRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !photoSubmitting && setPhotoModalOpen(false)}
          />
          <View style={styles.photoModalCard}>
            <Text style={styles.photoModalTitle}>📸 在这里打卡</Text>
            {photoCheckinTarget && (
              <Text style={styles.photoModalSub}>
                {photoCheckinTarget.placeName}
                {photoCheckinTarget.address ? ` · ${photoCheckinTarget.address}` : ''}
              </Text>
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 14 }}>
              {pickedImages.map((uri, idx) => (
                <View key={uri + idx} style={styles.photoThumbWrap}>
                  <Image source={{ uri }} style={styles.photoThumb} contentFit="cover" />
                </View>
              ))}
            </ScrollView>
            <TextInput
              style={styles.photoNoteInput}
              placeholder="写一句话记录这一刻（可选）"
              placeholderTextColor={C.muted}
              value={photoNote}
              onChangeText={setPhotoNote}
              multiline
              maxLength={200}
              editable={!photoSubmitting}
            />

            {/* 可见性选择 */}
            <Text style={styles.visLabel}>谁可以看到这条动态？</Text>
            <View style={styles.visRow}>
              {(
                [
                  { v: 'public' as PostVisibility, icon: '🌍', label: '全站可见', sub: '广场和主页都展示' },
                  { v: 'profile' as PostVisibility, icon: '👤', label: '主页可见', sub: '不进广场，只在我主页' },
                  { v: 'private' as PostVisibility, icon: '🔒', label: '仅自己', sub: '只有你能看到' },
                ]
              ).map((opt) => {
                const active = photoVisibility === opt.v;
                return (
                  <Pressable
                    key={opt.v}
                    onPress={() => setPhotoVisibility(opt.v)}
                    style={({ pressed }) => [styles.visChip, active && styles.visChipActive, pressed && styles.pressed]}
                  >
                    <Text style={[styles.visChipIcon, active && styles.visChipIconActive]}>{opt.icon}</Text>
                    <Text style={[styles.visChipLabel, active && styles.visChipLabelActive]}>{opt.label}</Text>
                    <Text style={[styles.visChipSub, active && styles.visChipSubActive]}>{opt.sub}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable
                onPress={() => setPhotoModalOpen(false)}
                disabled={photoSubmitting}
                style={({ pressed }) => [styles.photoCancelBtn, pressed && styles.pressed, photoSubmitting && { opacity: 0.5 }]}
              >
                <Text style={styles.photoCancelBtnText}>取消</Text>
              </Pressable>
              <Pressable
                onPress={submitPhotoCheckin}
                disabled={photoSubmitting}
                style={({ pressed }) => [styles.photoSubmitBtn, pressed && styles.pressed, photoSubmitting && { opacity: 0.6 }]}
              >
                {photoSubmitting
                  ? <ActivityIndicator color="#fff" size="small" />
                  : <Text style={styles.photoSubmitBtnText}>📍 打卡 + 发动态</Text>}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 自动打卡弹出提示 */}
      {lastAutoName && (
        <View style={styles.toast}>
          <Text style={styles.toastText}>✅ 已自动打卡：{lastAutoName}</Text>
        </View>
      )}
      {!lastAutoName && pendingSyncFailed > 0 && (
        <Pressable onPress={() => { consumeAndSync().catch(() => {}); }} style={[styles.toast, styles.toastWarn]}>
          <Text style={styles.toastText}>⚠️ {pendingSyncFailed} 条打卡待同步 · 点击重试</Text>
        </Pressable>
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

      {/* 地图（首屏必有 HTML：含计划点或未打卡时的空路线，避免空白占位） */}
      <View style={styles.mapWrap}>
        {mapMounted ? (
          <WebView source={{ html: mapHtml }} style={styles.map} scrollEnabled={false} />
        ) : (
          <View style={styles.mapPlaceholder}>
            <Text style={styles.mapPlaceholderText}>正在准备路线地图…</Text>
          </View>
        )}
      </View>

      {/* 操作栏。匹配完成后追踪/手动打卡 disable + 变暗，拍照打卡隐藏。 */}
      <View style={styles.actionBar}>
        <Text style={{ color: C.muted }}>到达后手动打卡，不使用后台定位</Text>
        <Pressable
          onPress={manualCheckin}
          disabled={manualCheckinLoading || matchingDone}
          style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed, (manualCheckinLoading || matchingDone) && styles.btnDimmed]}
        >
          {manualCheckinLoading
            ? <ActivityIndicator color={C.text} size="small" />
            : <Text style={styles.secondaryBtnText}>✋ 手动打卡</Text>}
        </Pressable>
        {/* 拍照打卡：匹配后整体隐藏 */}
        {!matchingDone && (
          <Pressable
            onPress={startPhotoCheckin}
            disabled={pickingImage || photoSubmitting}
            style={({ pressed }) => [styles.photoBtn, pressed && styles.pressed, (pickingImage || photoSubmitting) && { opacity: 0.6 }]}
          >
            {pickingImage
              ? <ActivityIndicator color="#fff" size="small" />
              : <Text style={styles.photoBtnText}>📸 拍照打卡</Text>}
          </Pressable>
        )}
        <Pressable
          onPress={matchingDone ? onGoTodayDone : finishDay}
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
                  ? '👀 查看共同足迹的人'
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
              {done ? (
                <View style={styles.rowActions}>
                  <Text style={styles.doneTag}>✅ 已打卡</Text>
                  {matchedCheckin && !matchingDone && (
                    <Pressable
                      onPress={() => handleDeleteCheckin(matchedCheckin)}
                      hitSlop={8}
                      style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                    >
                      <Text style={styles.deleteBtnText}>删除</Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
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
                {!matchingDone && (
                  <Pressable
                    onPress={() => handleDeleteCheckin(c)}
                    hitSlop={8}
                    style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                  >
                    <Text style={styles.deleteBtnText}>删除</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </>
        )}

        {/* ✨ 今日有打卡记录时，底部展示"生成分享卡"按钮 */}
        {checkins.length > 0 && (
          <Pressable
            onPress={openShareCard}
            style={({ pressed }) => [styles.shareCardBtn, pressed && styles.pressed]}
          >
            <Text style={styles.shareCardBtnText}>✨ 生成今日足迹卡 · 一键分享</Text>
          </Pressable>
        )}
      </ScrollView>

      <DayShareCardModal
        visible={shareCardOpen}
        onClose={() => setShareCardOpen(false)}
        date={today}
        planTitle={plan.title}
        checkins={checkins}
        myProfile={myProfile}
        photoUrls={todayPhotoUrls}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "transparent" },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 12, gap: 8 },
  backBtn: { paddingRight: 8, paddingVertical: 4 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  title: { fontSize: 15, fontWeight: '700', color: C.text },
  dateText: { fontSize: 12, color: C.muted, marginTop: 2 },
  mapWrap: { height: 220, marginHorizontal: 16, borderRadius: 3, overflow: 'hidden', backgroundColor: "transparent", marginBottom: 12 },
  map: { flex: 1 },
  mapPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primaryLight },
  mapPlaceholderText: { fontSize: 12, color: C.muted, fontWeight: '600' },
  actionBar: { flexDirection: 'row', paddingHorizontal: 16, gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  primaryBtn: { flex: 1, backgroundColor: C.primary, paddingVertical: 11, borderRadius: 12, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  /** 匹配完成后用：把追踪/手动打卡按钮压低透明度，外观"变暗"且不可点 */
  btnDimmed: { opacity: 0.4 },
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
  locRowDone: { borderColor: C.successBorder, backgroundColor: C.successBg },
  locDot: { width: 28, height: 28, borderRadius: 3, backgroundColor: C.border, alignItems: 'center', justifyContent: 'center' },
  locDotDone: { backgroundColor: C.success },
  locDotText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  locName: { fontSize: 14, fontWeight: '600', color: C.text },
  locNameDone: { color: C.successDark },
  locAddr: { fontSize: 12, color: C.muted, marginTop: 2 },
  doneTag: { fontSize: 11, color: C.success, fontWeight: '700', backgroundColor: C.successBg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  rowActions: { alignItems: 'flex-end', gap: 6 },
  deleteBtn: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: C.dangerBorder, backgroundColor: C.dangerBg },
  deleteBtnText: { fontSize: 11, color: C.danger, fontWeight: '600' },
  extraRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: C.border, gap: 10 },
  extraIcon: { fontSize: 18 },
  checkinTime: { fontSize: 11, color: C.success, marginTop: 2 },
  toast: { position: 'absolute', top: 60, left: 16, right: 16, zIndex: 100, backgroundColor: C.success, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15, shadowRadius: 4, elevation: 5 },
  toastWarn: { backgroundColor: C.danger },
  toastText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  muted: { fontSize: 13, color: C.muted },
  pressed: { opacity: 0.85 },

  matchModalRoot: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  matchModalCard: { backgroundColor: '#fff', borderRadius: 3, padding: 28, width: '100%', maxWidth: 360, alignItems: 'center', borderWidth: 2, borderColor: C.primaryLight },
  matchModalEmoji: { fontSize: 52, marginBottom: 8 },
  matchModalTitle: { fontSize: 26, fontWeight: '800', color: C.primary, letterSpacing: 0.5 },
  matchModalSub: { fontSize: 14, color: C.muted, marginTop: 8, textAlign: 'center' },
  matchAvatarsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22, marginBottom: 14 },
  matchBigAvatar: { width: 76, height: 76, borderRadius: 38, borderWidth: 3, borderColor: C.primaryLight },
  matchBigAvatarPh: { backgroundColor: C.primaryLight, alignItems: 'center', justifyContent: 'center' },
  matchBigAvatarText: { fontSize: 32, fontWeight: '700', color: C.primary },
  matchHeart: { fontSize: 24 },
  matchModalExtra: { fontSize: 13, color: C.primary, marginBottom: 14 },
  matchPrimaryBtn: { backgroundColor: C.primary, borderRadius: 3, paddingVertical: 14, paddingHorizontal: 32, marginTop: 8, alignSelf: 'stretch', alignItems: 'center' },
  matchPrimaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  // ===== 一日总结分享卡按钮（列表底部）=====
  shareCardBtn: {
    marginTop: 18,
    marginBottom: 6,
    backgroundColor: C.primary,
    borderRadius: 3,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 3,
  },
  shareCardBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  // ===== 拍照打卡按钮 + Modal =====
  photoBtn: { flex: 1, backgroundColor: C.primary, paddingVertical: 11, borderRadius: 12, alignItems: 'center' },
  photoBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  photoModalRoot: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  photoModalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 32 },
  photoModalTitle: { fontSize: 18, fontWeight: '800', color: C.text },
  photoModalSub: { fontSize: 13, color: C.muted, marginTop: 4 },
  photoThumbWrap: { width: 100, height: 100, borderRadius: 12, overflow: 'hidden', marginRight: 8, backgroundColor: C.inputBg },
  photoThumb: { width: '100%', height: '100%' },
  photoNoteInput: { backgroundColor: C.inputBg, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: C.text, minHeight: 60, maxHeight: 120, borderWidth: 1, borderColor: C.border, textAlignVertical: 'top' },
  visLabel: { fontSize: 12, color: C.muted, fontWeight: '600', marginTop: 12, marginBottom: 6 },
  visRow: { flexDirection: 'row', gap: 8 },
  visChip: { flex: 1, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg, alignItems: 'center' },
  visChipActive: { borderColor: C.primary, backgroundColor: C.primaryBg },
  visChipIcon: { fontSize: 18 },
  visChipIconActive: {},
  visChipLabel: { fontSize: 12, fontWeight: '700', color: C.text, marginTop: 4 },
  visChipLabelActive: { color: C.primary },
  visChipSub: { fontSize: 10, color: C.muted, marginTop: 2, textAlign: 'center', lineHeight: 12 },
  visChipSubActive: { color: C.primary },
  photoCancelBtn: { flex: 1, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border, alignItems: 'center', backgroundColor: C.inputBg },
  photoCancelBtnText: { color: C.text, fontSize: 14, fontWeight: '600' },
  photoSubmitBtn: { flex: 2, paddingVertical: 12, borderRadius: 12, backgroundColor: C.primary, alignItems: 'center' },
  photoSubmitBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  matchSecondaryBtn: { paddingVertical: 10, marginTop: 4 },
  matchSecondaryBtnText: { color: C.muted, fontSize: 14, fontWeight: '600' },
});
