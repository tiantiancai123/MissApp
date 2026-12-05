import React from "react";
import {
  ActivityIndicator,

  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Text } from "../components/Paper";
import { Masthead, newsPhoto, serif, InkWear, PaperFrameWear } from "../components/Paper";
import { C } from "../lib/theme";
export const art = newsPhoto;
export function Hero({ title, subtitle }: { title: string; subtitle: string }) {
  return <View style={s.hero}>
    <Masthead />
    <Text style={s.title}>{title}</Text>
    <Text style={s.body}>{subtitle}</Text>
  </View>;
}
export function Button({
  title,
  onPress,
  secondary = false,
  busy = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.secondary,
        (disabled || busy) && { opacity: 0.5 },
        pressed && { opacity: 0.75 },
      ]}
    >
      {!secondary && <InkWear />}
      {busy ? (
        <ActivityIndicator color={secondary ? C.primary : "#FFF5DF"} />
      ) : (
        <Text style={[s.buttonText, { color: secondary ? C.text : "#FFF5DF" }]}>{title}</Text>
      )}
    </Pressable>
  );
}
export function Chips({
  values,
  selected,
  onSelect,
}: {
  values: string[];
  selected: string;
  onSelect: (v: string) => void;
}) {
  return (
    <View style={s.wrap}>
      {values.map((v) => (
        <Pressable
          key={v}
          accessibilityRole="button"
          accessibilityState={{ selected: v === selected }}
          onPress={() => onSelect(v)}
          style={[s.chip, v === selected && s.chipActive]}
        >
          <Text style={{ color: C.text }}>{v}</Text>
        </Pressable>
      ))}
    </View>
  );
}
export function Field({
  label,
  value,
  onChange,
  placeholder,
  numeric = false,
  disabled = false,
  secure = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  numeric?: boolean;
  disabled?: boolean;
  secure?: boolean;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        editable={!disabled}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={C.placeholder}
        keyboardType={numeric ? "decimal-pad" : "default"}
        secureTextEntry={secure}
        style={s.input}
      />
    </View>
  );
}
export function Card({ children }: { children: React.ReactNode }) {
  return <View style={s.card}><PaperFrameWear />{children}</View>;
}
export const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "transparent" },
  page: { padding: 20, paddingBottom: 40, gap: 18 },
  hero: { paddingVertical: 12, minHeight: 140, justifyContent: "center", gap: 10 },
  logo: { fontSize: 27, fontStyle: "italic", fontWeight: "700", color: C.text },
  title: { fontFamily: serif, fontSize: 30, fontWeight: "600", color: C.text },
  heading: { fontFamily: serif, fontSize: 21, fontWeight: "600", color: C.text },
  body: { fontSize: 14, lineHeight: 23, color: C.muted },
  label: { fontSize: 15, fontWeight: "600", color: C.text },
  card: {
    backgroundColor: C.card,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: C.border,
    padding: 20,
    gap: 14,
  },
  button: {
    backgroundColor: C.primary,
    borderRadius: 3,
    minHeight: 48,
    paddingHorizontal: 20,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  secondary: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  buttonText: { fontSize: 15, fontWeight: "600", color: C.text },
  wrap: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: {
    backgroundColor: C.inputBg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 3,
  },
  chipActive: { backgroundColor: C.primaryLight },
  input: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 3,
    padding: 13,
    fontSize: 15,
    color: C.text,
    backgroundColor: C.inputBg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  error: { color: C.danger, lineHeight: 23 },
  link: { color: C.primary, paddingVertical: 6 },
  image: { height: 155, width: "100%", borderRadius: 3 },
  divider: { height: 1, backgroundColor: C.border },
  small: { fontSize: 12, lineHeight: 19, color: C.muted },
});
