import React from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from '../lib/theme';

type Props = {
  visible: boolean;
  userEmail: string | null;
  loading: boolean;
  onClose: () => void;
  onEditProfile: () => void;
  onOpenDebug: () => void;
  onLogout: () => void;
};

export function SettingsModal({ visible, userEmail, loading, onClose, onEditProfile, onOpenDebug, onLogout }: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityLabel="关闭设置"
          accessibilityRole="button"
        />
        <View style={styles.cardOuter} pointerEvents="box-none">
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <Text style={styles.title}>设置</Text>
              <Pressable onPress={onClose} hitSlop={12} style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
            </View>
            <Text style={styles.flower}>✿ 🌸 ✿</Text>
            <Text style={styles.hint}>账号与登录</Text>

            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>用户名（邮箱）</Text>
              <Text style={styles.infoValue} selectable>{userEmail ?? '—'}</Text>
            </View>

            <Pressable
              onPress={() => { onClose(); onEditProfile(); }}
              style={({ pressed }) => [styles.outlineBtn, { marginTop: 4, borderColor: C.primary }, pressed && styles.pressed]}
            >
              <Text style={[styles.outlineBtnText, { color: C.primary }]}>编辑个人资料</Text>
            </Pressable>

            <Pressable
              onPress={() => { onClose(); onOpenDebug(); }}
              style={({ pressed }) => [styles.outlineBtn, { marginTop: 4 }, pressed && styles.pressed]}
            >
              <Text style={styles.outlineBtnText}>🐞 查看调试日志</Text>
            </Pressable>

            <Pressable
              onPress={onLogout}
              disabled={loading}
              style={({ pressed }) => [styles.outlineBtn, { marginTop: 4 }, pressed && styles.pressed, loading && styles.outlineBtnDisabled]}
            >
              {loading ? (
                <ActivityIndicator color={C.primary} />
              ) : (
                <Text style={styles.outlineBtnText}>退出登录</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15, 23, 42, 0.22)' },
  cardOuter: { width: '100%', maxWidth: 300, paddingHorizontal: 28, zIndex: 1 },
  card: {
    width: '100%', maxWidth: 280, alignSelf: 'center',
    backgroundColor: C.card, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: '#F9A8D4',
    ...Platform.select({
      ios: { shadowColor: '#BE185D', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.12, shadowRadius: 20 },
      android: { elevation: 8 },
      default: {},
    }),
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  title: { fontSize: 18, fontWeight: '700', color: C.text },
  closeBtn: { paddingVertical: 4, paddingHorizontal: 8 },
  closeText: { fontSize: 18, color: C.muted, fontWeight: '600' },
  flower: { textAlign: 'center', fontSize: 13, letterSpacing: 3, color: '#E879A9', marginBottom: 6, opacity: 0.9 },
  hint: { fontSize: 13, color: C.muted, textAlign: 'center', marginBottom: 14 },
  infoBlock: { backgroundColor: C.inputBg, borderRadius: 12, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: C.border },
  infoLabel: { fontSize: 11, fontWeight: '600', color: C.muted, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 },
  infoValue: { fontSize: 15, color: C.text, fontWeight: '600' },
  outlineBtn: {
    borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingVertical: 12,
    alignItems: 'center', backgroundColor: C.card,
  },
  outlineBtnText: { fontSize: 14, fontWeight: '700', color: C.text },
  outlineBtnDisabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});