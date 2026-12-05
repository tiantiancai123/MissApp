import { beforeEach, describe, expect, it, vi } from "vitest";
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("../lib/supabase", () => ({
  supabase: { functions: { invoke } },
}));
import { places, route, buildWeekend, nearbyPlaces } from "./api";
import type { Preferences, Place } from "./model";

describe("weekend map requests", () => {
  beforeEach(() => { invoke.mockReset(); });
  it("maps new transport choices to modes supported by the deployed route proxy", async () => {
    const p = { id: "1", name: "公园", address: "", lat: 30, lng: 120 };
    invoke.mockResolvedValue({ data: { leg: { minutes: 10, distance: 1000, cost: null, steps: [] } }, error: null });
    await route(p, p, "shared_bike", "杭州");
    expect(invoke.mock.calls[0][1].body.transport).toBe("bike");
    await route(p, p, "taxi", "杭州");
    expect(invoke.mock.calls[1][1].body.transport).toBe("drive");
  });
  it("accepts a custom radius without passing unsupported values to the deployed proxy or leaking outside places", async () => {
    const origin = { id: "origin", name: "起点", address: "", lat: 0, lng: 0 };
    const inside = { ...origin, id: "inside", lat: 0.01 };
    const outside = { ...origin, id: "outside", lat: 0.025 };
    invoke.mockResolvedValue({ data: { pois: [inside, outside], partial: true }, error: null });
    expect(await nearbyPlaces(origin, 2.5)).toEqual({ pois: [inside], partial: true });
    expect(invoke).toHaveBeenCalledWith("amap-proxy", {
      body: { action: "weekend-nearby", lat: "0", lng: "0", radius: "3000" }, timeout: 20000,
    });
    invoke.mockClear();
    await expect(nearbyPlaces(origin, 10.1)).rejects.toThrow("0.5至10");
    await expect(nearbyPlaces(origin, NaN)).rejects.toThrow("0.5至10");
    expect(invoke).not.toHaveBeenCalled();
  });
  it("queries two independent legs concurrently, preserves route order and reuses legs when shortening a plan", async () => {
    let active = 0,
      peak = 0;
    const calls: string[] = [];
    invoke.mockImplementation(async (_name, { body }) => {
      active++;
      peak = Math.max(peak, active);
      const key = body.origin + ">" + body.destination;
      calls.push(key);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return {
        data: {
          leg: {
            minutes: 50,
            distance: 1000,
            cost: 1,
            steps: [{ instruction: key, minutes: 50 }],
          },
        },
        error: null,
      };
    });
    const point = (i: number): Place => ({
      id: String(i),
      name: String(i),
      address: "",
      lng: i,
      lat: 0,
    });
    const preferences: Preferences = {
      city: "杭州",
      date: "2026-10-24",
      start: "10:00",
      hours: 4,
      budget: 100,
      transport: "transit",
      origin: point(0),
      interests: "",
    };
    const result = await buildWeekend(preferences, 0, [
      point(1),
      point(2),
      point(3),
    ]);
    expect(peak).toBe(2);
    expect(result.places).toHaveLength(2);
    expect(result.legs.map((l) => l.steps[0].instruction)).toEqual([
      "0,0>1,0",
      "1,0>2,0",
      "2,0>0,0",
    ]);
    expect(calls.filter((c) => c === "0,0>1,0")).toHaveLength(1);
    expect(calls).toHaveLength(5);
  });
  it("uses a timeout so a failed network does not leave the planner busy forever", async () => {
    invoke.mockResolvedValue({ data: { pois: [] }, error: null });
    expect(await places("公园", "杭州")).toEqual([]);
    expect(invoke).toHaveBeenCalledWith("amap-proxy", {
      body: { action: "weekend-search", keyword: "公园", city: "杭州" },
      timeout: 20000,
    });
  });
  it("reads the old deployed function's error body instead of a generic HTTP message", async () => {
    invoke.mockResolvedValue({
      data: null,
      error: {
        message: "Edge Function returned a non-2xx status code",
        context: new Response(
          JSON.stringify({ error: "未知 action: weekend-search" }),
          { status: 400 },
        ),
      },
    });
    await expect(places("公园", "杭州")).rejects.toThrow(
      "路线服务尚未完成更新",
    );
  });
  it("does not turn missing transit data into a successful route", async () => {
    invoke.mockResolvedValue({ data: {}, error: null });
    const p = { id: "1", name: "公园", address: "", lat: 30, lng: 120 };
    await expect(route(p, p, "transit", "杭州")).rejects.toThrow(
      "没有可用交通方案",
    );
  });
});
