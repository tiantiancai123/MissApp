import React from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { clearHubCache } from '../lib/hubCache';
import { C } from '../lib/theme';

type Props = {
  visible: boolean;
  userEmail: string | null;
  loading: boolean;
  privacyPolicyUrl?: string | null;
  onClose: () => void;
  onEditProfile: () => void;
  onOpenDebug: () => void;
  onOpenBlockedUsers: () => void;
  onLogout: () => void;
  onDeleteAccount?: () => void;
};

export function SettingsModal({
  visible,
  userEmail,
  loading,
  privacyPolicyUrl,
  onClose,
  onEditProfile,
  onOpenDebug,
  onOpenBlockedUsers,
  onLogout,
  onDeleteAccount,
}: Props) {
  const showPending = (title: string) => Alert.alert(title, '该功能正在完善中。');
  const clearLocalCache = () => {
    clearHubCache();
    Alert.alert('已清除', '本地缓存已清除。');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="关闭设置" accessibilityRole="button" />
        <View style={styles.cardOuter} pointerEvents="box-none">
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <Pressable onPress={onClose} hitSlop={12} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
                <Text style={styles.backText}>{'<'}</Text>
              </Pressable>
              <Text style={styles.title}>设置</Text>
              <View style={{ width: 42 }} />
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
              <View style={styles.accountCard}>
                <View style={styles.accountAvatar}>
                  <Text style={styles.accountAvatarText}>{(userEmail || '我').slice(0, 1).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.infoLabel}>你拥有着极具温柔的灵魂</Text>
                  <Text style={styles.infoValue} selectable>{userEmail ?? '我的社交信息、状态、资产等'}</Text>
                </View>
                <Text style={styles.arrow}>›</Text>
              </View>

              <Section title="账号">
                <SettingRow icon="♙" title="账户与安全" onPress={() => showPending('账户与安全')} />
                <SettingRow icon="◇" title="隐私与权限" onPress={() => showPending('隐私与权限')} />
                <SettingRow icon="⚑" title="关于青少年模式" onPress={() => showPending('关于青少年模式')} />
              </Section>

              <Section title="设置">
                <SettingRow icon="♬" title="消息通知" onPress={() => showPending('消息通知')} />
                <SettingRow icon="☼" title="通用设置" onPress={() => showPending('通用设置')} />
                <SettingRow icon="☽" title="夜间模式" onPress={() => showPending('夜间模式')} />
              </Section>

              <Section title="Soul">
                <SettingRow icon="?" title="帮助和反馈" onPress={() => showPending('帮助和反馈')} />
                <SettingRow icon="♡" title="安全中心" onPress={() => showPending('安全中心')} />
                <SettingRow icon="ⓘ" title="关于 Soul APP" value="v1.0.0" onPress={() => showPending('关于 Soul APP')} />
                <SettingRow icon="⌫" title="清除本地缓存" value="清理" onPress={clearLocalCache} />
              </Section>

              <Section title="当前应用">
                <SettingRow icon="☻" title="头像、昵称、简介" value="编辑" onPress={() => { onClose(); onEditProfile(); }} />
                <SettingRow icon="⊘" title="黑名单管理" value="查看" onPress={() => { onClose(); onOpenBlockedUsers(); }} />
                {privacyPolicyUrl ? (
                  <SettingRow icon="§" title="隐私政策" onPress={() => { void Linking.openURL(privacyPolicyUrl); }} />
                ) : null}
                <SettingRow icon="⌁" title="调试日志" onPress={() => { onClose(); onOpenDebug(); }} />
                {onDeleteAccount ? <SettingRow icon="!" title="注销账号" danger onPress={onDeleteAccount} /> : null}
              </Section>

              <Pressable
                onPress={onLogout}
                disabled={loading}
                style={({ pressed }) => [styles.logoutBtn, pressed && styles.pressed, loading && styles.disabled]}
              >
                {loading ? <ActivityIndicator color={C.primary} /> : <Text style={styles.logoutText}>退出登录</Text>}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

function SettingRow({ icon, title, value, danger, disabled, onPress }: { icon: string; title: string; value?: string; danger?: boolean; disabled?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text style={styles.rowIcon}>{icon}</Text>
      <Text style={[styles.rowTitle, danger && styles.rowTitleDanger]}>{title}</Text>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15, 23, 42, 0.22)' },
  cardOuter: { width: '100%', height: '92%', zIndex: 1 },
  card: {
    flex: 1,
    backgroundColor: '#F6F6F7',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 28 : 20,
    borderWidth: 1,
    borderColor: '#F9A8D4',
  },
  headerRow: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { width: 42, height: 42, alignItems: 'flex-start', justifyContent: 'center' },
  backText: { fontSize: 24, color: C.text, fontWeight: '900' },
  title: { fontSize: 19, fontWeight: '900', color: C.text },
  scrollContent: { paddingBottom: 8 },
  accountCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 12, marginBottom: 14 },
  accountAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#FDEAF3', alignItems: 'center', justifyContent: 'center' },
  accountAvatarText: { color: C.primary, fontSize: 16, fontWeight: '900' },
  infoLabel: { fontSize: 13, fontWeight: '900', color: C.text, marginBottom: 4 },
  infoValue: { fontSize: 11, color: C.muted, fontWeight: '700' },
  section: { marginBottom: 14 },
  sectionTitle: { fontSize: 12, color: '#B8B8C0', fontWeight: '900', marginBottom: 8, paddingLeft: 2 },
  sectionCard: { borderRadius: 16, backgroundColor: C.card, overflow: 'hidden' },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  rowIcon: { width: 28, color: '#8A8A95', fontSize: 16, fontWeight: '900' },
  rowTitle: { flex: 1, fontSize: 14, fontWeight: '900', color: C.text },
  rowTitleDanger: { color: C.danger },
  rowValue: { fontSize: 12, color: '#B8B8C0', fontWeight: '800', marginRight: 8 },
  arrow: { fontSize: 22, color: '#C4C4CC' },
  logoutBtn: { marginTop: 2, marginBottom: 12, borderRadius: 16, paddingVertical: 14, alignItems: 'center', backgroundColor: C.card },
  logoutText: { fontSize: 15, fontWeight: '900', color: C.text },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.78 },
});
