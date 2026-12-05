// 简易的内存 debug log buffer，用于在 Android 上看 amap / 定位等调试信息
// 不依赖 console（在 release build 里 console 会被吃掉）

export type DebugEntry = {
  t: number;
  tag: string;
  data: any;
};

const buffer: DebugEntry[] = [];
const MAX_ENTRIES = 300;
const listeners = new Set<() => void>();

export function logDebug(tag: string, data?: any): void {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return;
  buffer.push({ t: Date.now(), tag, data });
  if (buffer.length > MAX_ENTRIES) buffer.shift();
  for (const fn of listeners) {
    try { fn(); } catch {}
  }
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    try { console.log('[' + tag + ']', data); } catch {}
  }
}

export function getDebugLogs(): DebugEntry[] {
  return buffer.slice();
}

export function clearDebugLogs(): void {
  buffer.length = 0;
  for (const fn of listeners) {
    try { fn(); } catch {}
  }
}

export function subscribeDebugLogs(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 格式化一条 entry 为可读字符串 */
export function formatEntry(e: DebugEntry): string {
  const d = new Date(e.t);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}.${String(d.getMilliseconds()).padStart(3, '0')}`;
  let body: string;
  try {
    if (e.data === undefined) body = '';
    else if (typeof e.data === 'string') body = e.data;
    else body = JSON.stringify(e.data);
  } catch {
    body = String(e.data);
  }
  return `${time}  [${e.tag}]  ${body}`;
}
