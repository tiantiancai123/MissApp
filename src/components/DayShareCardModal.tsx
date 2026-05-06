import React, { useMemo } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from './CachedImage';
import type { Checkin } from '../lib/checkinApi';
import { distanceMeters } from '../lib/checkinApi';
import type { Profile } from '../lib/profileApi';

const C = {
  bg: '#FFF1F5',
  card: '#fff',
  primary: '#DB2777',
  text: '#1C1917',
  muted: '#8B6B78',
  border: '#FBCFE8',
  shimmer: '#FBCFE8',
};

type Props = {
  visible: boolean;
  onClose: () => void;
  date: string; // YYYY-MM-DD
  planTitle?: string;
  checkins: Checkin[];
  myProfile: Profile | null;
  /** 当日 posts 的图片 url，最多展示前 4 张 */
  photoUrls?: string[];
};

/**
 * 一日总结「足迹分享卡」Modal。
 *
 * MVP 版策略：
 *   - 在 RN 里渲染一份精美的可视卡片（日期/地点/距离/装饰）
 *   - 提供「📤 分享文字」按钮：调系统 Share API 把文字 + 链接发给微信/朋友圈/小红书
 *   - 提供「截图保存」提示：让用户用系统截屏保存这张视觉卡（避免引入 view-shot 等 native 依赖）
 *
 * 后续要做"导出图片"再加 react-native-view-shot 即可。
 */
