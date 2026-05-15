import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from '../components/CachedImage';
import { loadProfile, type Profile } from '../lib/profileApi';
import { supabase } from '../lib/supabase';
import { C } from '../lib/theme';

type Props = {
  userId: string;
  userEmail: string | null;
  totalUnread: number;
  onOpenFootprints: () => void;
  onOpenMatches: () => void;
  onOpenSavedPlans: () => void;
  onOpenSettings: () => void;
  onOpenEditProfile: () => void;
  onOpenOwnProfile: () => void;
};

export function MyScreen({
  userId,
  userEmail,
  totalUnread,
  onOpenFootprints,
  onOpenMatches,
  onOpenSavedPlans,
  onOpenSettings,
  onOpenEditProfile,
}: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const { profile: p } = await loadProfile(supabase, userId);
      if (!alive) return;
      setProfile(p);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [userId]);

  const name = profile?.user_name || 'mine';
  const region = profile?.ip_location || '暂未设置';

  return (
    <View style={styles.root}>
      <View style={styles.cover}>
        <View style={styles.topActions}>
          <View />
          <Pressable onPress={onOpenSettings} hitSlop={10} style={({ pressed }) => [styles.settingsBtn, pressed && styles.pressed]}>
            <Text style={styles.settingsText}>⚙</Text>
          </Pressable>
        </View>
      </View>

      <Pressable onPress={onOpenFootprints} style={({ pressed }) => [styles.profileCard, pressed && styles.pressed]}>
        <View style={styles.avatarWrap}>
          {loading ? (
            <View style={styles.avatarPlaceholder}><ActivityIndicator color={C.primary} /></View>
          ) : profile?.avatar_url ? (
            <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarText}>{name.slice(0, 1).toUpperCase()}</Text>
            </View>
          )}
        </View>
        <View style={styles.profileInfo}>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{name}</Text>
            <Pressable onPress={onOpenEditProfile} hitSlop={8} style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}>
              <Text style={styles.editText}>✎</Text>
            </Pressable>
          </View>
          <Text style={styles.email}>{userEmail || '我的社交信息、状态、资产等'}</Text>
          <Text style={styles.bio} numberOfLines={2}>{profile?.bio || '还没有签名，写一句让朋友认识你吧'}</Text>
          <View style={styles.metaRow}>
            <Text style={styles.metaChip}>IP属地：{region}</Text>
            <Text style={styles.metaChip}>职业：暂未设置</Text>
            <Text style={styles.metaChip}>学校：暂未设置</Text>
          </View>
        </View>
      </Pressable>

      <View style={styles.assetCard}>
        <Asset label="个人主页" onPress={onOpenFootprints} />
        <Asset label="编辑资料" onPress={onOpenEditProfile} />
        <Asset label="我的路线" onPress={onOpenSavedPlans} />
      </View>

      <Text style={styles.sectionLabel}>功能</Text>
      <View style={styles.sectionCard}>
        <SettingsRow icon="💌" title="我的伯乐" subtitle={totalUnread > 0 ? `${totalUnread} 条新消息` : '朋友与聊天'} onPress={onOpenMatches} />
        <SettingsRow icon="👣" title="我的足迹" subtitle="动态、照片、去过的地方" onPress={onOpenFootprints} />
        <SettingsRow icon="⚙" title="设置" subtitle="账号、安全、隐私与通用" onPress={onOpenSettings} />
      </View>
    </View>
  );
}

function Asset({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.assetItem, pressed && styles.pressed]}>
      <Text style={styles.assetText}>{label}</Text>
    </Pressable>
  );
}

function SettingsRow({ icon, title, subtitle, onPress }: { icon: string; title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Text style={styles.rowIcon}>{icon}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSub}>{subtitle}</Text>
      </View>
      <Text style={styles.rowArrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { marginHorizontal: -24, marginTop: -24, paddingBottom: 8, backgroundColor: '#F3F4F6' },
  cover: { height: 210, backgroundColor: '#42C7D2' },
  topActions: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 18 },
  settingsBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.24)' },
  settingsText: { fontSize: 22, color: '#fff', fontWeight: '900' },
  profileCard: { marginHorizontal: 18, marginTop: -54, borderRadius: 24, padding: 18, backgroundColor: 'rgba(255,255,255,0.88)', borderWidth: 1, borderColor: C.border, flexDirection: 'row', gap: 14 },
  avatarWrap: { marginTop: -28 },
  avatar: { width: 92, height: 92, borderRadius: 46, backgroundColor: '#F3E8FF', borderWidth: 4, borderColor: '#fff' },
  avatarPlaceholder: { width: 92, height: 92, borderRadius: 46, backgroundColor: '#FBCFE8', alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#fff' },
  avatarText: { fontSize: 34, fontWeight: '900', color: C.primary },
  profileInfo: { flex: 1, paddingTop: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 24, fontWeight: '900', color: C.text },
  editBtn: { paddingHorizontal: 4, paddingVertical: 2 },
  editText: { fontSize: 20, color: C.muted, fontWeight: '900' },
  email: { marginTop: 4, fontSize: 13, color: C.muted, fontWeight: '700' },
  bio: { marginTop: 8, fontSize: 14, color: C.text, lineHeight: 20 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  metaChip: { overflow: 'hidden', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 5, backgroundColor: 'rgba(255,240,246,0.9)', color: C.primary, fontSize: 11, fontWeight: '800' },
  assetCard: { marginHorizontal: 18, marginTop: 14, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, padding: 12, flexDirection: 'row', justifyContent: 'space-between' },
  assetItem: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 14 },
  assetText: { color: C.text, fontSize: 13, fontWeight: '900' },
  sectionLabel: { marginHorizontal: 18, marginTop: 16, fontSize: 13, color: C.muted, fontWeight: '900', marginBottom: 10 },
  sectionCard: { marginHorizontal: 18, borderRadius: 18, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: '#FCE7F3' },
  rowIcon: { fontSize: 22, width: 28, textAlign: 'center' },
  rowTitle: { fontSize: 16, fontWeight: '900', color: C.text },
  rowSub: { fontSize: 12, color: C.muted, marginTop: 3, fontWeight: '600' },
  rowArrow: { fontSize: 26, color: C.muted },
  pressed: { opacity: 0.82 },
});
