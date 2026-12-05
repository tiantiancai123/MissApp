import { describe, expect, it } from "vitest";
import { weekendError } from "./errors";

describe("weekend service errors", () => {
  it("explains missing migrations without exposing database internals", () => {
    const message = weekendError({
      code: "PGRST205",
      message:
        "Could not find the table 'public.weekend_requests' in the schema cache",
    });
    expect(message).toContain("尚未完成更新");
    expect(message).not.toContain("public.weekend_requests");
  });
  it("distinguishes old map deployment from timeout and network failures", () => {
    expect(weekendError("未知 action: weekend-search")).toContain("路线服务");
    expect(weekendError(new Error("AbortError"))).toContain("查询超时");
    expect(
      weekendError(new Error("Failed to send a request to the Edge Function")),
    ).toContain("检查网络");
  });
  it("preserves actionable validation and provider messages", () => {
    expect(weekendError(new Error("请搜索并选择出发地点"))).toBe(
      "请搜索并选择出发地点",
    );
    expect(weekendError({ message: "今日地图查询额度已用完" })).toBe(
      "今日地图查询额度已用完",
    );
  });
});
