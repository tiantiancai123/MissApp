/**
 * 「今天」统一按**设备本地时区**计算。
 *
 * 旧代码到处用 `new Date().toISOString().slice(0, 10)`，那是 UTC 日期——
 * 国内用户每天 00:00–08:00 这 8 小时内会拿到"昨天"，导致今日计划 / 今日打卡 /
 * 匹配日期 / 缓存校验全部错位。
 */

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 本地日历日，格式 YYYY-MM-DD */
export function getLocalDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 解析 YYYY-MM-DD 为本地 0 点的 Date；格式非法时返回 null */
export function parseLocalDay(day: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * 本地日历日对应的 [start, end) 区间，返回**带时区信息**的 ISO 串（UTC，末尾 Z），
 * 可直接交给 PostgREST 做 timestamptz 比较：`.gte('checked_at', start).lt('checked_at', end)`。
 */
export function getLocalDayRange(day: string = getLocalDay()): { start: string; end: string } {
  const startDate = parseLocalDay(day) ?? new Date(new Date().setHours(0, 0, 0, 0));
  const endDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 1, 0, 0, 0, 0);
  return { start: startDate.toISOString(), end: endDate.toISOString() };
}

/** 本月 1 号本地 0 点的 ISO 串（带时区） */
export function getLocalMonthStartISO(d: Date = new Date()): string {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0).toISOString();
}
