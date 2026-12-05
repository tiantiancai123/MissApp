import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
const source = ts.transpileModule(readFileSync("supabase/functions/amap-proxy/index.ts", "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
describe("Amap origin reverse geocode", () => {
  it("gets the address and nearby POIs together after GPS conversion, without another nearby request", async () => {
    let handler!: (r: Request) => Promise<Response>;
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("/auth/v1/user")) return Response.json({ id: "user" });
      if (url.includes("/coordinate/convert")) return Response.json({ status: "1", locations: "120.1,30.1" });
      if (url.includes("/geocode/regeo")) return Response.json({ status: "1", regeocode: { formatted_address: "测试街道", addressComponent: { city: "杭州" }, pois: [{ id: "poi", name: "咖啡馆", address: "测试路", location: "120.1001,30.1" }, { id: "bad", location: "NaN,NaN" }] } });
      throw new Error("unexpected request");
    });
    new Function("Deno", "fetch", source)({ env: { get: (key: string) => key === "SUPABASE_URL" ? "https://example.test" : "test-key" }, serve: (f: typeof handler) => { handler = f; } }, fetcher);
    const response = await handler(new Request("https://example.test/amap-proxy", { method: "POST", headers: { authorization: "Bearer test", "content-type": "application/json" }, body: JSON.stringify({ action: "weekend-origin", lat: 30, lng: 120, includeNearby: "true" }) }));
    const result = await response.json();
    expect(result.origin).toMatchObject({ lat: 30.1, lng: 120.1, address: "测试街道" });
    expect(result.nearby).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(3); // Session check, coordinate conversion, one reverse geocode.
    expect(fetcher.mock.calls[2][0]).toContain("extensions=all");
    expect(fetcher.mock.calls[2][0]).toContain("radius=1000");
  });
});
