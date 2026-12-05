import React from 'react';
import { Modal, Pressable, StyleSheet, Switch, View } from "react-native";
import { Text } from "./Paper";
import { C } from '../lib/theme';

type Props = {
  visible: boolean;
  targetName: string;
  onClose: () => void;
  onOpenHistory: () => void;
  onOpenBackground: () => void;
  onOpenReport: () => void;
  blocked: boolean;
  onBlockedChange: (blocked: boolean) => void;
  onDeleteChat: () => void;
};

export function ChatActionsModal({ visible, targetName, onClose, onOpenHistory, onOpenBackground, onOpenReport, blocked, onBlockedChange, onDeleteChat }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.card}>
          <Text style={styles.title}>{targetName}</Text>
          <Text style={styles.subtitle}>聊天设置</Text>
          <Action label="查看聊天记录" detail="搜索当前会话中的消息" onPress={onOpenHistory} />
          <Action label="设置聊天背景" detail="选择当前会话的背景" onPress={onOpenBackground} />
          <Action label="举报" detail="提交用户举报" onPress={onOpenReport} />
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, styles.rowTitleDanger]}>拉黑</Text>
              <Text style={styles.rowDetail}>对方不能看我的内容，也无法给我发消息</Text>
            </View>
            <Switch
              value={blocked}
              onValueChange={onBlockedChange}
              trackColor={{ false: C.border, true: '#FCA5A5' }}
              thumbColor={blocked ? C.danger : C.card}
            />
          </View>
          <Action label="删除聊天" detail="只从我的列表移除" danger onPress={onDeleteChat} />
          <Pressable onPress={onClose} style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}>
            <Text style={styles.cancelText}>取消</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function Action({ label, detail, danger, onPress }: { label: string; detail: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, danger && styles.rowTitleDanger]}>{label}</Text>
        <Text style={styles.rowDetail}>{detail}</Text>
      </View>
      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)', justifyContent: 'flex-end' },
  card: { backgroundColor: C.modal, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 24, paddingTop: 26, paddingBottom: 30 },
  title: { fontSize: 24, fontWeight: '900', color: C.text, marginBottom: 4 },
  subtitle: { marginBottom: 22, fontSize: 14, color: C.muted, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: C.border },
  switchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: C.border },
  rowTitle: { fontSize: 18, fontWeight: '900', color: C.text },
  rowTitleDanger: { color: C.danger },
  rowDetail: { marginTop: 6, fontSize: 14, color: C.muted, fontWeight: '600' },
  arrow: { fontSize: 34, color: C.muted, fontWeight: '300' },
  cancelBtn: { marginTop: 22, borderRadius: 3, paddingVertical: 16, alignItems: 'center', backgroundColor: C.inputBg, borderWidth: 1, borderColor: C.border },
  cancelText: { fontSize: 18, fontWeight: '900', color: C.text },
  pressed: { opacity: 0.78 },
});
