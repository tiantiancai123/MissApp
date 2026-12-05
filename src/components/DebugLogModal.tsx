import { getCoreDiagnostics, clearCoreDiagnostics } from '../lib/coreDiagnostics';
import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { Text } from "./Paper";
import {
  clearDebugLogs,
  formatEntry,
  getDebugLogs,
  subscribeDebugLogs,
  type DebugEntry,
} from '../lib/debugLog';

type Props = {
  visible: boolean;
  onClose: () => void;
};

const C = { bg: '#1C1917', text: '#FFF', muted: '#A8A29E', accent: '#F472B6', danger: '#F87171', btn: '#292524' };

export function DebugLogModal({ visible, onClose }: Props) {
  const [entries, setEntries] = useState<DebugEntry[]>([]);

  useEffect(() => {
    if (!visible) return;
    setEntries(getDebugLogs());
    const unsub = subscribeDebugLogs(() => setEntries(getDebugLogs()));
    return () => unsub();
  }, [visible]);

  const dump = JSON.stringify(getCoreDiagnostics(), null, 2) + '\n' + entries.slice().reverse().map(formatEntry).join('\n');

  async function copyAll() {
    try {
      await Share.share({ message: dump || '（空）' });
    } catch {}
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent={false}>
      <View style={styles.root}>
        <View style={styles.topBar}>
          <Pressable onPress={onClose} style={({ pressed }) => [styles.btn, pressed && styles.pressed]}>
            <Text style={styles.btnText}>关闭</Text>
          </Pressable>
          <Text style={styles.title}>调试日志（{entries.length}）</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={copyAll} style={({ pressed }) => [styles.btn, pressed && styles.pressed]}>
              <Text style={styles.btnText}>分享</Text>
            </Pressable>
            <Pressable onPress={() => { clearDebugLogs(); clearCoreDiagnostics(); setEntries([]); }} style={({ pressed }) => [styles.btn, styles.btnDanger, pressed && styles.pressed]}>
              <Text style={styles.btnText}>清空</Text>
            </Pressable>
          </View>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12 }}>
<Text selectable style={styles.line}>{JSON.stringify(getCoreDiagnostics(), null, 2)}</Text>
          {entries.length === 0 ? (
            <Text style={styles.empty}>还没有日志。触发一次定位/搜索后再回来看。</Text>
          ) : (
            entries.slice().reverse().map((e, i) => (
              <View key={`${e.t}-${i}`} style={styles.row}>
                <Text selectable style={styles.line}>{formatEntry(e)}</Text>
              </View>
            ))
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === 'ios' ? 50 : 30 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#44403C' },
  title: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '700', color: C.accent },
  btn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: C.btn },
  btnDanger: { backgroundColor: C.danger },
  btnText: { color: C.text, fontSize: 13, fontWeight: '600' },
  pressed: { opacity: 0.75 },
  row: { paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#292524' },
  line: { color: C.text, fontSize: 11, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 16 },
  empty: { color: C.muted, textAlign: 'center', marginTop: 40, fontSize: 13 },
});
