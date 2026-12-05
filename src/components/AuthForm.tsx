import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Text } from "./Paper";
import { InkWear, Masthead } from './Paper';
import type { SignupFlow } from '../lib/authCapabilities';
import { LegalView } from '../privacy/LegalView';
import type { DocumentKind } from '../privacy/documents';
import { C } from '../lib/theme';

type AuthMode = 'login' | 'register';

const PRIVACY_URL =
  (process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL && process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL.trim()) || '';
const TERMS_URL =
  (process.env.EXPO_PUBLIC_TERMS_URL && process.env.EXPO_PUBLIC_TERMS_URL.trim()) || '';

type Props = {
  mode: AuthMode;
  onBack?: () => void;
  onRecover?: () => void;
  signupFlow: SignupFlow;
  onRetrySignup: () => void;
  email: string;
  password: string;
  displayName: string;
  loading: boolean;
  formError: string | null;
  /** 邮箱验证码：当前输入的验证码 */
  otpCode: string;
  /** 邮箱验证码：是否正在发送 */
  otpSending: boolean;
  /** 邮箱验证码：重新获取倒计时（秒），0 表示可点击 */
  otpCountdown: number;
  /** 邮箱验证码：本次会话是否已成功发送过 */
  otpSent: boolean;
  onModeChange: (mode: AuthMode) => void;
  onEmailChange: (text: string) => void;
  onPasswordChange: (text: string) => void;
  onDisplayNameChange: (text: string) => void;
  onOtpCodeChange: (text: string) => void;
  /** 点击「获取验证码」 */
  onSendOtp: () => void;
  /** 邮箱 + 密码 提交 */
  onSubmit: () => void;
  /** 邮箱 + 验证码 提交 */
  onSubmitOtp: () => void;
};

