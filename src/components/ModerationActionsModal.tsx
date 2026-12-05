import React, { useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Platform, Pressable, StyleSheet, TextInput, View,
} from "react-native";
import { Text } from "./Paper";
import { supabase } from '../lib/supabase';
import { blockUser, submitReport, type ReportTargetType } from '../lib/moderationApi';
import { C } from '../lib/theme';

type Props = {
  visible: boolean;
  /** 当前登录用户 id（举报人 / 拉黑发起方） */
  currentUserId: string;
  /** 被操作的对方用户 id（拉黑时使用；举报 message/post/comment 时也作为辅助信息） */
  targetUserId: string;
  /** 被举报对象的类型与 id；拉黑时只用 targetUserId，target_type 也填 'user'。 */
  reportTarget: { type: ReportTargetType; id: string };
  /** 弹窗顶部展示的对方名字（用户体验） */
  targetName?: string | null;
  onClose: () => void;
  /** 拉黑成功后由调用方决定刷新列表 / 关闭聊天等 */
  onBlocked?: () => void;
  /** 举报成功后回调（一般只关 modal） */
  onReported?: () => void;
};

/**
 * 「举报 / 拉黑」三件套 Modal。
 * 第一屏：举报 / 拉黑 / 取消
 * 第二屏（点举报）：原因输入 → 提交
 *
 * 应用商店常见自审项（Apple 1.2 / 国内安卓）：UGC App 必须提供应用内举报与拉黑入口。
 */
export function ModerationActionsModal({
  visible, currentUserId, targetUserId, reportTarget, targetName,
  onClose, onBlocked, onReported,
}: Props) {
  const [step, setStep] = useState<'menu' | 'report'>('menu');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  function reset() { setStep('menu'); setReason(''); setBusy(false); }
  function handleClose() { reset(); onClose(); }

  async function handleBlock() {
    const name = targetName || '这位用户';
    const proceed = () => {
      Alert.alert('拉黑 ' + name + '？', '拉黑后你不会再看到 TA 的动态、消息和资料。可在设置里随时取消。', [
        { text: '取消', style: 'cancel' },
        {
          text: '拉黑',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            const { error } = await blockUser(supabase, currentUserId, targetUserId);
            setBusy(false);
            if (error) {
              Alert.alert('拉黑失败', error.message || '请稍后重试');
              return;
            }
            handleClose();
            onBlocked?.();
          },
        },
      ]);
    };
    proceed();
  }

  async function handleSubmitReport() {
    const r = reason.trim();
    if (!r) { Alert.alert('请填写举报原因'); return; }
    setBusy(true);
    const { error } = await submitReport(supabase, currentUserId, reportTarget.type, reportTarget.id, r);
    setBusy(false);
    if (error) {
      Alert.alert('举报提交失败', error.message || '请稍后重试');
      return;
    }
    Alert.alert('已收到', '感谢反馈，我们会尽快处理。');
    handleClose();
    onReported?.();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={handleClose} accessibilityLabel="关闭" />
        <View style={styles.cardOuter} pointerEvents="box-none">
          <View style={styles.card}>
            {step === 'menu' ? (
              <>
                <Text style={styles.title}>对 {targetName || '此内容'} 操作</Text>
                <Text style={styles.subtitle}>请选择你要进行的操作</Text>
                <Pressable
                  onPress={() => setStep('report')}
                  style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.actionBtnText}>🚩 举报</Text>
                </Pressable>
                <Pressable
                  onPress={handleBlock}
                  disabled={busy}
                  style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed, busy && styles.disabled]}
                >
                  {busy ? <ActivityIndicator color={C.primary} /> : <Text style={styles.actionBtnText}>🚫 拉黑 TA</Text>}
                </Pressable>
                <Pressable
                  onPress={handleClose}
                  style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.cancelBtnText}>取消</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.title}>举报内容</Text>
                <Text style={styles.subtitle}>请简单描述违规情况，便于我们快速核查</Text>
                <TextInput
                  value={reason}
                  onChangeText={setReason}
                  placeholder="例如：辱骂 / 骚扰 / 色情广告 / 违法信息"
                  placeholderTextColor={C.placeholder}
                  multiline
                  maxLength={500}
                  style={styles.reasonInput}
                />
                <Text style={styles.counter}>{reason.length} / 500</Text>
                <Pressable
                  onPress={handleSubmitReport}
                  disabled={busy || !reason.trim()}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    (busy || !reason.trim()) && styles.disabled,
                    pressed && !busy && styles.pressed,
                  ]}
                >
                  {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>提交举报</Text>}
                </Pressable>
                <Pressable
                  onPress={() => setStep('menu')}
                  style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.cancelBtnText}>返回</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15, 23, 42, 0.32)' },
  cardOuter: { width: '100%', maxWidth: 320, paddingHorizontal: 24, zIndex: 1 },
  card: {
    backgroundColor: C.modal, borderRadius: 3, padding: 20, borderWidth: 1, borderColor: C.primaryLight,
    ...Platform.select({
      ios: { shadowColor: C.primary, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.12, shadowRadius: 18 },
      android: { elevation: 8 },
      default: {},
    }),
  },
  title: { fontSize: 16, fontWeight: '700', color: C.text, textAlign: 'center', marginBottom: 4 },
  subtitle: { fontSize: 12, color: C.muted, textAlign: 'center', marginBottom: 14 },
  actionBtn: {
    borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingVertical: 12,
    alignItems: 'center', backgroundColor: C.inputBg, marginTop: 6,
  },
  actionBtnText: { color: C.text, fontSize: 14, fontWeight: '700' },
  cancelBtn: { paddingVertical: 12, alignItems: 'center', marginTop: 6 },
  cancelBtnText: { color: C.muted, fontSize: 13, fontWeight: '600' },
  reasonInput: {
    borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, color: C.text, backgroundColor: C.inputBg, minHeight: 92, textAlignVertical: 'top',
  },
  counter: { fontSize: 11, color: C.muted, textAlign: 'right', marginTop: 4, marginBottom: 8 },
  primaryBtn: { backgroundColor: C.primary, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 6 },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
});
