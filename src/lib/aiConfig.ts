/**
 * @deprecated  AI 配置已经全部迁移到 Supabase Edge Function `ai-plan`。
 *
 * 旧版（v1）这里硬编码了 DEEPSEEK_API_KEY、DEEPSEEK_BASE_URL、DEEPSEEK_MODEL，
 * 客户端直连 DeepSeek。该写法存在严重安全风险（反编译 APK 即可拿到 key），
 * 现已下线。
 *
 * 新版（v2）：
 *   - DEEPSEEK_API_KEY / BASE_URL / MODEL 全部存在 Supabase Edge Function 的环境变量里：
 *       supabase secrets set DEEPSEEK_API_KEY=sk-xxxx
 *       supabase secrets set DEEPSEEK_BASE_URL=https://api.deepseek.com/v1   # 可选
 *       supabase secrets set DEEPSEEK_MODEL=deepseek-chat                    # 可选
 *   - 客户端通过 supabase.functions.invoke('ai-plan', { body: { input } }) 调用，
 *     具体见 src/lib/aiPlan.ts。
 *
 * 此文件保留**只是为了避免老历史 import 路径报错**。
 * 一旦确认全代码库不再 import 它，可以直接删除。
 */
export const __AI_CONFIG_MOVED_TO_EDGE_FUNCTION__ = true;
