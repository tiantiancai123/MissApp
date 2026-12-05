import { TransportField } from "../weekend/TransportField";
import { Image } from "../components/CachedImage";
import React, { useEffect, useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { PaperSafeAreaView as SafeAreaView } from "../components/Paper";
import { Text } from "../components/Paper";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../lib/supabase";
import {
  getCachedProfile,
  loadProfile,
  type Profile,
  updateProfile,
} from "../lib/profileApi";
import { Hero, Card, Button, Field, s } from "../weekend/ui";
import { PermissionCenter } from "../privacy/PermissionCenter";
import { type Transport } from "../weekend/model";
import { contact } from "../privacy/documents";
import { C } from "../lib/theme";
import { CityField, InterestField } from '../weekend/PlannerFields';
import { parseInterests, PLANNER_DEFAULTS, readPlannerPreferences } from '../weekend/plannerPreferences';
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
export function MyScreen(p: Props) {
  const [profile, setProfile] = useState<Profile | null>(() =>
    getCachedProfile(supabase, p.userId),
  );
  const [counts, setCounts] = useState({ plans: 0, done: 0 });
  const [modal, setModal] = useState<"preferences" | null>(null);
  const [permission, setPermission] = useState(false);
  const [profileOptions, setProfileOptions] = useState(false);
  const [city, setCity] = useState("");
  const [interests, setInterests] = useState("");
  const [transport, setTransport] = useState<Transport>("transit");
  const [profileError, setProfileError] = useState("");
  useEffect(() => {
    let alive = true;
    loadProfile(supabase, p.userId)
      .then((result) => {
        if (alive) {
          setProfile(result.profile);
          setProfileError(result.error?.message || "");
        }
      })
      .catch(() => {
        if (alive) setProfileError("资料读取失败，请稍后重试");
      });
    void (async () => {
      const [plans, done] = await Promise.all([
        supabase.from("saved_plans").select("id", {count:"exact",head:true}).eq("user_id",p.userId),
        supabase.from("saved_plans").select("id", {count:"exact",head:true}).eq("user_id",p.userId).eq("status","completed"),
      ]);
      if (alive && !plans.error && !done.error) setCounts({plans:plans.count || 0,done:done.count || 0});
    })().catch(() => {});
    AsyncStorage.getItem(`@miss/preferences/${p.userId}`)
      .then((raw) => {
        if (raw && alive) {
          const v = JSON.parse(raw);
          setCity(v.city || "");
          setInterests(v.interests || "");
          setTransport(v.transport || "transit");
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [p.userId]);
  async function savePreferences() {
    try {
      await AsyncStorage.setItem(
        `@miss/preferences/${p.userId}`,
        JSON.stringify({ city, interests, transport }),
      );
      const previous = readPlannerPreferences(await AsyncStorage.getItem(`miss:planner-preferences:${p.userId}`));
      await AsyncStorage.setItem(`miss:planner-preferences:${p.userId}`, JSON.stringify({ ...PLANNER_DEFAULTS, ...previous, transport, interests: parseInterests(interests) }));
      setModal(null);
    } catch {
      Alert.alert("保存失败", "请稍后重试");
    }
  }
  async function toggleProfile() {
    const next = profile?.visibility === "hidden" ? "public" : "hidden";
    const { error } = await updateProfile(supabase, p.userId, {
      visibility: next,
    });
    if (error) Alert.alert("修改失败", error.message);
    else if (profile) setProfile({ ...profile, visibility: next });
  }
  return (
    <View style={{ gap: 18 }}>
      <Hero title="我的" subtitle="把喜欢的日子，慢慢收藏。" />
      <Card>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="修改头像与资料"
          onPress={p.onOpenEditProfile}
          style={s.row}
        >
          {profile?.avatar_url ? (
            <Image
              source={{ uri: profile.avatar_url }}
              style={{ width: 64, height: 64, borderRadius: 32 }}
            />
          ) : (
            <Text style={{ fontSize: 32, color: C.primary }}>☀</Text>
          )}
          <View style={{ flex: 1 }}>
            <Text style={s.heading}>{profile?.user_name || "周末的你"}</Text>
            <Text style={s.body}>
              {profile?.bio || "一个人，也认真过周末。"}
            </Text>
          </View>
        </Pressable>
        <Button title="编辑资料 ›" secondary onPress={p.onOpenEditProfile} />
        <Text style={s.body}>
          {counts.plans} 条已保存行程 · {counts.done} 次已结束出行
        </Text>
        {!!profileError && <Text style={s.error}>{profileError}</Text>}
      </Card>
      <View style={s.wrap}>
        {[
          {
            title: "收藏路线",
            sub: "保存的周末安排",
            action: p.onOpenSavedPlans,
          },
          {
            title: "我的足迹",
            sub: "只看我的照片与记录",
            action: p.onOpenFootprints,
          },
        ].map((x) => (
          <Pressable
            key={x.title}
            onPress={x.action}
            style={[s.card, { width: "48%", minHeight: 110 }]}
          >
            <Text style={s.label}>{x.title}</Text>
            <Text style={s.small}>{x.sub}</Text>
          </Pressable>
        ))}
      </View>
      <Card>
        <Text style={s.heading}>让安排更懂你</Text>
        <Button
          title="兴趣、常用城市与交通方式 ›"
          secondary
          onPress={() => setModal("preferences")}
        />
        <Button title="个人主页可见性 ›" secondary onPress={() => setProfileOptions(v => !v)} />
        {profileOptions && <View>
        <Button
          title={`个人主页：${profile?.visibility === "hidden" ? "隐藏" : "公开"} · 点击切换`}
          secondary
          onPress={() => {
            void toggleProfile();
          }}
        />
        <Text style={s.small}>
          隐藏主页不撤销已经公开的同行邀请，请在对应行程中关闭邀请。不会公开实时位置。
        </Text>
        </View>}
        <Button
          title="隐私与系统权限 ›"
          secondary
          onPress={() => setPermission(true)}
        />
        <Button
          title="协议、账号安全与设置 ›"
          secondary
          onPress={p.onOpenSettings}
        />
      </Card>
      <Text style={[s.body, { textAlign: "center" }]}>
        按自己的节奏，过喜欢的周末。
      </Text>
      <PermissionCenter
        visible={permission}
        onClose={() => setPermission(false)}
      />
      <Modal
        visible={modal !== null}
        animationType="slide"
        onRequestClose={() => setModal(null)}
      >
        <SafeAreaView style={s.root}>
          <ScrollView contentContainerStyle={s.page}>
            <Button
              title="‹ 返回我的"
              secondary
              onPress={() => setModal(null)}
            />

              <>
                <Hero
                  title="你的出游偏好"
                  subtitle="仅保存在当前设备，随时可以修改。"
                />
                <CityField value={city} onChange={setCity} />
                <InterestField value={parseInterests(interests)} onChange={items => setInterests(items.join('|'))} />
                <TransportField value={transport} onChange={setTransport} />
                <Button
                  title="保存偏好"
                  onPress={() => {
                    void savePreferences();
                  }}
                />
              </>

          </ScrollView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}
