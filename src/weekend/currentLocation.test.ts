import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ permission: vi.fn(), services: vi.fn(), gps: vi.fn(), map: vi.fn() }));
vi.mock("react-native", () => ({ Platform: { OS: "android" }, NativeModules: { WeekendLocation: { getCurrentPosition: mocks.gps } } }));
vi.mock("expo-location", () => ({ hasServicesEnabledAsync: mocks.services }));
vi.mock("../privacy/permissions", () => ({ requestLocationPermission: mocks.permission }));
vi.mock("./api", () => ({ invokeMap: mocks.map }));
import { clearWeekendLocationCache, currentWeekendLocation, getCachedWeekendLocation } from "./currentLocation";
describe("foreground location reuse", () => {
  beforeEach(() => {
    clearWeekendLocationCache(); vi.clearAllMocks();
    mocks.permission.mockResolvedValue({ granted: true }); mocks.services.mockResolvedValue(true);
    mocks.gps.mockResolvedValue({ timestamp: Date.now(), coords: { latitude: 30, longitude: 120, accuracy: 80 } });
    mocks.map.mockResolvedValue({ origin: { id: "current-location", lat: 30, lng: 120, name: "当前位置" }, city: "杭州", nearby: [{ id: "poi", name: "书店", lat: 30, lng: 120 }] });
  });
  it("coalesces simultaneous requests, reuses a recent fix, and requests nearby POIs in the same call", async () => {
    const [a, b] = await Promise.all([currentWeekendLocation(), currentWeekendLocation()]);
    expect(a).toEqual(b); expect(a.nearby).toHaveLength(1);
    expect(getCachedWeekendLocation()).toEqual(a);
    await currentWeekendLocation();
    expect(mocks.gps).toHaveBeenCalledTimes(1); expect(mocks.map).toHaveBeenCalledTimes(1);
    expect(mocks.map).toHaveBeenCalledWith(expect.objectContaining({ includeNearby: "true" }));
    await currentWeekendLocation(true);
    expect(mocks.gps).toHaveBeenCalledTimes(2);
  });
  it("rechecks permission before reusing cached location and rejects inaccurate GPS", async () => {
    await currentWeekendLocation();
    mocks.permission.mockResolvedValue({ granted: false });
    await expect(currentWeekendLocation()).rejects.toThrow("权限");
    expect(getCachedWeekendLocation()).toBeNull();
    expect(mocks.map).toHaveBeenCalledTimes(1);
    mocks.permission.mockResolvedValue({ granted: true });
    mocks.gps.mockResolvedValue({ coords: { latitude: 30, longitude: 120, accuracy: 1000 } });
    await expect(currentWeekendLocation()).rejects.toThrow("精度");
    expect(mocks.map).toHaveBeenCalledTimes(1);
  });
});
