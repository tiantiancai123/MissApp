/* eslint-disable @typescript-eslint/no-require-imports -- Metro resolves bundled assets and consent-gated modules with require. */
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { PaperCanvas, Text } from "../components/Paper";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LEGAL_VERSION, type DocumentKind } from "./documents";
import { LegalView } from "./LegalView";
import { C } from "../lib/theme";
export const CONSENT_KEY = "@miss/privacy-consent";
let revoke: (() => void) | undefined;
export async function withdrawConsent() {
  await AsyncStorage.removeItem(CONSENT_KEY);
  revoke?.();
}
export function PrivacyGate({ children }: { children: () => React.ReactNode }) {
  const [accepted, setAccepted] = useState<boolean | null>(null);
  const [doc, setDoc] = useState<DocumentKind | null>(null);
  const [guest, setGuest] = useState(false);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(CONSENT_KEY)
      .then((v) => {
        if (live) setAccepted(v === LEGAL_VERSION);
      })
      .catch(() => {
        if (live) setAccepted(false);
      });
    revoke = () => setAccepted(false);
    return () => {
      live = false;
      revoke = undefined;
    };
  }, []);
  if (accepted === null)
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator color={C.primary} />
      </View>
    );
  if (accepted) return <>{children()}</>;
  return (
    <PaperCanvas>
    <ScrollView
      style={{ flex: 1, backgroundColor: "transparent" }}
      contentContainerStyle={{ padding: 28, paddingTop: 64, gap: 18 }}
    >
      <Text style={{ fontSize: 36, color: C.text }}>miss.</Text>
      <Image
        source={require("../../assets/newsprint-cafe.jpg")}
        style={{ height: 200, width: "100%", borderRadius: 3 }}
      />
      <Text style={{ fontSize: 28, color: C.text }}>
        {guest ? "按自己的节奏，过周末" : "欢迎来到 Miss"}
      </Text>
      <Text style={{ color: C.muted, lineHeight: 26 }}>
        输入时间和预算，安排一个人的周末。登录后可保存行程，也可以自愿邀请同行。定位和照片仅在使用相应功能时申请，拒绝可继续使用其他功能。
      </Text>
      {guest && (
        <Text style={{ color: C.muted, lineHeight: 26 }}>
          当前为离线浏览：半天可以安排散步、看展和阅读，记得留出交通与休息时间。联网搜索、保存和同行需要阅读并同意服务说明。
        </Text>
      )}
      {(["privacy", "terms", "permissions"] as DocumentKind[]).map(
        (kind, i) => (
          <Pressable key={kind} onPress={() => setDoc(kind)}>
            <Text style={{ color: C.primary, paddingVertical: 8 }}>
              {["阅读隐私政策", "阅读用户协议", "权限与第三方服务清单"][i]} ›
            </Text>
          </Pressable>
        ),
      )}
      <Pressable
        accessibilityRole="button"
        onPress={async () => {
          try {
            await AsyncStorage.setItem(CONSENT_KEY, LEGAL_VERSION);
            setAccepted(true);
          } catch {
            Alert.alert("保存失败", "请重试，尚未启用联网服务。");
          }
        }}
        style={{
          backgroundColor: C.primaryLight,
          borderRadius: 3,
          padding: 18,
        }}
      >
        <Text style={{ color: C.text, textAlign: "center", fontSize: 17 }}>
          同意协议与政策，进入 Miss
        </Text>
      </Pressable>
      <Pressable onPress={() => setGuest(true)}>
        <Text style={{ color: C.muted, textAlign: "center", padding: 12 }}>
          暂不同意，离线看看
        </Text>
      </Pressable>
      <LegalView kind={doc} onClose={() => setDoc(null)} />
    </ScrollView>
    </PaperCanvas>
  );
}
