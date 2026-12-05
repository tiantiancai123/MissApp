vi.mock("./uploadImagePair", () => ({uploadImagePair:vi.fn()}));
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", () => ({}));
vi.mock("./imageCompress", () => ({}));
import { loadEnrichedPosts } from "./footprintsApi";
describe("feed pagination", () => {
  it("gets card data in one request and forwards both cursor fields", async () => {
    const rpc = vi.fn(async () => ({
      data: [
        { id: "post", image_paths: ["u/a.jpg"], comments: [], likeCount: 3 },
      ],
      error: null,
    }));
    const client = {
      rpc,
      storage: {
        from: () => ({
          getPublicUrl: (path: string) => ({
            data: { publicUrl: "https://example.test/" + path },
          }),
        }),
      },
    } as unknown as SupabaseClient;
    const { posts } = await loadEnrichedPosts(client, "u", "feed", undefined, {
      id: "before",
      created_at: "2026-10-20T10:00:00Z",
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(
      "rpc_footprints_page",
      expect.objectContaining({
        p_limit: 20,
        p_before_id: "before",
        p_before: "2026-10-20T10:00:00Z",
      }),
    );
    expect(posts[0].imageUrls).toEqual(["protected-post://u%2Fa.jpg"]);
    expect(posts[0].likeCount).toBe(3);
  });
  it("does not hide a backend failure as an empty feed", async () => {
    const error = new Error("offline");
    const client = {
      rpc: vi.fn(async () => ({ data: null, error })),
    } as unknown as SupabaseClient;
    expect((await loadEnrichedPosts(client, "u", "feed")).error).toBe(error);
  });
});
