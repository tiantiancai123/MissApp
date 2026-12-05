import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("./matchApi", () => ({ loadMyMatches: mocks.load, loadMessages: vi.fn() }));
import { clearMatchesCache, getMatchesCache, prewarmMatches } from "./matchesCache";

describe("conversation list warm-up", () => {
  beforeEach(() => { clearMatchesCache(); vi.clearAllMocks(); });
  it("reuses the login request when a screen refreshes during startup", async () => {
    let finish!: (value: unknown) => void;
    mocks.load.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const first = prewarmMatches("alice");
    const entry = prewarmMatches("alice", { force: true });
    expect(mocks.load).toHaveBeenCalledOnce();
    finish({ matches: [], error: null }); await Promise.all([first, entry]);
    await prewarmMatches("alice"); expect(mocks.load).toHaveBeenCalledOnce();
  });
  it("ignores an old startup request after logout", async () => {
    let finish!: (value: unknown) => void;
    mocks.load.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const work = prewarmMatches("alice"); clearMatchesCache();
    finish({ matches: [], error: null }); await work;
    expect(getMatchesCache("alice")).toBeNull(); expect(getMatchesCache("bob")).toBeNull();
  });
});