export function AuthForm({
  mode, onBack, onRecover, signupFlow, onRetrySignup, email, password, displayName, loading, formError,
  otpCode, otpSending, otpCountdown, otpSent,
  onModeChange, onEmailChange, onPasswordChange, onDisplayNameChange,
  onOtpCodeChange, onSendOtp, onSubmit, onSubmitOtp,
}: Props) {
  const [document, setDocument] = useState<DocumentKind | null>(null);
  const [agreed, setAgreed] = useState(false);
  const registering = mode === 'register';
  const requireAgreement = mode === 'register';
  const submitDisabled = loading || otpSending || (requireAgreement && (!agreed || (signupFlow === "otp" && !otpSent) || signupFlow === "loading" || signupFlow === "unavailable"));
  const sendOtpDisabled = loading || otpSending || otpCountdown > 0 || !agreed;
  const sendOtpLabel = otpSending
    ? '发送中…'
    : otpCountdown > 0
      ? `${otpCountdown}s 后重发`
      : otpSent
        ? '重新获取'
        : '获取验证码';

  const handleSubmit = () => {
    if (requireAgreement && !agreed) return;
    if (registering) { if (signupFlow === "password") onSendOtp(); else onSubmitOtp(); }
    else onSubmit();
  };

  const emailField = (
    <View style={styles.fieldGroup}>
      <Text style={styles.label}>邮箱</Text>
      <TextInput
        placeholder="name@example.com"
        placeholderTextColor={C.placeholder}
        editable={!loading && !otpSending && !otpSent}
        value={email}
        onChangeText={onEmailChange}
        style={styles.input}
        autoCapitalize="none"
        keyboardType="email-address"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
      />
    </View>
  );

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
        <View style={styles.hero}>
          {onBack && <Pressable accessibilityRole="button" onPress={onBack}><Text style={{ color: C.primary }}>‹ 先看看周末灵感</Text></Pressable>}
          <Masthead section="读者登录 · 开启自己的周末" />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{mode === 'login' ? '很高兴，又见到你' : '给自己留一个周末'}</Text>
          <Text style={styles.cardHint}>{registering ? signupFlow === 'password' ? '用邮箱作为登录账号，设置密码即可注册。当前不需要验证码。' : signupFlow === 'loading' ? '正在确认可用的注册方式…' : '首次验证邮箱并设置密码，以后用密码登录。' : '用邮箱和密码，回到你的小世界。'}</Text>

          {emailField}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{registering ? '设置密码' : '密码'}</Text>
            <TextInput
              placeholder={registering ? '至少 8 位，包含字母和数字' : '请输入密码'}
              placeholderTextColor={C.placeholder}
              value={password}
              onChangeText={onPasswordChange}
              editable={!loading && !otpSending && !otpSent}
              style={styles.input}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={registering ? 'password-new' : 'password'}
              textContentType={registering ? 'newPassword' : 'password'}
            />
          </View>
          {registering && signupFlow === "otp" && (
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>邮箱验证码</Text>
              <View style={styles.smsRow}>
                <TextInput
                  placeholder="6 位数字"
                  placeholderTextColor={C.placeholder}
                  value={otpCode}
                  onChangeText={onOtpCodeChange}
                  editable={!loading && !otpSending}
                  style={[styles.input, styles.flex]}
                  keyboardType="number-pad"
                  maxLength={6}
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                />
                <Pressable accessibilityRole="button" onPress={onSendOtp} disabled={sendOtpDisabled} style={({ pressed }) => [styles.smsBtn, sendOtpDisabled && styles.smsBtnDisabled, pressed && styles.pressed]}>
                  <Text style={styles.smsBtnText}>{sendOtpLabel}</Text>
                </Pressable>
              </View>
              {otpSent && <Text style={styles.hint}>验证码已发送至 {email.trim()}，请查收邮件（含垃圾箱）。资料可在登录后完善。</Text>}
            </View>
          )}

          {requireAgreement ? (
            <View style={styles.agreeRow}>
              <Pressable onPress={() => setAgreed(v => !v)} accessibilityRole="checkbox" accessibilityState={{checked:agreed}} accessibilityLabel="同意用户协议与隐私政策" hitSlop={8} style={{paddingVertical:8}}>
                <View style={[styles.checkbox,agreed && styles.checkboxChecked]}>{agreed ? <Text style={styles.checkboxMark}>✓</Text> : null}</View>
              </Pressable>
              <Text style={styles.agreeText}>
                我已阅读并同意
                <Text style={styles.agreeLink} onPress={() => setDocument("terms")}>《用户协议》</Text>
                与
                <Text style={styles.agreeLink} onPress={() => setDocument("privacy")}>《隐私政策》</Text>
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleSubmit}
            accessibilityRole="button"
            disabled={submitDisabled}
            style={({ pressed }) => [styles.primaryBtn, submitDisabled && styles.primaryBtnDisabled, pressed && !submitDisabled && styles.primaryBtnPressed]}
          >
            <InkWear />
            {loading || otpSending ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>{mode === 'login' ? '登录' : signupFlow === 'password' ? '创建账号' : signupFlow === 'loading' ? '正在确认注册方式…' : '验证邮箱并注册'}</Text>
            )}
          </Pressable>

          {registering && signupFlow === "unavailable" && <Pressable accessibilityRole="button" onPress={onRetrySignup} style={{ padding: 12 }}><Text style={{ color: C.primary }}>暂时无法注册，点击重新检查</Text></Pressable>}
          {formError ? (
            <View style={styles.formErrorBox} accessibilityLiveRegion="polite">
              <Text style={styles.formErrorText}>{formError}</Text>
            </View>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={loading || otpSending}
          onPress={() => { setAgreed(false); onModeChange(registering ? 'login' : 'register'); }}
          style={styles.switchMode}
        >
          <Text style={styles.hint}>{registering ? '已有账号？' : '第一次来到 Miss？'}<Text style={styles.agreeLink}>{registering ? ' 返回密码登录' : ' 注册账号'}</Text></Text>
        </Pressable>

        {/* 微信登录尚未接入：上架审核（Apple 2.1）不允许出现"接入中"的占位入口，接入后再放出 */}

        {!registering && onRecover && <Pressable accessibilityRole="button" onPress={onRecover} style={styles.switchMode}><Text style={{ color: C.primary }}>忘记密码？</Text></Pressable>}
        {document && <LegalView kind={document} onClose={() => setDocument(null)} />}
        <Text style={styles.footer}>Miss · 安全登录</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  switchMode: { alignItems: 'center', paddingVertical: 12, minHeight: 44 },
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1, paddingHorizontal: 22, paddingTop: 16, paddingBottom: 32, justifyContent: 'center',
  },
  hero: { marginBottom: 26, alignItems: 'center' },
  brand: { fontSize: 40, fontWeight: '500', color: C.primary, letterSpacing: 3, marginTop: 10, fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif' },
  tagline: { marginTop: 8, fontSize: 14, color: C.muted },
  card: {
    backgroundColor: C.card, borderRadius: 28, padding: 24, borderWidth: 1, borderColor: C.border, maxWidth: 420, width: '100%', alignSelf: 'center',
    ...Platform.select({
      ios: { shadowColor: C.primaryDark, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.08, shadowRadius: 22 },
      android: { elevation: 4 },
      default: {},
    }),
  },
  cardTitle: { fontSize: 20, fontWeight: '700', color: C.text, marginBottom: 8, textAlign: 'center' },
  cardHint: { fontSize: 12, color: C.muted, textAlign: 'center', marginBottom: 24 },
  fieldGroup: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: C.muted, marginBottom: 6 },
  input: {
    borderWidth: 1, borderColor: C.border, borderRadius: 3, paddingHorizontal: 14, paddingVertical: 14,
    fontSize: 16, color: C.text, backgroundColor: C.inputBg,
  },
  smsRow: { flexDirection: 'row', gap: 10 },
  smsBtn: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, backgroundColor: C.primary, justifyContent: 'center' },
  smsBtnDisabled: { opacity: 0.5 },
  smsBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  hint: { marginTop: 8, fontSize: 12, color: C.muted, lineHeight: 17 },
  primaryBtn: {
    backgroundColor: C.primary, borderRadius: 3, paddingVertical: 14, alignItems: 'center', marginTop: 6,
    ...Platform.select({ ios: { shadowColor: C.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8 }, default: {} }),
  },
  primaryBtnDisabled: { opacity: 0.6 },
  primaryBtnPressed: { opacity: 0.9 },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  formErrorBox: {
    marginTop: 14, padding: 12, borderRadius: 10, backgroundColor: C.dangerBg, borderWidth: 1, borderColor: C.dangerBorder,
  },
  formErrorText: { fontSize: 13, color: C.dangerText, lineHeight: 19 },
  footer: { textAlign: 'center', marginTop: 22, fontSize: 12, color: C.muted },
  agreeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 4, marginBottom: 12, paddingHorizontal: 2 },
  checkbox: {
    width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: C.border,
    backgroundColor: C.inputBg, alignItems: 'center', justifyContent: 'center', marginTop: 2,
  },
  checkboxChecked: { backgroundColor: C.primary, borderColor: C.primary },
  checkboxMark: { color: '#fff', fontSize: 12, fontWeight: '800', lineHeight: 14 },
  agreeText: { flex: 1, fontSize: 12, color: C.muted, lineHeight: 18 },
  agreeLink: { color: C.primary },
  pressed: { opacity: 0.82 },
});
