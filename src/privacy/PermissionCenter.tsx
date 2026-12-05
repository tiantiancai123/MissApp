import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { PaperSafeAreaView as SafeAreaView } from "../components/Paper";
import { Text } from "../components/Paper";
import * as Location from "expo-location";
import * as ImagePicker from "expo-image-picker";
import { C } from "../lib/theme";
import {
  requestLocationPermission,
  requestPhotoPermission,
} from "./permissions";
export function PermissionCenter({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const [location, setLocation] = useState("未读取");
  const [photo, setPhoto] = useState("未读取");
  const refresh = useCallback(async () => {
    const [l, p] = await Promise.all([
      Location.getForegroundPermissionsAsync(),
      Platform.OS === "android"
        ? Promise.resolve({ granted: false, accessPrivileges: undefined })
        : ImagePicker.getMediaLibraryPermissionsAsync(),
    ]);
    setLocation(l.granted ? "已允许" : "未允许");
    setPhoto(
      Platform.OS === "android"
        ? "由系统选择器逐张授权"
        : p.granted
          ? p.accessPrivileges === "limited"
            ? "仅选定照片"
            : "已允许"
          : "未允许",
    );
  }, []);
  useEffect(() => {
    if (!visible) return;
    refresh().catch(() => {});
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh().catch(() => {});
    });
    return () => sub.remove();
  }, [visible, refresh]);
  const settings = () =>
    Linking.openSettings().catch(() =>
      Alert.alert("请打开系统设置", "在应用管理 → Miss → 权限中调整。"),
    );
  return (
    <Modal visible={visible} onRequestClose={onClose} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: "transparent" }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 20 }}>
          <Pressable onPress={onClose}>
            <Text style={{ fontSize: 24, color: C.text }}>‹ 隐私与权限</Text>
          </Pressable>
          {[
            {
              title: "前台位置",
              value: location,
              body: "定位起点、搜索附近和打卡。拒绝后可手动选择地点生成方案，或查看已有行程。",
              request: requestLocationPermission,
            },
            {
              title: "照片",
              value: photo,
              body: "仅在选择头像或发布图片时使用。",
              request: requestPhotoPermission,
            },
          ].map((row) => (
            <View
              key={row.title}
              style={{
                backgroundColor: C.card,
                padding: 20,
                borderRadius: 3,
                gap: 12,
              }}
            >
              <Text style={{ fontSize: 18, color: C.text }}>
                {row.title} · {row.value}
              </Text>
              <Text style={{ color: C.muted, lineHeight: 24 }}>{row.body}</Text>
              <Pressable
                onPress={async () => {
                  if (row.title === "照片" && Platform.OS === "android") {
                    Alert.alert(
                      "按需选择照片",
                      "修改头像或发布图片时会打开系统选择器，只读取你选中的图片，无需授予整个相册权限。",
                    );
                    return;
                  }
                  try {
                    await row.request();
                    await refresh();
                  } catch {
                    Alert.alert("暂时无法读取权限", "请在系统设置中检查权限。");
                  }
                }}
              >
                <Text style={{ color: C.primary }}>
                  {row.title === "照片" && Platform.OS === "android"
                    ? "了解照片选择方式"
                    : "申请权限"}
                </Text>
              </Pressable>
              <Pressable onPress={settings}>
                <Text style={{ color: C.primary }}>去系统设置管理或撤回 ›</Text>
              </Pressable>
            </View>
          ))}
          <Text style={{ color: C.muted, lineHeight: 26 }}>
            后台定位：不启用。{"\n"}
            相机、通讯录、麦克风、电话、通知推送：本版本不使用。{"\n"}
            诊断上报：关闭。{"\n"}
            系统授权与同意隐私政策相互独立，你可以随时撤回可选权限。
          </Text>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
