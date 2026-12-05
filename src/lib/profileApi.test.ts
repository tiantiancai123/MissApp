vi.mock("./uploadImagePair", () => ({ uploadImagePair: vi.fn() }));
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
vi.mock("expo-file-system", () => ({}));
vi.mock("./imageCompress", () => ({ compressImageForUpload: vi.fn() }));
import {
  loadProfile,
  loadProfiles,
  updateProfile,
  getCachedProfile,
  clearProfileCache,
} from "./profileApi";
describe("profile reuse", () => {
  it("deduplicates concurrent loads, reuses a recent snapshot and updates the avatar immediately", async () => {
    const single = vi.fn(async () => ({
      data: { id: "u", user_name: "用户", avatar_url: null },
      error: null,
    }));
    const upsert = vi.fn(async () => ({ error: null }));
    const client = {
      from: vi.fn(() => ({
        select: () => ({ eq: () => ({ maybeSingle: single }) }),
        upsert,
      })),
    } as unknown as SupabaseClient;
    await Promise.all([loadProfile(client, "u"), loadProfile(client, "u")]);
    await loadProfile(client, "u");
    expect(single).toHaveBeenCalledTimes(1);
    expect((await loadProfiles(client, ["u", "u"])).u.user_name).toBe("用户");
    expect(single).toHaveBeenCalledTimes(1);
    await updateProfile(client, "u", {
      avatar_url: "https://example.test/new.jpg",
    });
    expect(getCachedProfile(client, "u")?.avatar_url).toContain("new.jpg");
    clearProfileCache(client);
    expect(getCachedProfile(client, "u")).toBeNull();
    await loadProfile(client, "u");
    expect(single).toHaveBeenCalledTimes(2);
  });
});
