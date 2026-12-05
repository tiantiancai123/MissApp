import React from 'react';
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./Paper";
import { C } from '../lib/theme';

export const CHAT_BACKGROUND_PRESETS = {
  default: "transparent",
  mint: '#E9E4D2',
  blue: '#E0DFD7',
  green: '#DDDCC4',
  paper: '#F2E8D3',
} as const;

export type ChatBackgroundPreset = keyof typeof CHAT_BACKGROUND_PRESETS;

type Props = {
  visible: boolean;
  value: ChatBackgroundPreset;
  onSelect: (preset: ChatBackgroundPreset) => void;
  onClose: () => void;
};

const OPTIONS: Array<{ key: ChatBackgroundPreset; label: string }> = [
  { key: 'default', label: '旧报纸' },
  { key: 'mint', label: '淡苔纸' },
  { key: 'blue', label: '灰蓝纸' },
  { key: 'green', label: '橄榄纸' },
  { key: 'paper', label: '素牛皮纸' },
];

export function ChatBackgroundModal({ visible, value, onSelect, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.card}>
          <Text style={styles.title}>设置聊天背景</Text>
          <Text style={styles.subtitle}>选一张纸，把聊天慢慢写下来。</Text>
          <View style={styles.grid}>
            {OPTIONS.map((opt) => (
              <Pressable key={opt.key} onPress={() => onSelect(opt.key)} style={({ pressed }) => [styles.option, value === opt.key && styles.optionActive, pressed && styles.pressed]}>
                <View style={[styles.swatch, { backgroundColor: CHAT_BACKGROUND_PRESETS[opt.key] }]} />
                <Text style={[styles.optionText, value === opt.key && styles.optionTextActive]}>{opt.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: C.modal, borderRadius: 22, padding: 20, borderWidth: 1, borderColor: C.border },
  title: { fontSize: 18, fontWeight: '800', color: C.text },
  subtitle: { marginTop: 5, fontSize: 12, color: C.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  option: { width: '30%', borderRadius: 3, padding: 10, alignItems: 'center', borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg },
  optionActive: { borderColor: C.primary, backgroundColor: C.primaryBg },
  swatch: { width: 42, height: 42, borderRadius: 12, borderWidth: 1, borderColor: C.border },
  optionText: { marginTop: 7, fontSize: 12, color: C.muted, fontWeight: '700' },
  optionTextActive: { color: C.primary },
  pressed: { opacity: 0.82 },
});
