import { expect, it } from 'vitest';
import { calendarDays } from './calendar';
it('calendar handles leap February and Monday-first empty cells', () => {
  const leap=calendarDays(2028,1); expect(leap.filter(Boolean)).toHaveLength(29); expect(leap[0]).toBeNull(); expect(leap[1]).toBe(1);
  expect(calendarDays(2027,1).filter(Boolean)).toHaveLength(28);
  expect(calendarDays(2026,5)[0]).toBe(1);
});
