import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from '../lib/theme';

export const CHAT_BACKGROUND_PRESETS = {
  default: C.bg,
  pink: '#FFF0F6',
  blue: '#EEF8FF',
  green: '#F0FDF4',
  paper: '#FFFBEB',
} as const;

export type ChatBackgroundPreset = keyof typeof CHAT_BACKGROUND_PRESETS;

type Props = {
  visible: boolean;
  value: ChatBackgroundPreset;
  onSelect: (preset: ChatBackgroundPreset) => void;
  onClose: () => void;
};

const OPTIONS: Array<{ key: ChatBackgroundPreset; label: string }> = [
  { key: 'default', label: '默认' },
  { key: 'pink', label: '粉色' },
  { key: 'blue', label: '蓝色' },
  { key: 'green', label: '绿色' },
  { key: 'paper', label: '纸张' },
];

export function ChatBackgroundModal({ visible, value, onSelect, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.card}>
          <Text style={styles.title}>设置聊天背景</Text>
          <Text style={styles.subtitle}>当前只支持预设背景，之后可以加自定义图片。</Text>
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
  card: { backgroundColor: C.card, borderRadius: 22, padding: 20, borderWidth: 1, borderColor: C.border },
  title: { fontSize: 18, fontWeight: '800', color: C.text },
  subtitle: { marginTop: 5, fontSize: 12, color: C.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  option: { width: '30%', borderRadius: 14, padding: 10, alignItems: 'center', borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg },
  optionActive: { borderColor: C.primary, backgroundColor: '#FFF0F6' },
  swatch: { width: 42, height: 42, borderRadius: 12, borderWidth: 1, borderColor: C.border },
  optionText: { marginTop: 7, fontSize: 12, color: C.muted, fontWeight: '700' },
  optionTextActive: { color: C.primary },
  pressed: { opacity: 0.82 },
});
