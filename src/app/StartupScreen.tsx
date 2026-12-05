import React from "react";
import { View } from "react-native";
import { PaperCanvas, Text, serif } from "../components/Paper";
import { C } from "../lib/theme";

export function StartupScreen() {
  return <PaperCanvas>
    <View testID="startup-preparation" style={{ flex: 1, justifyContent: "center", padding: 32, gap: 18 }}>
      <Text style={{ fontFamily: serif, fontSize: 42, fontStyle: "italic", color: C.primary }}>miss.</Text>
      <View style={{ height: 1, backgroundColor: C.border }} />
      <Text style={{ fontSize: 26 }}>周末，慢慢开始。</Text>
      <Text style={{ fontSize: 14, lineHeight: 24, color: C.muted }}>正在准备你的周末首页…</Text>
    </View>
  </PaperCanvas>;
}
