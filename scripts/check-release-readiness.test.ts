import { describe, it, expect } from "vitest";
import { releaseGaps } from "./check-release-readiness.mjs";
describe("release privacy gate", () => {
  it("blocks missing identity, URLs and unaudited deployments", () => {
    expect(releaseGaps({})).toHaveLength(11);
  });
  it("rejects placeholder identity and insecure URLs", () => {
    expect(
      releaseGaps({
        EXPO_PUBLIC_LEGAL_OPERATOR: "【待填写】",
        EXPO_PUBLIC_PRIVACY_POLICY_URL: "http://example.test",
      }).join(" "),
    ).toContain("HTTPS");
  });
});
