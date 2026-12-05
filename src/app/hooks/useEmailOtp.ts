import { loadSignupFlow, type SignupFlow } from "../../lib/authCapabilities";
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { ensureProfile, mapOtpError } from '../../lib/authErrors';
import type { AuthedScreen } from '../../navigation/types';
import type { AuthFormMode } from './useAuthForm';
import { requestRegistration, validateRegistration } from '../../lib/registration';

/** 重新获取验证码的冷却秒数（Supabase 服务端同样限制同一邮箱 60s 内只发一次） */
const RESEND_COOLDOWN_SEC = 60;
/** Supabase 默认验证码位数 */
export const EMAIL_OTP_LENGTH = 6;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 首次注册时提交密码并发送邮箱验证码，验证完成后进入应用。 */
export function useEmailOtp(input: {
  mode: AuthFormMode;
  onVerified: () => void;
  email: string;
  password: string;
  setPassword: (v: string) => void;
  displayName: string;
  setFormError: (v: string | null) => void;
  setLoading: (v: boolean) => void;
  setDisplayName: (v: string) => void;
  navigateTo: (s: AuthedScreen) => void;
}) {
  const { mode, onVerified, email, password, setPassword, displayName, setFormError, setLoading, setDisplayName, navigateTo } = input;

  const [flow, setFlow] = useState<SignupFlow>("loading");
  const sendingLock = useRef(false);
  const refreshFlow = useCallback(async () => {
    setFlow("loading");
    try { setFlow(await loadSignupFlow()); }
    catch (e) { setFlow("unavailable"); setFormError(e instanceof Error ? e.message : "暂时无法确认注册方式，请重试。"); }
  }, [setFormError]);
  useEffect(() => { if (mode === "register") void refreshFlow(); }, [mode, refreshFlow]);
  async function finishRegistration(uid: string, name: string) {
    const { error } = await ensureProfile(uid, name);
    if (error) { setFormError(`账号已创建，资料暂未同步：${error.message}。可以返回密码登录。`); return; }
    setCode(""); setSentTo(null); setCountdown(0); setDisplayName(""); setPassword("");
    navigateTo("hub"); onVerified();
  }
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const [countdown, setCountdown] = useState(0);
  /** 最近一次成功发送验证码的邮箱（小写、去空格） */
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  const sendCode = async () => {
    if (sendingLock.current || countdown > 0 || mode !== 'register' || flow === 'loading' || flow === 'unavailable') return;
    setFormError(null);
    const target = email.trim().toLowerCase();
    if (!EMAIL_RE.test(target)) {
      setFormError('请输入正确的邮箱地址');
      return;
    }
    const validationError = validateRegistration(target, password);
    if (validationError) { setFormError(validationError); return; }
    const name = displayName.trim() || target.split('@')[0];
    sendingLock.current = true;
    setSending(true);
    try {
      if (sentTo === target) {
        const { error } = await supabase.auth.resend({ type: "signup", email: target });
        if (error) { const mapped = mapOtpError(error); setFormError(`${mapped.title}：${mapped.message}`); return; }
      } else {
        const result = await requestRegistration(supabase.auth, target, password, name);
        if (result.status === "error") { setFormError(result.error); return; }
        if (result.status === "signed-in") { await finishRegistration(result.userId, name); return; }
      }
      setFlow("otp");
      setSentTo(target);
      setCode('');
      setCountdown(RESEND_COOLDOWN_SEC);
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      sendingLock.current = false;
      setSending(false);
    }
  };

  const verifyCode = useCallback(async () => {
    setFormError(null);
    const target = email.trim().toLowerCase();
    if (!sentTo) {
      setFormError('请先点击「获取验证码」');
      return;
    }
    if (target !== sentTo) {
      setFormError('邮箱已修改，请重新获取验证码');
      return;
    }
    const token = code.trim();
    if (!/^\d{6}$/.test(token)) {
      setFormError(`请输入 ${EMAIL_OTP_LENGTH} 位验证码`);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: sentTo, token, type: 'email' });
      if (error) {
        const mapped = mapOtpError(error);
        setFormError(`${mapped.title}：${mapped.message}`);
        return;
      }
      const uid = data.user?.id;
      if (!uid) {
        setFormError('登录失败：未返回用户信息，请重试。');
        return;
      }
      const metaName = (data.user?.user_metadata as { user_name?: string } | undefined)?.user_name;
      const fallbackName = metaName || displayName.trim() || sentTo.split('@')[0];
      const { error: pErr } = await ensureProfile(uid, fallbackName);
      if (pErr) {
        setFormError(`资料同步失败：${pErr.message}`);
        return;
      }
      setCode('');
      setSentTo(null);
      setCountdown(0);
      setDisplayName('');
      setPassword('');
      navigateTo('hub');
      onVerified();
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [email, sentTo, code, displayName, setFormError, setLoading, setDisplayName, setPassword, navigateTo, onVerified]);

  return {
    flow,
    refreshFlow,
    code,
    setCode,
    sending,
    countdown,
    sent: mode === 'register' && sentTo === email.trim().toLowerCase(),
    reset: () => { setCode(''); setSentTo(null); },
    sendCode,
    verifyCode,
  };
}
