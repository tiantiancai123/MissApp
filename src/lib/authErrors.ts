/**
 * Auth 错误映射 + profile 同步工具
 *
 * 从 App.tsx 拆出：登录/注册错误的中文化映射，以及登录后 upsert profile 的逻辑。
 * 放在独立文件中，方便单元测试和复用。
 */

import { supabase } from './supabase';

const PROFILES_TABLE = 'profiles';

export type AuthErrShape = { message: string; code?: string; status?: number };

/** 将 Supabase Auth 登录错误转成中文 */
export function mapLoginError(err: AuthErrShape): { title: string; message: string } {
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();

  if (code === 'user_not_found' || msg.includes('user not found')) {
    return { title: '登录失败', message: '该邮箱尚未注册，请先到「注册」创建账号。' };
  }
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return { title: '登录失败', message: '该邮箱尚未完成验证，请先查收邮件并点击验证链接后再登录。' };
  }
  if (
    code === 'email_address_invalid' ||
    code === 'validation_failed' ||
    msg.includes('invalid email') ||
    msg.includes('unable to validate email')
  ) {
    return { title: '登录失败', message: '邮箱格式不正确，请检查拼写。' };
  }
  if (
    code === 'invalid_credentials' ||
    msg.includes('invalid login credentials') ||
    msg.includes('invalid_credentials') ||
    msg.includes('invalid grant')
  ) {
    return {
      title: '登录失败',
      message: '密码不正确，或该邮箱未注册/填写有误。\n\n若从未注册，请先切换到「注册」；若已注册，请核对邮箱与密码。',
    };
  }
  if (msg.includes('network') || msg.includes('fetch') || msg.includes('failed to fetch')) {
    return { title: '登录失败', message: '网络异常，请检查网络后重试。' };
  }

  return { title: '登录失败', message: err.message || '登录失败，请稍后重试。' };
}

/** 将 Supabase Auth 注册错误转成中文 */
export function mapRegisterError(err: AuthErrShape): { title: string; message: string } {
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();

  if (code === 'user_already_exists' || code === 'email_exists' || msg.includes('already registered')) {
    return { title: '注册失败', message: '该邮箱已注册，请切换到「登录」。' };
  }
  if (code === 'signup_disabled' || msg.includes('signups not allowed')) {
    return { title: '注册失败', message: '当前已关闭新用户注册，请联系管理员。' };
  }
  if (code === 'weak_password' || msg.includes('password')) {
    return { title: '注册失败', message: err.message || '密码不符合要求，请设置更复杂的密码。' };
  }
  if (code === 'email_address_invalid' || msg.includes('invalid email')) {
    return { title: '注册失败', message: '邮箱格式不正确，请检查后重试。' };
  }
  if (msg.includes('network') || msg.includes('fetch')) {
    return { title: '注册失败', message: '网络异常，请检查网络后重试。' };
  }

  return { title: '注册失败', message: err.message || '注册失败，请稍后重试。' };
}

/** 登录后确保 profiles 表有记录（upsert） */
export async function ensureProfile(userId: string, userName: string) {
  const { error } = await supabase
    .from(PROFILES_TABLE)
    .upsert([{ id: userId, user_name: userName }], { onConflict: 'id' });
  return { error };
}