export function DayShareCardModal({ visible, onClose, date, planTitle, checkins, myProfile, photoUrls = [] }: Props) {
  // 按时间排序，去掉重复 500m 内的（避免一天反复打卡同地）
  const orderedCheckins = useMemo(() => {
    const sorted = [...checkins].sort((a, b) => a.checked_at.localeCompare(b.checked_at));
    const distinct: Checkin[] = [];
    for (const c of sorted) {
      if (!distinct.some((d) => distanceMeters(d.lat, d.lng, c.lat, c.lng) < 500)) {
        distinct.push(c);
      }
    }
    return distinct;
  }, [checkins]);

  const totalKm = useMemo(() => {
    let sum = 0;
    for (let i = 1; i < orderedCheckins.length; i++) {
      const a = orderedCheckins[i - 1];
      const b = orderedCheckins[i];
      sum += distanceMeters(a.lat, a.lng, b.lat, b.lng);
    }
    return sum / 1000;
  }, [orderedCheckins]);

  const dateLabel = useMemo(() => {
    const d = new Date(`${date}T00:00:00`);
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const w = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    return `${m} 月 ${day} 日 · ${w}`;
  }, [date]);

  const placesLine = useMemo(
    () => orderedCheckins.map((c) => c.place_name).filter(Boolean).join(' → '),
    [orderedCheckins],
  );

  const userName = myProfile?.user_name?.trim() || '我';

  async function onShare() {
    const message =
      `🌸 ${userName} 的 ${dateLabel}\n` +
      (planTitle ? `「${planTitle}」\n` : '') +
      (placesLine ? `📍 ${placesLine}\n` : '') +
      (totalKm > 0.05 ? `走过 ${totalKm.toFixed(1)} km，去了 ${orderedCheckins.length} 个地方\n` : `去了 ${orderedCheckins.length} 个地方\n`) +
      `\n— 来自「一个人的周末」🌷`;
    try {
      await Share.share(
        Platform.OS === 'ios'
          ? { message, title: '我的今日足迹' }
          : { message },
      );
    } catch {}
  }

  const previewPhotos = photoUrls.slice(0, 4);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.cardWrap}>
          <ScrollView
            contentContainerStyle={{ paddingBottom: 20 }}
            showsVerticalScrollIndicator={false}
          >
            {/* === 漂亮的分享卡片 === */}
            <View style={styles.card}>
              <View style={styles.cardTopDecor}>
                <Text style={styles.cardTopFlower}>🌸 ✿ 🌷 ✿ 🌸</Text>
              </View>

              <Text style={styles.cardDateLabel}>{dateLabel}</Text>
              <Text style={styles.cardTitle}>{userName} 的小出游</Text>
              {planTitle && <Text style={styles.cardSubtitle}>「{planTitle}」</Text>}

              {/* 路线展示 */}
              {orderedCheckins.length > 0 ? (
                <View style={styles.placesWrap}>
                  {orderedCheckins.map((c, idx) => (
                    <View key={c.id} style={styles.placeRow}>
                      <View style={styles.placeIndex}>
                        <Text style={styles.placeIndexText}>{idx + 1}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.placeName} numberOfLines={1}>{c.place_name}</Text>
                        <Text style={styles.placeTime}>
                          {new Date(c.checked_at).toLocaleTimeString('zh-CN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={[styles.placeName, { textAlign: 'center', marginTop: 16 }]}>
                  今天还没有打卡记录
                </Text>
              )}

              {/* 照片拼贴（如果有） */}
              {previewPhotos.length > 0 && (
                <View style={styles.photoGrid}>
                  {previewPhotos.map((u, idx) => (
                    <View key={u + idx} style={[styles.photoCell, idx === 0 && previewPhotos.length === 1 && { width: '100%', aspectRatio: 1.6 }]}>
                      <Image source={{ uri: u }} style={styles.photoImg} contentFit="cover" />
                    </View>
                  ))}
                </View>
              )}

              {/* 数据条 */}
              <View style={styles.statsRow}>
                <View style={styles.statBox}>
                  <Text style={styles.statValue}>{orderedCheckins.length}</Text>
                  <Text style={styles.statLabel}>个地方</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.statBox}>
                  <Text style={styles.statValue}>
                    {totalKm < 0.1 ? '—' : totalKm < 1 ? `${Math.round(totalKm * 1000)}m` : `${totalKm.toFixed(1)}km`}
                  </Text>
                  <Text style={styles.statLabel}>路线长度</Text>
                </View>
              </View>

              <Text style={styles.tagline}>
                {orderedCheckins.length === 0
                  ? '今天可以再出门看看 ✨'
                  : orderedCheckins.length >= 3
                    ? '走过的地方都装进了今天的小回忆 ✨'
                    : '哪怕只是一个地方，也是迈出门了 🌷'}
              </Text>

              <View style={styles.cardBottomDecor}>
                <Text style={styles.cardBottomFlower}>来自「一个人的周末」 · 🌸</Text>
              </View>
            </View>

            {/* === 操作区 === */}
            <View style={styles.actions}>
              <Pressable
                onPress={onShare}
                style={({ pressed }) => [styles.shareBtn, pressed && styles.pressed]}
              >
                <Text style={styles.shareBtnText}>📤 分享文字到微信/朋友圈/小红书</Text>
              </Pressable>
              <Text style={styles.tipText}>📷 想保存图片？长按或下拉系统截屏即可保存这张卡片</Text>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              >
                <Text style={styles.closeBtnText}>关闭</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  cardWrap: { backgroundColor: '#FFF6FA', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20, paddingHorizontal: 16, maxHeight: '92%' },
  card: {
    backgroundColor: C.card,
    borderRadius: 20,
    padding: 22,
    borderWidth: 2,
    borderColor: C.shimmer,
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 4,
  },
  cardTopDecor: { alignItems: 'center', marginBottom: 8 },
  cardTopFlower: { fontSize: 14, color: C.primary, letterSpacing: 4 },
  cardDateLabel: { fontSize: 13, color: C.muted, fontWeight: '600', textAlign: 'center' },
  cardTitle: { fontSize: 22, fontWeight: '800', color: C.text, textAlign: 'center', marginTop: 6 },
  cardSubtitle: { fontSize: 13, color: C.primary, textAlign: 'center', marginTop: 4 },
  placesWrap: { marginTop: 18, gap: 10 },
  placeRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF8FB', borderRadius: 12, padding: 12, gap: 10 },
  placeIndex: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  placeIndexText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  placeName: { fontSize: 14, fontWeight: '600', color: C.text },
  placeTime: { fontSize: 11, color: C.muted, marginTop: 2 },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 14 },
  photoCell: { width: '49%', aspectRatio: 1, borderRadius: 10, overflow: 'hidden', backgroundColor: '#F5E6EE' },
  photoImg: { width: '100%', height: '100%' },
  statsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 18, paddingVertical: 12, backgroundColor: '#FFF0F6', borderRadius: 12, gap: 0 },
  statBox: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 22, fontWeight: '800', color: C.primary },
  statLabel: { fontSize: 11, color: C.muted, marginTop: 2 },
  statDivider: { width: 1, height: 30, backgroundColor: C.border },
  tagline: { fontSize: 13, color: C.muted, fontStyle: 'italic', textAlign: 'center', marginTop: 18 },
  cardBottomDecor: { alignItems: 'center', marginTop: 16 },
  cardBottomFlower: { fontSize: 11, color: C.muted, letterSpacing: 1 },
  actions: { gap: 10, marginTop: 16, paddingBottom: 16 },
  shareBtn: { backgroundColor: C.primary, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  shareBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  tipText: { fontSize: 12, color: C.muted, textAlign: 'center', paddingHorizontal: 12 },
  closeBtn: { paddingVertical: 10, alignItems: 'center' },
  closeBtnText: { color: C.muted, fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.85 },
});
