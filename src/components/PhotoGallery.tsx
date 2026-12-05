import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { PaperSafeAreaView as SafeAreaView } from "./Paper";
import { Text } from "./Paper";
import { Image } from "./CachedImage";
import { C } from "../lib/theme";

function Photo({ uri, fullSize = false }: { uri: string; fullSize?: boolean }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (state !== "loading") return;
    const timer = setTimeout(() => setState("error"), fullSize ? 30000 : 15000);
    return () => clearTimeout(timer);
  }, [state, fullSize, attempt]);
  return (
    <View style={fullSize ? styles.full : styles.tile}>
      {state !== "error" && (
        <Image
          key={attempt}
          source={{ uri }}
          fullSize={fullSize}
          style={StyleSheet.absoluteFillObject}
          contentFit={fullSize ? "contain" : "cover"}
          onLoad={() => setState("ready")}
          onError={() => setState("error")}
        />
      )}
      {state === "loading" && (
        <View pointerEvents="none" style={styles.overlay}>
          <ActivityIndicator color={C.primary} />
        </View>
      )}
      {state === "error" && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="重新加载图片"
          style={styles.overlay}
          onPress={(event) => {
            event.stopPropagation();
            setState("loading");
            setAttempt((n) => n + 1);
          }}
        >
          <Text style={styles.retry}>图片加载失败{"\n"}点击重试</Text>
        </Pressable>
      )}
    </View>
  );
}
export function PhotoGallery({ urls }: { urls: string[] }) {
  const [index, setIndex] = useState<number | null>(null);
  return (
    <>
      <FlatList
        horizontal
        data={urls}
        keyExtractor={(uri, i) => `${i}:${uri}`}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={3}
        showsHorizontalScrollIndicator={false}
        style={{ marginTop: 8 }}
        renderItem={({ item, index: i }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`查看第${i + 1}张大图`}
            onPress={() => setIndex(i)}
            style={{ marginRight: 8 }}
          >
            <Photo uri={item} />
          </Pressable>
        )}
      />
      <Modal
        visible={index !== null}
        animationType="fade"
        onRequestClose={() => setIndex(null)}
      >
        <SafeAreaView style={styles.viewer}>
          <View style={styles.toolbar}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setIndex(null)}
            >
              <Text style={styles.control}>关闭大图</Text>
            </Pressable>
            <Text style={styles.control}>
              {index === null ? "" : `${index + 1} / ${urls.length}`}
            </Text>
          </View>
          {index !== null && (
            <ScrollView
              key={urls[index]}
              style={{ flex: 1 }}
              contentContainerStyle={{ flexGrow: 1 }}
              minimumZoomScale={1}
              maximumZoomScale={3}
              centerContent
            >
              <Photo key={urls[index]} uri={urls[index]} fullSize />
            </ScrollView>
          )}
          <View style={styles.toolbar}>
            <Pressable
              accessibilityRole="button"
              disabled={index === null || index === 0}
              onPress={() => setIndex((i) => Math.max(0, (i || 0) - 1))}
            >
              <Text style={styles.control}>上一张</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={index === null || index === urls.length - 1}
              onPress={() =>
                setIndex((i) => Math.min(urls.length - 1, (i || 0) + 1))
              }
            >
              <Text style={styles.control}>下一张</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
  tile: {
    width: 150,
    height: 150,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: C.inputBg,
  },
  full: { flex: 1, minHeight: 360, backgroundColor: "#171513" },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
  },
  retry: {
    color: C.primary,
    textAlign: "center",
    backgroundColor: "transparent",
    padding: 10,
    borderRadius: 8,
  },
  viewer: { flex: 1, backgroundColor: "#171513" },
  toolbar: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 20,
  },
  control: { color: "#fff", fontSize: 16, padding: 8 },
});
