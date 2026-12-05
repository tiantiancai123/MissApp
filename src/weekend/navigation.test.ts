import { beforeEach, describe, expect, it, vi } from "vitest";
const { openURL } = vi.hoisted(() => ({ openURL: vi.fn() }));
vi.mock("react-native", () => ({
  Linking: { openURL },
  Platform: { OS: "android" },
}));
import { mapUrls, openMap, navigationUrls, openNavigation } from "./navigation";
const place = {
  id: "cafe",
  name: "咖啡 & 面包",
  address: "",
  lat: 30.123,
  lng: 120.345,
};
describe("Amap route handoff", () => {
  beforeEach(() => openURL.mockReset());
  it('opens a marker without starting route navigation, or the main map when no origin exists', async () => {
    expect(mapUrls(place, 'android').native).toContain('androidamap://viewMap?');
    expect(mapUrls(place, 'ios').native).toContain('iosamap://viewMap?');
    expect(mapUrls(undefined, 'android').native).toContain('androidamap://rootmap?');
    expect(mapUrls(undefined, 'android').native).not.toContain('lat=');
    openURL.mockRejectedValueOnce(new Error('not installed')).mockResolvedValueOnce(undefined);
    await openMap(place);
    expect(openURL.mock.calls[1][0]).toContain('https://uri.amap.com/marker?');
    expect(openURL.mock.calls[1][0]).toContain('120.345,30.123');
  });
  it("passes Amap coordinates and each selected mode to the native and web routes", () => {
    for (const [mode, type, web] of [
      ["walk", 2, "walk"],
      ["bike", 3, "ride"],
      ["shared_bike", 3, "ride"],
      ["transit", 1, "bus"],
      ["drive", 0, "car"],
      ["taxi", 0, "car"],
    ] as const) {
      const links = navigationUrls(place, mode, "android");
      expect(links.native).toContain(`&dev=0&t=${type}`);
      expect(links.native).toContain("dlat=30.123&dlon=120.345");
      expect(links.native).toContain(encodeURIComponent(place.name));
      expect(links.web).toContain(`mode=${web}`);
    }
    expect(navigationUrls(place, "walk", "ios").native).toMatch(
      /^iosamap:\/\/path/,
    );
  });
  it("opens native directly, and falls back to Amap web only when native cannot open", async () => {
    openURL.mockResolvedValueOnce(undefined);
    await openNavigation(place, "transit");
    expect(openURL).toHaveBeenCalledTimes(1);
    openURL
      .mockReset()
      .mockRejectedValueOnce(new Error("not installed"))
      .mockResolvedValueOnce(undefined);
    await openNavigation(place, "bike");
    expect(openURL).toHaveBeenCalledTimes(2);
    expect(openURL.mock.calls[1][0]).toMatch(/^https:\/\/uri.amap.com/);
  });
});
