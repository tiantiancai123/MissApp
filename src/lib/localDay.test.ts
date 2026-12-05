import { describe, expect, it } from 'vitest';
import { getLocalDay, getLocalDayRange, getLocalMonthStartISO, parseLocalDay } from './localDay';

describe('localDay', () => {
  it('formats local calendar day with zero padding', () => {
    const d = new Date(2026, 0, 5, 3, 4, 5); // 本地 2026-01-05 03:04:05
    expect(getLocalDay(d)).toBe('2026-01-05');
  });

  it('uses local date, not UTC date, around midnight', () => {
    // 本地 00:30：UTC 日期可能仍是前一天（东八区），本地日必须是当天
    const d = new Date(2026, 9, 15, 0, 30, 0);
    expect(getLocalDay(d)).toBe('2026-10-15');
    const utcDay = d.toISOString().slice(0, 10);
    if (d.getTimezoneOffset() < 0) {
      // 东半球：UTC 日期落后一天
      expect(utcDay).not.toBe('2026-10-15');
    }
  });

  it('parses YYYY-MM-DD into local midnight', () => {
    const d = parseLocalDay('2026-10-15');
    expect(d).not.toBeNull();
    expect(d!.getFullYear()).toBe(2026);
    expect(d!.getMonth()).toBe(9);
    expect(d!.getDate()).toBe(15);
    expect(d!.getHours()).toBe(0);
    expect(parseLocalDay('bad')).toBeNull();
  });

  it('builds a [start, end) range that spans exactly one local day', () => {
    const { start, end } = getLocalDayRange('2026-10-15');
    const s = new Date(start);
    const e = new Date(end);
    expect(e.getTime() - s.getTime()).toBe(24 * 60 * 60 * 1000);
    expect(s.getHours()).toBe(0);
    expect(getLocalDay(s)).toBe('2026-10-15');
    expect(getLocalDay(new Date(e.getTime() - 1))).toBe('2026-10-15');
    expect(start.endsWith('Z')).toBe(true);
  });

  it('month start is local first day at midnight', () => {
    const s = new Date(getLocalMonthStartISO(new Date(2026, 9, 15, 12)));
    expect(s.getDate()).toBe(1);
    expect(s.getMonth()).toBe(9);
    expect(s.getHours()).toBe(0);
  });
});
