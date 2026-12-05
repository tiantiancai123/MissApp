import { LegalView } from "../privacy/LegalView";
import { PermissionCenter } from "../privacy/PermissionCenter";
import type { DocumentKind } from "../privacy/documents";
import { withdrawConsent } from "../privacy/PrivacyGate";
import { supabase } from "../lib/supabase";
import { clearMatchesCache } from "../lib/matchesCache";
import { clearMessagesCache } from "../lib/messagesCache";
import { clearSavedPlansCache } from "../lib/savedPlansCache";
import {
  clearLocationCache,
  stopBackgroundLocation,
} from "../lib/locationTask";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "./Paper";
import { clearHubCache } from "../lib/hubCache";
import { clearPrivateCache } from "../privacy/clearPrivateCache";
import { SHOW_DEBUG_UI } from "../lib/debugUi";
import { C } from "../lib/theme";
import * as Application from "expo-application";
import Constants from "expo-constants";

const APP_VERSION = `v${Application.nativeApplicationVersion || Constants.expoConfig?.version || "—"}`;
const termsUrl =
  (process.env.EXPO_PUBLIC_TERMS_URL &&
    process.env.EXPO_PUBLIC_TERMS_URL.trim()) ||
  undefined;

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
  const [doc, setDoc] = useState<DocumentKind | null>(null);
  const [permissions, setPermissions] = useState(false);
  const clearLocalCache = async () => {
    clearHubCache();
    clearMatchesCache();
    clearMessagesCache();
    clearSavedPlansCache();
    await clearLocationCache();
    await clearPrivateCache();
    Alert.alert("已清除", "本地缓存已清除。");
  };

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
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
            <View testID="settings-sheet" style={styles.card}>
              <View style={styles.headerRow}>
                <Pressable
                  onPress={onClose}
                  accessibilityRole="button"
                  accessibilityLabel="返回我的"
                  hitSlop={12}
                  style={({ pressed }) => [
                    styles.backBtn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.backText}>{"<"}</Text>
                </Pressable>
                <Text style={styles.title}>设置</Text>
                <View style={{ width: 42 }} />
              </View>

              <ScrollView
                style={{ flex: 1, minHeight: 0 }}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
              >
                <View style={styles.accountCard}>
                  <View style={styles.accountAvatar}>
                    <Text style={styles.accountAvatarText}>
                      {(userEmail || "我").slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={styles.infoLabel}>{userEmail || "我"}</Text>
                  </View>
                </View>

                {/*
                未实现的入口（账户与安全 / 隐私与权限 / 青少年模式 / 消息通知 / 通用设置 /
                夜间模式 / 帮助和反馈 / 安全中心）已整体移除：
                "功能正在完善中" 的占位项是 Apple 2.1 的典型拒审点，做完一个放一个。
              */}
                <Section title="账号">
                  <SettingRow
                    icon="☻"
                    title="头像、昵称、简介"
                    value="编辑"
                    onPress={() => {
                      onClose();
                      onEditProfile();
                    }}
                  />
                  <SettingRow
                    icon="⊘"
                    title="黑名单管理"
                    value="查看"
                    onPress={() => {
                      onClose();
                      onOpenBlockedUsers();
                    }}
                  />
                </Section>

                <Section title="Miss">
                  <SettingRow icon="ⓘ" title="关于 Miss" value={APP_VERSION} />
                  <SettingRow
                    icon="¶"
                    title="用户协议"
                    onPress={() => setDoc("terms")}
                  />
                  <SettingRow
                    icon="§"
                    title="隐私政策"
                    onPress={() => setDoc("privacy")}
                  />
                  <SettingRow
                    icon="☷"
                    title="第三方服务与权限清单"
                    onPress={() => setDoc("permissions")}
                  />
                  <SettingRow
                    icon="⚙"
                    title="管理系统权限"
                    onPress={() => setPermissions(true)}
                  />
                  <SettingRow
                    icon="↶"
                    title="撤回基础服务同意"
                    onPress={() =>
                      Alert.alert(
                        "撤回同意？",
                        "将退出当前账号并停止联网会话。云端内容不会自动删除，可先选择注销账号。",
                        [
                          { text: "取消", style: "cancel" },
                          {
                            text: "撤回并退出",
                            onPress: async () => {
                              await stopBackgroundLocation();
                              await supabase.auth.signOut({ scope: "local" });
                              await clearLocalCache();
                              onClose();
                              await withdrawConsent();
                            },
                          },
                        ],
                      )
                    }
                  />
                  <SettingRow
                    icon="⌫"
                    title="清除本地缓存"
                    value="清理"
                    onPress={clearLocalCache}
                  />
                  {SHOW_DEBUG_UI ? (
                    <SettingRow
                      icon="⌁"
                      title="调试日志"
                      onPress={() => {
                        onClose();
                        onOpenDebug();
                      }}
                    />
                  ) : null}
                  {onDeleteAccount ? (
                    <SettingRow
                      icon="!"
                      title="注销账号"
                      danger
                      onPress={onDeleteAccount}
                    />
                  ) : null}
                </Section>

                <Pressable
                  onPress={onLogout}
                  disabled={loading}
                  style={({ pressed }) => [
                    styles.logoutBtn,
                    pressed && styles.pressed,
                    loading && styles.disabled,
                  ]}
                >
                  {loading ? (
                    <ActivityIndicator color={C.primary} />
                  ) : (
                    <Text style={styles.logoutText}>退出登录</Text>
                  )}
                </Pressable>
              </ScrollView>
            </View>
          </View>
        </View>
      </Modal>
      <LegalView kind={doc} onClose={() => setDoc(null)} />
      <PermissionCenter
        visible={permissions}
        onClose={() => setPermissions(false)}
      />
    </>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

function SettingRow({
  icon,
  title,
  value,
  danger,
  disabled,
  onPress,
}: {
  icon: string;
  title: string;
  value?: string;
  danger?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      onPress={onPress}
      disabled={disabled || !onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text style={styles.rowIcon}>{icon}</Text>
      <Text style={[styles.rowTitle, danger && styles.rowTitleDanger]}>
        {title}
      </Text>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      {onPress ? <Text style={styles.arrow}>›</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15, 23, 42, 0.22)",
  },
  cardOuter: { width: "100%", height: "92%", zIndex: 1 },
  card: {
    flex: 1,
    backgroundColor: C.modal,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: Platform.OS === "ios" ? 28 : 20,
    borderWidth: 1,
    borderColor: C.border,
  },
  headerRow: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backBtn: {
    width: 42,
    height: 42,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  backText: { fontSize: 24, color: C.text, fontWeight: "900" },
  title: { fontSize: 19, fontWeight: "900", color: C.text },
  scrollContent: { paddingBottom: 8 },
  accountCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.card,
    borderRadius: 3,
    padding: 12,
    marginBottom: 14,
  },
  accountAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  accountAvatarText: { color: C.primary, fontSize: 16, fontWeight: "900" },
  infoLabel: { fontSize: 14, fontWeight: "700", color: C.text },
  section: { marginBottom: 14 },
  sectionTitle: {
    fontSize: 12,
    color: C.muted,
    fontWeight: "900",
    marginBottom: 8,
    paddingLeft: 2,
  },
  sectionCard: {
    borderRadius: 3,
    backgroundColor: C.card,
    overflow: "hidden",
  },
  row: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  rowIcon: { width: 28, color: C.muted, fontSize: 16, fontWeight: "900" },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: "700", color: C.text },
  rowTitleDanger: { color: C.danger },
  rowValue: { fontSize: 12, color: C.muted, fontWeight: "800", marginRight: 8 },
  arrow: { fontSize: 22, color: C.muted },
  logoutBtn: {
    marginTop: 2,
    marginBottom: 12,
    borderRadius: 3,
    paddingVertical: 14,
    alignItems: "center",
    backgroundColor: C.card,
  },
  logoutText: { fontSize: 15, fontWeight: "900", color: C.text },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.78 },
});
