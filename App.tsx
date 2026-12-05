/* eslint-disable @typescript-eslint/no-require-imports -- Metro resolves bundled assets and consent-gated modules with require. */
import React from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { PrivacyGate } from "./src/privacy/PrivacyGate";

import { C } from "./src/lib/theme";
import { ErrorBoundary } from "./src/app/ErrorBoundary";

export default function App() {
  const { height } = useWindowDimensions();
  return (
    // RNGH 2.x：整棵树必须包在 GestureHandlerRootView 里，
    // 否则 Android 上 PanGestureHandler（右滑返回）会静默失效。
    <GestureHandlerRootView
      style={[styles.root, { height, maxHeight: height }]}
    >
      <ErrorBoundary>
        <PrivacyGate>
          {() => {
            // Delay network-capable modules until the user accepts.
            const { AppContent } = require("./src/app/AppContent");
            return <AppContent />;
          }}
        </PrivacyGate>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
});
