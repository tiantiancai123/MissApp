import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView } from 'react-native';
import { PaperSafeAreaView, Text } from './Paper';
import { Button, Field, s } from '../weekend/ui';
import { supabase } from '../lib/supabase';
import { validateRegistration } from '../lib/registration';

/** 验证恢复邮件的真实验证码；邮件模板须使用 Token，不依赖客户端回调链接。 */
export function PasswordRecoveryModal({ initialEmail, onClose }: { initialEmail: string; onClose: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [verified, setVerified] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const recoverySession = useRef(false);
  const lock = useRef(false);
  useEffect(() => { if (!cooldown) return; const t = setTimeout(() => setCooldown(n => n - 1), 1000); return () => clearTimeout(t); }, [cooldown]);
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : '暂时无法处理，请重试'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function close() {
    if (busy) return;
    await run(async () => {
      if (recoverySession.current) { const r = await supabase.auth.signOut(); if (r.error) throw r.error; }
      onClose();
    });
  }
  const send = () => run(async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error('请填写有效邮箱');
    const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase());
    if (e) throw e;
    setSent(true); setCooldown(60);
  });
  const verify = () => run(async () => {
    if (!/^\d{6}$/.test(code.trim())) throw new Error('请输入邮件中的 6 位验证码');
    const { error: e } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'recovery' });
    if (e) throw e;
    recoverySession.current = true; setVerified(true);
  });
  const reset = () => run(async () => {
    const invalid = validateRegistration(email.trim(), password);
    if (invalid) throw new Error(invalid);
    const { error: e } = await supabase.auth.updateUser({ password });
    if (e) throw e;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw signOutError;
    recoverySession.current = false; setPassword(''); setDone(true);
  });
  return <Modal animationType="slide" onRequestClose={() => { void close(); }}><PaperSafeAreaView><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
    <Button title="‹ 返回登录" secondary disabled={busy} onPress={() => { void close(); }} />
    <Text style={s.heading}>{done ? '密码已更新' : '找回自己的账号'}</Text>
    {done ? <Text style={s.body}>请返回后使用新密码登录。</Text> : <>
      <Text style={s.body}>验证邮箱后设置新密码。邮件无法发送时会保留错误信息，可以稍后重试。</Text>
      <Field label="账号邮箱" value={email} onChange={setEmail} disabled={busy || sent} />
      {!verified && <Button title={cooldown ? `${cooldown} 秒后可重发` : sent ? '重新发送恢复邮件' : '发送恢复邮件'} busy={busy} disabled={cooldown > 0} onPress={() => { void send(); }} />}
      {sent && !verified && <><Text style={s.small}>如果该邮箱可恢复账号，系统会发送邮件；请检查收件箱和垃圾邮件。</Text><Field label="邮件验证码" value={code} onChange={setCode} disabled={busy} /><Button title="验证邮箱" busy={busy} onPress={() => { void verify(); }} /></>}
      {verified && <><Field label="新密码（至少8位，含字母和数字）" value={password} onChange={setPassword} disabled={busy} secure /><Button title="保存新密码" busy={busy} onPress={() => { void reset(); }} /></>}
    </>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  </ScrollView></PaperSafeAreaView></Modal>;
}
