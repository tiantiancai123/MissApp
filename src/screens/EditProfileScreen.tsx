import { requestPhotoPermission } from "../privacy/permissions";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import { Text } from "../components/Paper";
import { Image } from "../components/CachedImage";
import * as ImagePicker from "expo-image-picker";
import { supabase } from "../lib/supabase";
import {
  getCachedProfile,
  loadProfile,
  updateProfile,
  uploadAvatar,
  type Profile,
} from "../lib/profileApi";
import { C } from "../lib/theme";

type Props = {
  userId: string;
  onBack: () => void;
  onSaved?: () => void;
};

export function EditProfileScreen({ userId, onBack, onSaved }: Props) {
  const initial = getCachedProfile(supabase, userId);
  const [profile, setProfile] = useState<Profile | null>(initial);
  const [userName, setUserName] = useState(initial?.user_name || "");
  const [bio, setBio] = useState(initial?.bio || "");
  const [ipLocation, setIpLocation] = useState(initial?.ip_location || "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    initial?.avatar_url || null,
  );
  const [hidden, setHidden] = useState(initial?.visibility === "hidden");
  const [loading, setLoading] = useState(!initial);
  const [loadError, setLoadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    loadProfile(supabase, userId)
      .then(({ profile: p, error }) => {
        if (!alive) return;
        if (error || !p) {
          setLoadError(error?.message || "资料暂未加载，请返回后重试");
          return;
        }
        setProfile(p);
        setUserName(p.user_name || "");
        setBio(p.bio || "");
        setIpLocation(p.ip_location || "");
        setAvatarUrl(p.avatar_url);
        setHidden(p.visibility === "hidden");
      })
      .catch(() => {
        if (alive) setLoadError("网络连接失败，请返回后重试");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  async function pickAvatar() {
    if (uploading || saving) return;
    setUploading(true);
    try {
      const perm = await requestPhotoPermission();
      if (!perm.granted) {
        Alert.alert("需要相册权限", "请到系统设置中允许应用访问相册。");
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.8,
        // Android uses selected-file access; avoid the old native crop activity.
        allowsEditing: Platform.OS === "ios",
        aspect: [1, 1],
      });
      if (res.canceled || !res.assets?.[0]) return;
      const { url, error } = await uploadAvatar(
        supabase,
        userId,
        res.assets[0].uri,
      );
      if (error || !url) throw error || new Error("头像上传未完成");
      const result = await updateProfile(supabase, userId, { avatar_url: url });
      if (result.error) throw result.error;
      setAvatarUrl(url);
      onSaved?.();
      Alert.alert("头像已更新", "新头像已保存。");
    } catch (e) {
      Alert.alert(
        "头像未更新",
        e instanceof Error ? e.message : "选择或上传失败，请重试",
      );
    } finally {
      setUploading(false);
    }
  }

  async function onSave() {
    if (saving || uploading || !profile) return;
    setSaving(true);
    try {
      let { error } = await updateProfile(supabase, userId, {
        user_name: userName.trim() || null,
        bio: bio.trim() || null,
        avatar_url: avatarUrl,
        visibility: hidden ? "hidden" : "public",
      });
      if (error?.message?.includes("ip_location")) {
        const fallback = await updateProfile(supabase, userId, {
          user_name: userName.trim() || null,
          bio: bio.trim() || null,
          avatar_url: avatarUrl,
          visibility: hidden ? "hidden" : "public",
        });
        error = fallback.error;
      }
      setSaving(false);
      if (error) {
        Alert.alert("保存失败", error.message);
        return;
      }
      Alert.alert("已保存 🌸", "资料更新成功", [
        {
          text: "好的",
          onPress: () => {
            onSaved?.();
            onBack();
          },
        },
      ]);
    } catch (e) {
      Alert.alert(
        "保存失败",
        e instanceof Error ? e.message : "请检查网络后重试",
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading)
    return (
      <View style={styles.center}>
        <Pressable onPress={onBack}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <ActivityIndicator color={C.primary} />
        <Text>正在读取资料…</Text>
      </View>
    );

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.topBar}>
        <Pressable
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <Text style={styles.backText}>{"<"}</Text>
        </Pressable>
        <Text style={styles.title}>编辑资料</Text>
        <View style={{ width: 50 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* 头像 */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="选择新头像"
          onPress={pickAvatar}
          disabled={uploading || saving || !profile}
          style={styles.avatarWrap}
        >
          {avatarUrl ? (
            <Image fullSize source={{ uri: avatarUrl }} style={styles.avatarImg} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarPlaceholderText}>
                {(userName || "?").slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}
          <View style={styles.avatarEditBadge}>
            {uploading ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.avatarEditBadgeText}>📷</Text>
            )}
          </View>
        </Pressable>
        <Text style={styles.avatarHint}>
          {uploading ? "正在处理头像，请稍候…" : "点击更换头像，选择后自动保存"}
        </Text>
        {!!loadError && <Text style={{ color: C.danger }}>{loadError}</Text>}

        {/* 昵称 */}
        <View style={styles.field}>
          <Text style={styles.label}>昵称</Text>
          <TextInput
            style={styles.input}
            value={userName}
            onChangeText={setUserName}
            placeholder="给自己起个名字"
            placeholderTextColor={C.muted}
            maxLength={24}
          />
        </View>

        {/* 个性签名 */}
        <View style={styles.field}>
          <Text style={styles.label}>个性签名</Text>
          <TextInput
            style={[styles.input, { height: 90, textAlignVertical: "top" }]}
            value={bio}
            onChangeText={setBio}
            placeholder="用一两句话介绍一下自己（对方能看到）"
            placeholderTextColor={C.muted}
            multiline
            maxLength={120}
          />
          <Text style={styles.counter}>{bio.length}/120</Text>
        </View>

        <View style={styles.infoField}>
          <Text style={styles.label}>IP属地</Text>
          <Text style={styles.infoValue}>{ipLocation || "暂未设置"}</Text>
          <Text style={styles.switchHint}>
            IP属地由系统根据登录网络自动识别，不支持手动修改。
          </Text>
        </View>

        {/* 隐身模式 */}
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>隐身模式</Text>
            <Text style={styles.switchHint}>
              开启后你今天的打卡不参与匹配，别人也看不到你的主页
            </Text>
          </View>
          <Switch
            value={hidden}
            onValueChange={setHidden}
            trackColor={{ false: C.border, true: C.primaryLight }}
            thumbColor={hidden ? C.primary : "#f4f4f5"}
          />
        </View>

        <Pressable
          onPress={onSave}
          disabled={saving || uploading || !profile}
          style={({ pressed }) => [
            styles.saveBtn,
            pressed && styles.pressed,
            saving && { opacity: 0.7 },
          ]}
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.saveBtnText}>保存</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "transparent" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    paddingTop: 12,
  },
  backText: { fontSize: 16, fontWeight: "600", color: C.primary },
  title: { fontSize: 18, fontWeight: "700", color: C.text },
  avatarWrap: {
    alignSelf: "center",
    marginTop: 8,
    marginBottom: 8,
    position: "relative",
  },
  avatarImg: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: C.primaryLight,
  },
  avatarPlaceholder: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: C.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarPlaceholderText: { fontSize: 40, color: C.primary, fontWeight: "700" },
  avatarEditBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 32,
    height: 32,
    borderRadius: 3,
    backgroundColor: C.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#fff",
  },
  avatarEditBadgeText: { fontSize: 14, color: "#fff" },
  avatarHint: {
    textAlign: "center",
    color: C.muted,
    fontSize: 12,
    marginBottom: 18,
  },
  field: { marginBottom: 16 },
  label: { fontSize: 13, fontWeight: "700", color: C.text, marginBottom: 8 },
  input: {
    backgroundColor: C.inputBg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === "ios" ? 12 : 10,
    fontSize: 15,
    color: C.text,
  },
  counter: {
    alignSelf: "flex-end",
    fontSize: 11,
    color: C.muted,
    marginTop: 4,
  },
  infoField: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  infoValue: {
    fontSize: 15,
    color: C.primary,
    fontWeight: "800",
    marginBottom: 4,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    padding: 14,
    marginTop: 4,
  },
  switchHint: { fontSize: 12, color: C.muted, marginTop: 4, lineHeight: 18 },
  saveBtn: {
    marginTop: 24,
    backgroundColor: C.primary,
    borderRadius: 3,
    paddingVertical: 14,
    alignItems: "center",
  },
  saveBtnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  pressed: { opacity: 0.85 },
});
