// supabase/functions/ai-plan/index.ts
//
// 客户端 src/lib/aiPlan.ts 的服务端等价物。
// 把"调 DeepSeek 生成今日出游计划"挪到 Edge Function，主要解决：
//   1) DEEPSEEK_API_KEY 不再写死在 APP 里（之前反编译就能看到）；
//   2) 服务端可以加限频、审计、模型切换、做 prompt 微调而不用发版 APP；
//   3) 后续要切 OpenAI / Moonshot / 智谱，只改这一个文件即可。
//
// 部署：
//   supabase secrets set DEEPSEEK_API_KEY=sk-xxxxx
//   supabase secrets set DEEPSEEK_BASE_URL=https://api.deepseek.com/v1   # 可选
//   supabase secrets set DEEPSEEK_MODEL=deepseek-chat                    # 可选
//   supabase functions deploy ai-plan
//
// 本地调试：
//   supabase functions serve ai-plan --env-file ./supabase/.env.local
//
// 客户端调用：
//   const { data, error } = await supabase.functions.invoke('ai-plan', { body: { input } });
//
// 注意：
//   Supabase Edge Functions 默认会校验 Authorization header（必须是合法的用户 JWT 或 anon key）。
//   supabase-js 客户端的 invoke() 已经自动带上 session.access_token，无需手动加。
//   未登录用户带 anon key 也能调；如果想强制只有登录用户能用，可在客户端的 supabase.auth.getUser()
//   后再 invoke，或在本函数顶部加一段 verify_jwt 检查（这里暂未强制，AI 失败会兜底，安全风险低）。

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

// CORS：APP 走 supabase-js invoke 时其实不太需要严格的 CORS（Deno Edge 会处理）；
// 但 web 端 / Studio 调试时能省心，统一加上。
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  // 1. 解析入参
  let input = '';
  let isPing = false;
  try {
    const body = await req.json();
    input = String(body?.input ?? '').trim();
    isPing = body?.ping === true;
  } catch {
    // 允许 body 为空，按"无输入"处理
  }

  // 1.5 保活路径：客户端会每隔几分钟发 { ping: true } 把 isolate 唤醒，
  // 这条直接在解析完 body 之后短路返回，不会去碰 DeepSeek API 的配额。
  if (isPing) return jsonResponse({ ok: true, pong: true });

  // 2. 读环境变量
  const apiKey = Deno.env.get('DEEPSEEK_API_KEY');
  if (!apiKey) {
    return jsonResponse({ error: 'AI 服务未配置（管理员未设置 DEEPSEEK_API_KEY）' }, 503);
  }
  const baseUrl = Deno.env.get('DEEPSEEK_BASE_URL') || 'https://api.deepseek.com/v1';
  const model = Deno.env.get('DEEPSEEK_MODEL') || 'deepseek-chat';

  // 3. 拼 user prompt
  const userPrompt = input
    ? `用户描述：${input}\n\n请基于以上描述，生成今日出游计划。`
    : `用户没有特别描述，请生成一份适合今天的随机风格的"独自小出游"计划。`;

  // 4. 调上游（30 秒超时；DeepSeek 偶尔会慢，但比这更长用户也等不动）
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.85,
        max_tokens: 800,
        // DeepSeek 兼容 OpenAI 的 json_object 模式，能强制输出合法 JSON
        response_format: { type: 'json_object' },
      }),
      signal: ctrl.signal,
    });

    if (!upstream.ok) {
      const txt = await upstream.text().catch(() => '');
      // DeepSeek 把"账户余额不足"返回 402（不是常见的 401），所以专门翻译一下
      let friendly: string;
      if (upstream.status === 402) friendly = 'DeepSeek 账户余额不足，请去 platform.deepseek.com 充值';
      else if (upstream.status === 401) friendly = 'AI Key 无效（管理员需检查 DEEPSEEK_API_KEY）';
      else if (upstream.status === 429) friendly = 'AI 调用过于频繁，稍后再试';
      else if (upstream.status >= 500) friendly = `AI 服务暂时不可用 (HTTP ${upstream.status})`;
      else friendly = `HTTP ${upstream.status}`;
      // 把 502 抛回客户端，客户端会触发 fallback（规则随机生成）
      return jsonResponse({ error: friendly, upstream: txt.slice(0, 200) }, 502);
    }

    const json = await upstream.json();
    const content = json?.choices?.[0]?.message?.content || '{}';

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      return jsonResponse({ error: 'AI 返回的不是合法 JSON', raw: String(content).slice(0, 200) }, 502);
    }

    const stepsRaw = (parsed as { steps?: unknown })?.steps;
    if (!Array.isArray(stepsRaw) || stepsRaw.length === 0) {
      return jsonResponse({ error: 'AI 返回的 steps 为空' }, 502);
    }

    const steps = stepsRaw.map((s) => String(s).trim()).filter(Boolean).slice(0, 8);
    if (steps.length === 0) {
      return jsonResponse({ error: 'AI 返回的 steps 全是空字符串' }, 502);
    }

    return jsonResponse({ steps });
  } catch (e) {
    const aborted = (e as { name?: string })?.name === 'AbortError';
    return jsonResponse(
      { error: aborted ? 'AI 请求超时（30s）' : ((e as Error)?.message || String(e)) },
      502,
    );
  } finally {
    clearTimeout(timer);
  }
});
