import { supabase } from './supabase';
import { generateDayOutPlan } from './dayOutPlan';
import { logDebug } from './debugLog';

/**
 * AI 一键生成今日出游计划。
 *
 * 客户端 → Edge Function `ai-plan` → DeepSeek。
 *
 * 历史变更：
 *   v1（已淘汰）：客户端直连 DeepSeek，DEEPSEEK_API_KEY 写在 src/lib/aiConfig.ts，
 *                 反编译 APK 就能拿到 key，存在被刷爆的风险。
 *   v2（当前）  ：调用 supabase.functions.invoke('ai-plan')，key 完全在服务端，
 *                 客户端只持有用户 JWT，无法直接调上游 API。
 *                 服务端调用失败时仍走本地 generateDayOutPlan() 兜底，
 *                 让"无 AI 体验"和"AI 体验"无缝降级。
 */
export type AiPlanResult = {
  steps: string[];
  /** ai = Edge Function 真的调通了 DeepSeek；fallback = 调用失败/超时/无 key，回退规则随机 */
  source: 'ai' | 'fallback';
  /** 仅 fallback 时有 */
  error?: string;
};

export async function generateAiPlan(userInput: string): Promise<AiPlanResult> {
  const trimmed = (userInput || '').trim();
  logDebug('ai:start', { len: trimmed.length });

  try {
    // supabase-js 会自动把当前 session 的 access_token 拼到 Authorization header
    const { data, error } = await supabase.functions.invoke('ai-plan', {
      body: { input: trimmed },
    });

    // 1) 网络/HTTP 层错误（FunctionsHttpError / FunctionsRelayError / FunctionsFetchError）
    //    invoke() 把所有非 2xx 都包成 error 抛回来，data 就拿不到了
    if (error) {
      logDebug('ai:invoke-err', { name: error.name, msg: error.message });
      // 502 时 Edge Function 还是会返回 JSON body，supabase-js 把它附在 error.context 上
      const ctx = (error as { context?: { body?: string } }).context;
      let serverMsg = '';
      if (ctx?.body) {
        try {
          const j = JSON.parse(ctx.body);
          serverMsg = j?.error || '';
        } catch { /* 忽略解析失败 */ }
      }
      return {
        steps: generateDayOutPlan(),
        source: 'fallback',
        error: serverMsg || error.message || 'AI 调用失败',
      };
    }

    // 2) 业务层错误：HTTP 200 但 data.error 有值（按目前 Edge Function 实现这种分支不会走到，
    //    但保留兜底，万一以后 Edge Function 行为变了，这里也不会炸）
    if (data?.error) {
      logDebug('ai:server-err', { msg: data.error });
      return { steps: generateDayOutPlan(), source: 'fallback', error: data.error };
    }

    // 3) 正常路径
    const steps = Array.isArray(data?.steps)
      ? data.steps.map((s: unknown) => String(s).trim()).filter(Boolean).slice(0, 8)
      : [];
    if (steps.length === 0) {
      return { steps: generateDayOutPlan(), source: 'fallback', error: 'AI 返回的 steps 为空' };
    }
    logDebug('ai:ok', { steps: steps.length });
    return { steps, source: 'ai' };
  } catch (e: unknown) {
    const msg = (e as Error)?.message || String(e);
    logDebug('ai:err', { msg });
    return { steps: generateDayOutPlan(), source: 'fallback', error: msg };
  }
}

/**
 * 是否启用 AI 入口（决定 UI 是否显示"AI 一键生成"按钮）。
 *
 * 现在 key 在服务端，客户端无法判断"管理员有没有配 key"。
 * 这里直接返回 true：服务端真没配 key 时，调用会拿到 503 + 友好错误并自动 fallback，
 * 用户只是看到"AI 没用上，给你来一份随机的"的提示，体验不差。
 */
export function isAiConfigured(): boolean {
  return true;
}
