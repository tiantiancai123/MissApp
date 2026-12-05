import React from "react";
import {
  Modal,
  ScrollView,
  Pressable,
  StyleSheet,
} from "react-native";
import { PaperSafeAreaView as SafeAreaView } from "../components/Paper";
import { Text } from "../components/Paper";
import { documents, type DocumentKind } from "./documents";
import { C } from "../lib/theme";
export function LegalView({
  kind,
  onClose,
}: {
  kind: DocumentKind | null;
  onClose: () => void;
}) {
  if (!kind) return null;
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.root}>
        <Pressable onPress={onClose} accessibilityRole="button" style={s.back}>
          <Text style={s.title}>‹ {documents[kind].title}</Text>
        </Pressable>
        <ScrollView contentContainerStyle={s.content}>
          {documents[kind].sections.map(([title, body]) => (
            <React.Fragment key={title}>
              <Text style={s.heading}>{title}</Text>
              <Text style={s.body}>{body}</Text>
            </React.Fragment>
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "transparent" },
  back: { padding: 20 },
  title: { fontSize: 22, color: C.text },
  content: { padding: 24, paddingBottom: 60 },
  heading: { fontSize: 18, fontWeight: "700", color: C.text, marginBottom: 12 },
  body: { fontSize: 15, lineHeight: 26, color: C.muted, marginBottom: 24 },
});
