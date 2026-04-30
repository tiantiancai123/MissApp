import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';
import { savePlan } from '../lib/plansApi';
import { generateDayOutPlan } from '../lib/dayOutPlan';
import { generateAiPlan, isAiConfigured } from '../lib/aiPlan';

const C = {
  bg: '#FFF1F5',
  card: '#FFFFFF',
  primary: '#DB2777',
  primaryDark: '#BE185D',
  text: '#1C1917',
  muted: '#8B6B78',
  border: '#FBCFE8',
  inputBg: '#FFF5F9',
  placeholder: '#A89098',
  success: '#059669',
};

type Props = {
  userId: string;
  onBack: () => void;
  /** 收藏成功后回调（带 plan id），父层可以跳转到 planDetail */
  onPlanSaved: (planId: string) => void;
};

export function DayPlanScreen({ userId, onBack, onPlanSaved }: Props) {
  const [planSteps, setPlanSteps] = useState<string[]>(() => generateDayOutPlan());
  const [savingPlan, setSavingPlan] = useState(false);
  // AI 一键生成
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSource, setAiSource] = useState<'ai' | 'fallback' | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  function regenerate() {
    setPlanSteps(generateDayOutPlan());
    setAiSource(null);
    setAiError(null);
  }

  async function handleAi() {
    if (aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await generateAiPlan(aiInput);
      setPlanSteps(res.steps);
      setAiSource(res.source);
      if (res.source === 'fallback' && res.error) setAiError(res.error);
    } finally {
      setAiLoading(false);
    }
  }

  async function handleSave() {
    if (planSteps.length === 0 || savingPlan) return;
    setSavingPlan(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { data: existing } = await supabase
        .from('saved_plans')
        .select('id')
        .eq('user_id', userId)
        .eq('plan_date', today);
      if ((existing?.length ?? 0) >= 3) {
        Alert.alert('今日收藏已满 🌸', '每天最多收藏 3 条出游计划，去「我的路线计划」里看看吧。');
        return;
      }
      const { plan, error } = await savePlan(supabase, userId, '今日出游计划', today, planSteps);
      if (error || !plan) { Alert.alert('收藏失败', error?.message || '未知错误'); return; }
      Alert.alert('已收藏 🌸', '去「我的计划」添加具体地点，然后开始今日路线吧！', [
        { text: '去添加地点', onPress: () => onPlanSaved(plan.id) },
        { text: '稍后再说', style: 'cancel' },
      ]);
    } finally {
      setSavingPlan(false);
    }
  }

  return (
    <>
      <Pressable
        onPress={onBack}
        style={({ pressed }) => [styles.backRow, pressed && styles.pressed]}
      >
        <Text style={styles.backText}>‹ 返回</Text>
      </Pressable>
      <View style={styles.titleDecor}>
        <Text style={styles.flowerAccentSmall}>✿ 🌸 · 🌸 ✿</Text>
      </View>
      <Text style={styles.cardTitle}>今日出游计划</Text>
      <Text style={styles.cardSubtitle}>下面是今天可以照做的一套流程；不写死店名和地址，用随机规则帮你少纠结。</Text>

      {/* AI 一键生成 */}
      <View style={styles.aiInputWrap}>
        <Text style={styles.aiInputLabel}>✨ 告诉 AI 今天想要的氛围</Text>
        <TextInput
          style={styles.aiInputBox}
          placeholder={'例如："阴天，想散步看花，3 小时左右"'}
          placeholderTextColor={C.placeholder}
          value={aiInput}
          onChangeText={setAiInput}
          multiline
          maxLength={200}
          editable={!aiLoading}
        />
        <Pressable
          onPress={handleAi}
          disabled={aiLoading}
          style={({ pressed }) => [styles.aiGenerateBtn, pressed && styles.pressed, aiLoading && styles.btnDisabled]}
        >
          {aiLoading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.aiGenerateBtnText}>
              {isAiConfigured() ? '✨ AI 生成今日计划' : '✨ AI 生成（需先配置 Key）'}
            </Text>
          )}
        </Pressable>
        {aiSource === 'ai' && (
          <Text style={styles.aiHintOk}>本份由 AI 根据你的描述生成 ✨</Text>
        )}
        {aiSource === 'fallback' && (
          <Text style={styles.aiHintWarn}>
            {aiError ? `AI 调用失败：${aiError}` : 'AI 未配置'}（已用规则随机兜底）
          </Text>
        )}
      </View>

      {/* 计划步骤展示 */}
      <View style={styles.planPanel}>
        {planSteps.map((line, idx) => (
          <View key={`${idx}-${line.slice(0, 12)}`} style={styles.planStepRow}>
            <Text style={styles.planStepNum}>{idx + 1}</Text>
            <Text style={styles.planStepText}>{line}</Text>
          </View>
        ))}
      </View>

      <Pressable
        onPress={regenerate}
        style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
      >
        <Text style={styles.secondaryBtnText}>🎲 不满意？随机重新生成一份</Text>
      </Pressable>
      <Pressable
        onPress={handleSave}
        disabled={savingPlan}
        style={({ pressed }) => [styles.primaryBtn, { marginTop: 10 }, pressed && styles.primaryBtnPressed, savingPlan && styles.btnDisabled]}
      >
        {savingPlan ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>收藏这份计划 🌸</Text>}
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  backRow: { alignSelf: 'flex-start', marginBottom: 12, paddingVertical: 4, paddingRight: 12 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  titleDecor: { alignItems: 'center', marginBottom: 6 },
  flowerAccentSmall: { fontSize: 12, color: C.primary, letterSpacing: 4 },
  cardTitle: { fontSize: 24, fontWeight: '800', color: C.text },
  cardSubtitle: { fontSize: 13, color: C.muted, marginTop: 4, marginBottom: 12 },

  // AI 输入框
  aiInputWrap: { backgroundColor: '#FFF8FB', borderRadius: 14, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: C.border },
  aiInputLabel: { fontSize: 13, fontWeight: '700', color: C.primary, marginBottom: 8 },
  aiInputBox: { backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: C.text, borderWidth: 1, borderColor: C.border, minHeight: 60, maxHeight: 120, textAlignVertical: 'top' },
  aiGenerateBtn: { backgroundColor: C.primary, borderRadius: 10, paddingVertical: 11, alignItems: 'center', marginTop: 10 },
  aiGenerateBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  aiHintOk: { fontSize: 12, color: C.success, marginTop: 8, textAlign: 'center' },
  aiHintWarn: { fontSize: 12, color: C.muted, marginTop: 8, textAlign: 'center' },

  // 步骤面板
  planPanel: { backgroundColor: C.inputBg, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.border, marginBottom: 12 },
  planStepRow: { flexDirection: 'row', marginBottom: 10, alignItems: 'flex-start' },
  planStepNum: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.primary, color: '#fff', textAlign: 'center', lineHeight: 22, fontSize: 12, fontWeight: '700', marginRight: 10, marginTop: 1 },
  planStepText: { flex: 1, fontSize: 14, color: C.text, lineHeight: 21 },

  secondaryBtn: { backgroundColor: C.inputBg, borderRadius: 12, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: C.border },
  secondaryBtnText: { color: C.text, fontSize: 14, fontWeight: '600' },
  primaryBtn: { backgroundColor: C.primary, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  primaryBtnPressed: { backgroundColor: C.primaryDark },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  btnDisabled: { opacity: 0.6 },
  pressed: { opacity: 0.85 },
});
