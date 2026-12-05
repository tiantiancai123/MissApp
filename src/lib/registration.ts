import type { SupabaseClient } from "@supabase/supabase-js";
import { mapRegisterError } from "./authErrors";
export function validateRegistration(email: string, password: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "请输入正确的邮箱地址";
  if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) return "请设置至少 8 位密码，包含字母和数字";
  return null;
}
export type RegistrationResult = { status: "error"; error: string } | { status: "verification-required" } | { status: "signed-in"; userId: string };
/** Follow server confirmation policy; never mistake a valid signup session for an error. */
export async function requestRegistration(auth: Pick<SupabaseClient["auth"], "signUp">, email: string, password: string, name: string): Promise<RegistrationResult> {
  const validation = validateRegistration(email, password);
  if (validation) return { status: "error", error: validation };
  const { data, error } = await auth.signUp({ email: email.trim().toLowerCase(), password, options: { data: { user_name: name } } });
  if (error) { const mapped = mapRegisterError(error); return { status: "error", error: `${mapped.title}：${mapped.message}` }; }
  if (data.session && data.user?.id) return { status: "signed-in", userId: data.user.id };
  if (data.user?.identities?.length === 0) return { status: "error", error: "这个邮箱已注册，请返回使用密码登录。如果此前获取验证码时出现提示，账号可能已创建。" };
  if (!data.user) return { status: "error", error: "注册未返回有效信息，请稍后重试。" };
  return { status: "verification-required" };
}
