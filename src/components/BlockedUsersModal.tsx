import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./Paper";
import { Image } from './CachedImage';
import { loadBlockedUsers, unblockUser, type BlockedUser } from '../lib/moderationApi';
import { supabase } from '../lib/supabase';
import { C } from '../lib/theme';

type Props = {
  visible: boolean;
  userId: string;
  onClose: () => void;
};

export function BlockedUsersModal({ visible, userId, onClose }: Props) {
  const [users, setUsers] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    const { users: list, error } = await loadBlockedUsers(supabase, userId);
    setLoading(false);
    if (error) {
      Alert.alert('加载失败', error.message);
      return;
    }
    setUsers(list);
  }, [userId]);

  useEffect(() => {
    if (visible) refresh();
  }, [visible, refresh]);

  function confirmUnblock(item: BlockedUser) {
    const name = item.profile?.user_name || '这位用户';
    Alert.alert('取消拉黑？', `取消后，${name} 可以重新出现在你的消息和主页相关列表中。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '取消拉黑',
        onPress: async () => {
          setActingId(item.blocked);
          const { error } = await unblockUser(supabase, userId, item.blocked);
          setActingId(null);
          if (error) {
            Alert.alert('操作失败', error.message);
            return;
          }
          setUsers((prev) => prev.filter((u) => u.blocked !== item.blocked));
        },
      },
    ]);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.title}>黑名单</Text>
              <Text style={styles.subtitle}>被拉黑的人不会出现在消息、动态和资料入口中。</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={C.primary} />
              <Text style={styles.loadingText}>加载中…</Text>
            </View>
          ) : users.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyIcon}>🕊</Text>
              <Text style={styles.emptyTitle}>黑名单为空</Text>
              <Text style={styles.emptySub}>你还没有拉黑任何人。</Text>
            </View>
          ) : (
            <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 10 }}>
              {users.map((item) => {
                const p = item.profile;
                const acting = actingId === item.blocked;
                return (
                  <View key={item.blocked} style={styles.row}>
                    {p?.avatar_url ? (
                      <Image source={{ uri: p.avatar_url }} style={styles.avatar} />
                    ) : (
                      <View style={styles.avatarPlaceholder}>
                        <Text style={styles.avatarText}>{(p?.user_name || '?').slice(0, 1).toUpperCase()}</Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name}>{p?.user_name || '用户'}</Text>
                      <Text style={styles.meta}>拉黑于 {new Date(item.created_at).toLocaleDateString('zh-CN')}</Text>
                      {p?.bio ? <Text style={styles.bio} numberOfLines={1}>{p.bio}</Text> : null}
                    </View>
                    <Pressable
                      onPress={() => confirmUnblock(item)}
                      disabled={acting}
                      style={({ pressed }) => [styles.unblockBtn, pressed && styles.pressed, acting && { opacity: 0.55 }]}
                    >
                      {acting ? <ActivityIndicator color={C.primary} size="small" /> : <Text style={styles.unblockText}>取消拉黑</Text>}
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)', justifyContent: 'flex-end' },
  card: { maxHeight: '78%', backgroundColor: C.modal, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 },
  title: { fontSize: 18, fontWeight: '800', color: C.text },
  subtitle: { maxWidth: 260, marginTop: 4, fontSize: 12, color: C.muted, lineHeight: 18 },
  closeBtn: { paddingHorizontal: 6, paddingVertical: 2 },
  closeText: { fontSize: 18, color: C.muted, fontWeight: '800' },
  loadingBox: { alignItems: 'center', paddingVertical: 34, gap: 8 },
  loadingText: { fontSize: 12, color: C.muted },
  emptyBox: { alignItems: 'center', paddingVertical: 34, backgroundColor: C.inputBg, borderRadius: 3, borderWidth: 1, borderColor: C.border },
  emptyIcon: { fontSize: 32, marginBottom: 8 },
  emptyTitle: { fontSize: 16, color: C.text, fontWeight: '800' },
  emptySub: { marginTop: 4, fontSize: 12, color: C.muted },
  list: { marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.primaryLight },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.primaryLight },
  avatarPlaceholder: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.primaryLight, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '800', color: C.primary },
  name: { fontSize: 15, fontWeight: '800', color: C.text },
  meta: { marginTop: 3, fontSize: 11, color: C.muted },
  bio: { marginTop: 3, fontSize: 12, color: C.muted },
  unblockBtn: { borderRadius: 3, borderWidth: 1, borderColor: C.border, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.inputBg, minWidth: 78, alignItems: 'center' },
  unblockText: { fontSize: 12, fontWeight: '800', color: C.primary },
  pressed: { opacity: 0.78 },
});
