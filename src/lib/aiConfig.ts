/**
 * AI 服务配置。
 *
 * 默认接 DeepSeek（兼容 OpenAI Chat Completions 协议、国内可直连、价格便宜）。
 * 申请 Key：https://platform.deepseek.com/api_keys
 *
 * 想换其它兼容 OpenAI 协议的服务（OpenAI / Moonshot / 智谱 等），
 * 只需要把下面三个常量改成对应 base_url + model 即可。
 *
 * ⚠️ 安全提示：
 *   把 API Key 直接写在客户端会被反编译看到。生产环境强烈建议改为：
 *   1) 把 key 存在 Supabase Edge Function 里，APP 调你的 function
 *   2) 或者用 OpenRouter / 自家代理
 *
 *   当前阶段先客户端直连，跑通流程后再迁移。
 */

/** DeepSeek API Key（留空则走规则随机兜底，不会调 AI） */
export const DEEPSEEK_API_KEY = '<REDACTED>';

/** OpenAI 兼容协议的 base url */
export const DEEPSEEK_BASE_URL = 'https://api.deepseek.com/v1';

/** 模型名 */
export const DEEPSEEK_MODEL = 'deepseek-chat';
