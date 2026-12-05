import { AppState, type AppStateStatus } from 'react-native';
import { supabase } from './supabase';

/**
 * Edge Function 保活。
 *
 * 背景：Supabase Edge Functions 是按需 V8 isolate，
 *   - 闲置超过约 5 分钟会被回收；
 *   - 下一次冷启动 ~300–600ms。
 *   - 国内 RTT 本来就 ~170ms，叠加冷启动用户会等 ~700ms 才看到第一次响应，
 *     体感非常差，特别是用户点"AI 生成计划" / 输入框搜地点 那一瞬间。
 *
 * 策略：
 *   1) 用户登录后立刻打一发 ping，把两个常用 Function 唤醒。
 *   2) 之后每 4 分钟轮询一次（< 5 分钟回收阈值）。
 *   3) APP 切到后台时关闭定时器（省电、也尊重系统调度）；
 *      回到前台立刻补打一次 + 重启定时器。
 *
 * 安全：
 *   两个 Function 都加了"零成本 ping 分支"，不会消耗 DeepSeek / AMap 配额。
 *   ping 失败完全静默，不影响任何业务。
 */

const DEFAULT_PING_INTERVAL_MS = 4 * 60 * 1000; // 4 分钟
const MIN_PING_MS = 3 * 60 * 1000;
const MAX_PING_MS = 15 * 60 * 1000;

function getPingIntervalMs(): number {
  const raw = process.env.EXPO_PUBLIC_EDGE_KEEPALIVE_INTERVAL_MS;
  if (!raw) return DEFAULT_PING_INTERVAL_MS;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_PING_INTERVAL_MS;
  return Math.min(Math.max(Math.floor(n), MIN_PING_MS), MAX_PING_MS);
}

/**
 * 是否同时 ping `ai-plan` Function。
 *
 * ⚠️ 安全开关：默认 false，避免在还没 `supabase functions deploy ai-plan`
 * 部署本仓库最新版（含 { ping: true } 短路分支）的情况下，
 * ping 请求被老版 ai-plan 当作真实请求送进 DeepSeek 烧配额。
 *
 * 部署完一次 `supabase functions deploy ai-plan` 之后，把这里改成 true 即可。
 */
const ENABLE_AI_PLAN_PING = false;

const PING_TARGETS: Array<{ fn: 'ai-plan' | 'amap-proxy'; body: Record<string, unknown> }> = [
  // amap-proxy：即使是老版本，收到 unknown action 也只是 400 不会调用高德 API，
  // 所以无条件保活完全安全。
  { fn: 'amap-proxy', body: { action: 'ping' } },
  ...(ENABLE_AI_PLAN_PING
    ? [{ fn: 'ai-plan' as const, body: { ping: true } as Record<string, unknown> }]
    : []),
];

let timer: ReturnType<typeof setInterval> | null = null;
let appStateSub: { remove: () => void } | null = null;

async function pingOnce() {
  await Promise.allSettled(
    PING_TARGETS.map((t) =>
      supabase.functions.invoke(t.fn, { body: t.body }).catch(() => {})
    )
  );
}

function startTimer() {
  if (timer) return;
  // 立刻打一发，再每 4 分钟一次
  pingOnce();
  timer = setInterval(pingOnce, getPingIntervalMs());
}

function stopTimer() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

function onAppStateChange(state: AppStateStatus) {
  if (state === 'active') {
    // 回到前台：保活立刻续上
    startTimer();
  } else {
    // background / inactive：定时器停掉，回前台再说
    stopTimer();
  }
}

/**
 * 启动保活。多次调用安全（自动避免重复挂监听）。
 * 一般在用户登录成功后调用一次即可。
 */
export function setupKeepAlive() {
  if (!appStateSub) {
    appStateSub = AppState.addEventListener('change', onAppStateChange);
  }
  startTimer();
}

/** 退登或销毁时调用，停掉定时器并解绑 AppState 监听。 */
export function teardownKeepAlive() {
  stopTimer();
  if (appStateSub) {
    appStateSub.remove();
    appStateSub = null;
  }
}
