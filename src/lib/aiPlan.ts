import { DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL } from './aiConfig';
import { generateDayOutPlan } from './dayOutPlan';
import { logDebug } from './debugLog';

export type AiPlanResult = {
  steps: string[];
  /** ai = 真的调 AI 生成；fallback = 没配 key 或调用失败，回退到规则随机 */
  source: 'ai' | 'fallback';
  /** 调用失败时的错误信息（仅 fallback 时有） */
  error?: string;
};

const SYSTEM_PROMPT = `你是「治愈系生活博主」，擅长给独自出门玩的人写"今日出游计划"。

# 严格要求
1. 输出 5–7 条步骤，每条独立，依次执行。
2. 风格：温暖、不说教、可执行、避免商业感、避免英文与表情符号过多。
3. 内容覆盖：
   - 1 条穿搭/状态建议（如幸运色、是否化妆/扎头发）
   - 2–3 条主活动（户外散步/登小山/逛街区/看展/书店/公园 等）
   - 1 条用餐安排（**不写具体店名**，用"搜你想吃的品类，按列表第 N 家"等随机规则代替）
   - 1 条小亮点 / 一日收尾
4. 每条 30–80 个汉字，控制好节奏。
5. 不要出现"第一步""第二步"等编号字眼，每条本身就是独立行。
6. **必须严格输出 JSON**，格式：{"steps": ["...", "...", ...]}，除此外不要有任何多余文字。

# 用户的输入会描述：心情、天气、可用时长、想做的事 等。
# 根据用户输入个性化生成，但不能离题：始终是"独自一日小出游"的安排。`;

/**
 * 用 AI 生成一份今日出游计划。
 *
 * 调用流程：
 *   1) 没配 DEEPSEEK_API_KEY → 直接走规则随机（fallback）
 *   2) 调 DeepSeek Chat Completions API（30 秒超时）
 *   3) 解析 JSON.steps 数组成功 → 返回 AI 结果
 *   4) 任何失败（网络、限流、解析、内容不合规）→ 回退规则随机，UI 用户无感
 */
export async function generateAiPlan(userInput: string): Promise<AiPlanResult> {
  const trimmedInput = (userInput || '').trim();

  if (!DEEPSEEK_API_KEY) {
    logDebug('ai:no-key');
    return { steps: generateDayOutPlan(), source: 'fallback', error: 'AI key 未配置' };
  }

  const userPrompt = trimmedInput
    ? `用户描述：${trimmedInput}\n\n请基于以上描述，生成今日出游计划。`
    : `用户没有特别描述，请生成一份适合今天的随机风格的"独自小出游"计划。`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    logDebug('ai:start', { len: trimmedInput.length });
    const res = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.85,
        max_tokens: 800,
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      logDebug('ai:http-err', { status: res.status, body: txt.slice(0, 200) });
      // DeepSeek 把"账户余额不足"返回成 402 而不是常见的 401，这里特殊处理一下，给用户清楚的指引
      let friendly: string;
      if (res.status === 402) friendly = 'DeepSeek 账户余额不足，请去 platform.deepseek.com 充值';
      else if (res.status === 401) friendly = 'AI Key 无效，请检查 aiConfig.ts 里的 DEEPSEEK_API_KEY';
      else if (res.status === 429) friendly = 'AI 调用过于频繁，稍后再试';
      else if (res.status >= 500) friendly = 'AI 服务暂时不可用（HTTP ' + res.status + '）';
      else friendly = 'HTTP ' + res.status;
      return { steps: generateDayOutPlan(), source: 'fallback', error: friendly };
    }

    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content || '{}';
    let parsed: any;
    try {
      parsed = JSON.parse(content);
    } catch {
      logDebug('ai:bad-json', content.slice(0, 200));
      return { steps: generateDayOutPlan(), source: 'fallback', error: 'AI 返回的不是合法 JSON' };
    }

    if (!Array.isArray(parsed?.steps) || parsed.steps.length === 0) {
      logDebug('ai:empty-steps');
      return { steps: generateDayOutPlan(), source: 'fallback', error: 'AI 返回的 steps 为空' };
    }

    const steps = parsed.steps.map((s: any) => String(s).trim()).filter(Boolean).slice(0, 8);
    if (steps.length === 0) {
      return { steps: generateDayOutPlan(), source: 'fallback', error: 'AI 返回的 steps 全是空字符串' };
    }
    logDebug('ai:ok', { steps: steps.length });
    return { steps, source: 'ai' };
  } catch (e: any) {
    const aborted = e?.name === 'AbortError';
    logDebug('ai:err', { aborted, msg: e?.message || String(e) });
    return {
      steps: generateDayOutPlan(),
      source: 'fallback',
      error: aborted ? 'AI 请求超时（30s）' : (e?.message || String(e)),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** UI 可用：判断是否配置了 AI key（决定按钮文案） */
export function isAiConfigured(): boolean {
  return Boolean(DEEPSEEK_API_KEY);
}
