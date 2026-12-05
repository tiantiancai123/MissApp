import { describe, expect, it } from "vitest";
import { buildLocalOptions, distanceMeters, planLocalRoute } from "./localPlanner";
import type { Place, Preferences } from "./model";
const origin: Place = {
  id: "here",
  name: "当前位置",
  address: "",
  lat: 30,
  lng: 120,
};
const prefs: Preferences = {
  origin,
  city: "",
  date: "2026-10-24",
  start: "13:00",
  hours: 4,
  budget: 200,
  transport: "walk",
  radiusKm: 3,
  interests: "",
};
const pool: Place[] = (
  ["food", "cafe", "walk", "culture", "play", "craft"] as const
).map((kind, i) => ({
  ...origin,
  id: kind,
  name: kind,
  kind,
  lat: 30 + (i + 1) * 0.0002,
}));
describe("nearby weekend combinations", () => {
  it("budgets shared-bike rental and taxi rides separately while keeping time and spending constraints", () => {
    const selected = [pool[2]];
    const ownBike = planLocalRoute({ ...prefs, transport: "bike", budget: 0 }, 1, selected)!;
    const sharedBike = planLocalRoute({ ...prefs, transport: "shared_bike" }, 1, selected)!;
    const taxi = planLocalRoute({ ...prefs, transport: "taxi" }, 1, selected)!;
    expect(ownBike.transportBudget).toBe(0);
    expect(sharedBike.transportBudget).toBe(10);
    expect(taxi.transportBudget).toBeGreaterThanOrEqual(30);
    expect(sharedBike.legs.every((l) => Number.isFinite(l.minutes))).toBe(true);
    expect(taxi.legs.every((l) => Number.isFinite(l.minutes))).toBe(true);
    expect(planLocalRoute({ ...prefs, transport: "taxi", budget: 20 }, 1, selected)).toBeNull();
    expect(planLocalRoute({ ...prefs, transport: "shared_bike", budget: 0 }, 1, selected)).toBeNull();
  });
  it("produces three distinct styles with real POIs, time, spend and return buffer within constraints", () => {
    const options = buildLocalOptions(prefs, pool);
    expect(options.every((o) => !!o.value)).toBe(true);
    expect(options[0].value!.places[0].kind).toMatch(/food|cafe/);
    expect(options[1].value!.places[0].kind).toBe("walk");
    expect(options[2].value!.places[0].kind).toMatch(/play|craft/);
    expect(new Set(options.map((o) => o.value!.places[0].id)).size).toBe(3);
    for (const { value } of options) {
      expect(
        value!.places.every((p) => pool.some((real) => real.id === p.id)),
      ).toBe(true);
      expect(new Set(value!.places.map((p) => p.kind)).size).toBe(
        value!.places.length,
      );
      expect(
        value!.activities!.reduce(
          (n, a) => n + a.budget,
          value!.transportBudget!,
        ),
      ).toBeLessThanOrEqual(prefs.budget);
      expect(
        value!.legs.reduce((n, l) => n + l.minutes, 20) +
          value!.stayMinutes.reduce((a, b) => a + b, 0),
      ).toBeLessThanOrEqual(prefs.hours * 60);
      expect(value!.legs).toHaveLength(value!.places.length + 1);
      expect(value!.legs.every((l) => l.steps.length === 0)).toBe(true);
    }
  });
  it("never substitutes an outside-radius landmark or fabricates missing experiences", () => {
    const far = { ...pool[5], id: "far", lat: 31 };
    expect(distanceMeters(origin, far)).toBeGreaterThan(3000);
    const options = buildLocalOptions(prefs, [pool[0], pool[1], pool[2], far]);
    expect(options[2].value).toBeNull();
    expect(options[2].reason).toContain("手作或娱乐");
    expect(
      options.flatMap((o) => o.value?.places || []).some((p) => p.id === "far"),
    ).toBe(false);
    expect(buildLocalOptions(prefs, []).every((o) => o.value === null)).toBe(
      true,
    );
  });
  it("supports zero-budget walks but does not invent free paid activities", () => {
    const result = buildLocalOptions({ ...prefs, budget: 0 }, pool);
    expect(result[0].value).toBeNull();
    expect(result[2].value).toBeNull();
    expect(result[1].value!.activities![0].budget).toBe(0);
    expect(result[1].value!.transportBudget).toBe(0);
    expect(
      buildLocalOptions({ ...prefs, budget: 0 }, [{ ...pool[2], cost: 20 }])[1]
        .value,
    ).toBeNull();
  });
  it("rejects misleading craft drinks, fruit shops and group chess venues", () => {
    const falseMatches: Place[] = [
      {
        ...pool[3],
        id: "fruit",
        name: "舒婷果业",
        category: "购物服务;综合市场;果品市场",
      },
      {
        ...pool[5],
        id: "tea",
        name: "阿嬷手作",
        category: "餐饮服务;冷饮店;冷饮店",
      },
      {
        ...pool[4],
        id: "chess",
        name: "鼎丰棋牌",
        category: "体育休闲服务;娱乐场所;棋牌室",
      },
    ];
    const result = buildLocalOptions(prefs, [
      pool[0],
      pool[1],
      pool[2],
      ...falseMatches,
    ]);
    expect(result[2].value).toBeNull();
    expect(
      result
        .flatMap((o) => o.value?.places || [])
        .some((p) => falseMatches.some((f) => f.id === p.id)),
    ).toBe(false);
  });
  it("honors supplied merchant costs, short schedules, duplicate records and invalid input", () => {
    const pricey = pool.map((p) =>
      p.kind === "play" || p.kind === "craft" ? { ...p, cost: 500 } : p,
    );
    expect(buildLocalOptions(prefs, pricey)[2].value).toBeNull();
    const result = buildLocalOptions({ ...prefs, hours: 2 }, [
      ...pool,
      ...pool,
    ]);
    for (const option of result)
      if (option.value) {
        expect(new Set(option.value.places.map((p) => p.id)).size).toBe(
          option.value.places.length,
        );
        expect(
          option.value.legs.reduce((n, l) => n + l.minutes, 20) +
            option.value.stayMinutes.reduce((a, b) => a + b, 0),
        ).toBeLessThanOrEqual(120);
      }
    expect(() => buildLocalOptions({ ...prefs, radiusKm: 0 }, pool)).toThrow(
      "范围",
    );
  });
});
