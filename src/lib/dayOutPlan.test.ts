import { describe, expect, it, vi } from 'vitest';
import { generateDayOutPlan } from './dayOutPlan';

describe('generateDayOutPlan', () => {
  it('returns non-empty steps with stable random source', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.3);
    const steps = generateDayOutPlan();
    spy.mockRestore();

    expect(Array.isArray(steps)).toBe(true);
    expect(steps.length).toBeGreaterThanOrEqual(5);
    expect(steps.length).toBeLessThanOrEqual(7);
    for (const step of steps) {
      expect(typeof step).toBe('string');
      expect(step.trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps output in expected range across multiple random values', () => {
    const values = [0.01, 0.2, 0.49, 0.6, 0.8, 0.99];
    for (const v of values) {
      const spy = vi.spyOn(Math, 'random').mockReturnValue(v);
      const steps = generateDayOutPlan();
      spy.mockRestore();

      expect(steps.length).toBeGreaterThanOrEqual(5);
      expect(steps.length).toBeLessThanOrEqual(7);
      expect(steps.some((s) => s.includes('幸运色'))).toBe(true);
    }
  });
});
