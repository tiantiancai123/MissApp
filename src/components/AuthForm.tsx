import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { C } from '../lib/theme';

type AuthMode = 'login' | 'register';

const PRIVACY_URL =
  (process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL && process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL.trim()) || '';
const TERMS_URL =
  (process.env.EXPO_PUBLIC_TERMS_URL && process.env.EXPO_PUBLIC_TERMS_URL.trim()) || '';

type Props = {
  mode: AuthMode;
  email: string;
  password: string;
  displayName: string;
  loading: boolean;
  formError: string | null;
  onModeChange: (mode: AuthMode) => void;
  onEmailChange: (text: string) => void;
  onPasswordChange: (text: string) => void;
  onDisplayNameChange: (text: string) => void;
  onSubmit: () => void;
};

export function AuthForm({
  mode, email, password, displayName, loading, formError,
  onModeChange, onEmailChange, onPasswordChange, onDisplayNameChange, onSubmit,
}: Props) {
  // 注册时必须勾选「同意《用户协议》《隐私政策》」（Apple 1.2 / 国内安卓商店常见自审项）
  const [agreed, setAgreed] = useState(false);
  const requireAgreement = mode === 'register';
  const submitDisabled = loading || (requireAgreement && !agreed);

  const handleSubmit = () => {
    if (requireAgreement && !agreed) return;
    onSubmit();
  };
  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Hero */}
        <View style={styles.hero}>
          <Text style={styles.flowerAccentLine} accessibilityLabel="装饰">
            ✿ 🌸 · 🌸 · 🌸 ✿
          </Text>
          <Text style={styles.brand}>Missed Encounters</Text>
          <Text style={styles.tagline}>安全登录，资料保存在云端</Text>
        </View>

        {/* Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{mode === 'login' ? '欢迎回来' : '创建账号'}</Text>
          <Text style={styles.cardSubtitle}>
            {mode === 'login' ? '使用邮箱与密码登录' : '填写信息完成注册'}
          </Text>

          {/* Segment toggle */}
          <View style={styles.segment}>
            <Pressable
              onPress={() => onModeChange('login')}
              disabled={loading}
              style={({ pressed }) => [
                styles.segmentItem,
                mode === 'login' && styles.segmentItemActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.segmentText, mode === 'login' && styles.segmentTextActive]}>登录</Text>
            </Pressable>
            <Pressable
              onPress={() => onModeChange('register')}
              disabled={loading}
              style={({ pressed }) => [
                styles.segmentItem,
                mode === 'register' && styles.segmentItemActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.segmentText, mode === 'register' && styles.segmentTextActive]}>注册</Text>
            </Pressable>
          </View>

          {/* Fields */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>邮箱</Text>
            <TextInput
              placeholder="name@example.com"
              placeholderTextColor={C.placeholder}
              value={email}
              onChangeText={onEmailChange}
              style={styles.input}
              autoCapitalize="none"
              keyboardType="email-address"
              autoCorrect={false}
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>密码</Text>
            <TextInput
              placeholder="••••••••"
              placeholderTextColor={C.placeholder}
              value={password}
              onChangeText={onPasswordChange}
              style={styles.input}
              secureTextEntry
            />
          </View>
          {mode === 'register' ? (
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>显示名（可选）</Text>
              <TextInput
                placeholder="例如：Daney"
                placeholderTextColor={C.placeholder}
                value={displayName}
                onChangeText={onDisplayNameChange}
                style={styles.input}
                autoCapitalize="none"
              />
            </View>
          ) : null}

          {/* 注册时强制勾选协议 */}
          {requireAgreement ? (
            <Pressable
              onPress={() => setAgreed((v) => !v)}
              style={styles.agreeRow}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreed }}
              accessibilityLabel="同意用户协议与隐私政策"
            >
              <View style={[styles.checkbox, agreed && styles.checkboxChecked]}>
                {agreed ? <Text style={styles.checkboxMark}>✓</Text> : null}
              </View>
              <Text style={styles.agreeText}>
                我已阅读并同意
                <Text
                  style={styles.agreeLink}
                  onPress={() => TERMS_URL && Linking.openURL(TERMS_URL)}
                >《用户协议》</Text>
                与
                <Text
                  style={styles.agreeLink}
                  onPress={() => PRIVACY_URL && Linking.openURL(PRIVACY_URL)}
                >《隐私政策》</Text>
              </Text>
            </Pressable>
          ) : null}

          {/* Submit */}
          <Pressable
            onPress={handleSubmit}
            disabled={submitDisabled}
            style={({ pressed }) => [
              styles.primaryBtn,
              submitDisabled && styles.primaryBtnDisabled,
              pressed && !submitDisabled && styles.primaryBtnPressed,
            ]}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>{mode === 'login' ? '登录' : '注册'}</Text>
            )}
          </Pressable>

          {/* Error */}
          {formError ? (
            <View style={styles.formErrorBox} accessibilityLiveRegion="polite">
              <Text style={styles.formErrorText}>{formError}</Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.footer}>由 Supabase 提供身份与数据服务</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1, paddingHorizontal: 22, paddingTop: 16, paddingBottom: 32, justifyContent: 'center',
  },
  hero: { marginBottom: 22, alignItems: 'center' },
  flowerAccentLine: { fontSize: 15, letterSpacing: 4, marginBottom: 12, color: '#E879A9', opacity: 0.92 },
  brand: { fontSize: 22, fontWeight: '700', color: C.text, letterSpacing: -0.3 },
  tagline: { marginTop: 8, fontSize: 14, color: C.muted },
  card: {
    backgroundColor: C.card, borderRadius: 20, padding: 24, maxWidth: 420, width: '100%', alignSelf: 'center',
    ...Platform.select({
      ios: { shadowColor: '#BE185D', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.09, shadowRadius: 22 },
      android: { elevation: 6 },
      default: {},
    }),
  },
  cardTitle: { fontSize: 22, fontWeight: '700', color: C.text, marginBottom: 4, textAlign: 'center' },
  cardSubtitle: { fontSize: 14, color: C.muted, textAlign: 'center', marginBottom: 18 },
  segment: { flexDirection: 'row', borderRadius: 12, borderWidth: 1, borderColor: C.border, marginBottom: 20, overflow: 'hidden' },
  segmentItem: { flex: 1, paddingVertical: 10, alignItems: 'center', backgroundColor: C.inputBg },
  segmentItemActive: { backgroundColor: C.primary },
  segmentText: { fontSize: 14, fontWeight: '600', color: C.text },
  segmentTextActive: { color: '#fff' },
  fieldGroup: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: C.muted, marginBottom: 6 },
  input: {
    borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 16, color: C.text, backgroundColor: C.inputBg,
  },
  primaryBtn: {
    backgroundColor: C.primary, borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 6,
    ...Platform.select({ ios: { shadowColor: C.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8 }, default: {} }),
  },
  primaryBtnDisabled: { opacity: 0.6 },
  primaryBtnPressed: { opacity: 0.9 },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  formErrorBox: {
    marginTop: 14, padding: 12, borderRadius: 10, backgroundColor: C.dangerBg, borderWidth: 1, borderColor: '#FECACA',
  },
  formErrorText: { fontSize: 13, color: '#B91C1C', lineHeight: 19 },
  footer: { textAlign: 'center', marginTop: 22, fontSize: 12, color: C.muted },
  agreeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 4, marginBottom: 12, paddingHorizontal: 2 },
  checkbox: {
    width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: C.border,
    backgroundColor: C.inputBg, alignItems: 'center', justifyContent: 'center', marginTop: 2,
  },
  checkboxChecked: { backgroundColor: C.primary, borderColor: C.primary },
  checkboxMark: { color: '#fff', fontSize: 12, fontWeight: '800', lineHeight: 14 },
  agreeText: { flex: 1, fontSize: 12, color: C.muted, lineHeight: 18 },
  agreeLink: { color: C.primary, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});