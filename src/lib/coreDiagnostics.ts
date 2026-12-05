// 仅本机内存中的聚合计数，不发送账号、坐标、笔记、聊天或图片链接。
export type CoreEvent = 'map_ok' | 'map_failed' | 'route_generated' | 'route_saved' | 'stop_visited' | 'stop_skipped' | 'trip_ended' | 'trip_replanned';
const stats = new Map<CoreEvent, { count: number; totalMs: number; maxMs: number }>();
export function recordCoreEvent(event: CoreEvent, durationMs = 0) {
  const duration = Number.isFinite(durationMs) ? Math.max(0, Math.min(120000, durationMs)) : 0;
  const previous = stats.get(event) || { count: 0, totalMs: 0, maxMs: 0 };
  stats.set(event, { count: previous.count + 1, totalMs: previous.totalMs + duration, maxMs: Math.max(previous.maxMs, duration) });
}
export function getCoreDiagnostics() { return Object.fromEntries([...stats].map(([event, data]) => [event, { ...data, averageMs: Math.round(data.totalMs / data.count) }])); }
export function clearCoreDiagnostics() { stats.clear(); }
