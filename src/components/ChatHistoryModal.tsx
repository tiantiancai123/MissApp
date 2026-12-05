import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Text } from "./Paper";
import type { Message } from '../lib/matchApi';
import { C } from '../lib/theme';

type Props = {
  visible: boolean;
  messages: Message[];
  onClose: () => void;
};

export function ChatHistoryModal({ visible, messages, onClose }: Props) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return messages.slice(-30).reverse();
    return messages.filter((m) => m.body.toLowerCase().includes(q)).slice(-50).reverse();
  }, [messages, query]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>聊天记录</Text>
            <Pressable onPress={onClose} hitSlop={10}><Text style={styles.close}>✕</Text></Pressable>
          </View>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜索已加载消息内容"
            placeholderTextColor={C.muted}
            style={styles.input}
          />
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {results.length === 0 ? (
              <Text style={styles.empty}>没有找到相关聊天记录</Text>
            ) : results.map((m) => (
              <View key={m.id} style={styles.item}>
                <Text style={styles.sender}>{m.sender_name || '用户'} · {new Date(m.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</Text>
                <Text style={styles.body}>{m.body}</Text>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  card: { maxHeight: '78%', backgroundColor: C.modal, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 18, fontWeight: '800', color: C.text },
  close: { fontSize: 18, color: C.muted, fontWeight: '800' },
  input: { borderWidth: 1, borderColor: C.border, backgroundColor: C.inputBg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: C.text },
  list: { marginTop: 12 },
  item: { paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.primaryLight },
  sender: { fontSize: 11, color: C.muted, fontWeight: '700' },
  body: { marginTop: 4, fontSize: 14, color: C.text, lineHeight: 20 },
  empty: { textAlign: 'center', color: C.muted, paddingVertical: 28, fontSize: 13 },
});
