import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../../supabaseConfig";
import { createTimedFetch } from "./network";
export type SignupFlow = "loading" | "password" | "otp" | "unavailable";
export async function loadSignupFlow(): Promise<SignupFlow> {
  const response = await createTimedFetch(fetch)(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_ANON_KEY } });
  if (!response.ok) throw new Error("暂时无法读取注册方式，请重试。");
  const settings = await response.json();
  if (settings.disable_signup || !settings.external?.email) return "unavailable";
  return settings.mailer_autoconfirm === true ? "password" : "otp";
}
