import { describe, it, expect } from "vitest";
import {
  allocateStays,
  clockAfter,
  dateAfter,
  validDate,
  validatePreferences,
  type Preferences,
} from "./model";
const p: Preferences = {
  city: "杭州",
  date: "2026-10-24",
  start: "13:00",
  hours: 4,
  budget: 200,
  transport: "transit",
  origin: { id: "a", name: "起点", address: "", lat: 30, lng: 120 },
  interests: "",
};
describe("weekend constraints", () => {
  it("supports decimal hours and radius while rejecting empty, nonfinite and out-of-range values", () => {
    expect(validatePreferences({ ...p, hours: 2.5, radiusKm: 2.5 })).toBeNull();
    for (const radiusKm of [0, 0.49, 10.01, NaN, Infinity]) {
      expect(validatePreferences({ ...p, radiusKm })).toContain("范围");
    }
    for (const radiusKm of [0.5, 10]) {
      expect(validatePreferences({ ...p, radiusKm })).toBeNull();
    }
  });
  it("rejects invalid dates and overnight plans", () => {
    expect(validDate("2026-02-30")).toBe(false);
    expect(validDate("2028-02-29")).toBe(true);
    expect(validatePreferences({ ...p, start: "22:00" })).toContain("当天");
    expect(validatePreferences({ ...p, budget: NaN })).toContain("预算");
    expect(validatePreferences({ ...p, origin: null as any })).toContain(
      "出发地点",
    );
  });
  it("includes return transport and rest buffer", () => {
    const legs = Array.from({ length: 4 }, () => ({
      minutes: 20,
      cost: 2,
      distance: 100,
      steps: [],
    }));
    const stays = allocateStays(4, legs, 3)!;
    expect(stays).toEqual([46, 46, 46]);
    expect(stays.reduce((a, b) => a + b, 0) + 80 + 20).toBeLessThanOrEqual(240);
    expect(allocateStays(1, legs, 3)).toBeNull();
  });
  it("keeps local calendar weekend and clock arithmetic", () => {
    expect(dateAfter(6, new Date(2026, 9, 20, 12))).toBe("2026-10-24");
    expect(clockAfter("13:25", 70)).toBe("14:35");
  });
});
