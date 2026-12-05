import { beforeEach, describe, expect, it, vi } from "vitest";
const { load } = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./footprintsApi", () => ({ loadEnrichedPosts: load }));
import { warmFootprints } from "./warmFootprints";
import { clearFootprintsCache, getFootprintsCache } from "./footprintsCache";
const client = {} as never;
describe("first footprint page warm-up", () => {
  beforeEach(() => { clearFootprintsCache(); load.mockReset(); });
  it("shares one request between warm-up and opening, and keeps mine and other accounts separate", async () => {
    let finish!: (v: unknown) => void;
    load.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const a = warmFootprints(client, "alice", "feed");
    const b = warmFootprints(client, "alice", "feed", true);
    expect(load).toHaveBeenCalledTimes(1);
    finish({ posts: [{ id: "public" }], error: null });
    await Promise.all([a, b]);
    await warmFootprints(client, "alice", "feed");
    expect(load).toHaveBeenCalledTimes(1);
    expect(getFootprintsCache("alice", "mine")).toBeNull();
    expect(getFootprintsCache("bob", "feed")).toBeNull();
  });
  it("does not repopulate cleared caches with late responses or cache network errors", async () => {
    let finish!: (v: unknown) => void;
    load.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = warmFootprints(client, "alice", "mine");
    clearFootprintsCache();
    finish({ posts: [{ id: "private" }], error: null });
    await pending;
    expect(getFootprintsCache("alice", "mine")).toBeNull();
    load.mockResolvedValue({ posts: [], error: new Error("offline") });
    await expect(warmFootprints(client, "alice", "feed")).rejects.toThrow("offline");
    expect(getFootprintsCache("alice", "feed")).toBeNull();
  });
});
