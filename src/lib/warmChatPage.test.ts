import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadInitialChatPage, warmRecentChats } from "./warmChatPage";
import { clearChatPageCache, getChatPageCache } from "./chatPageCache";
import type { Match } from "./matchApi";
const rpc = vi.fn();
const client = { rpc } as never;
describe("first chat page warm-up", () => {
  beforeEach(() => { clearChatPageCache(); rpc.mockReset(); });
  it("shares an in-flight page and stores it in the live chat cache, isolated by account", async () => {
    let finish!: (v: unknown) => void;
    rpc.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const a = loadInitialChatPage(client, "friend", "thread", "alice");
    const b = loadInitialChatPage(client, "friend", "thread", "alice");
    expect(rpc).toHaveBeenCalledTimes(1);
    finish({ data: [{ id: "message", body: "hello", created_at: "2026-10-21T10:00:00Z" }], error: null });
    await Promise.all([a, b]);
    expect(getChatPageCache("alice:friend:thread")?.[0].body).toBe("hello");
    expect(getChatPageCache("bob:friend:thread")).toBeUndefined();
  });
  it("does not restore a private conversation after logout", async () => {
    let finish!: (v: unknown) => void;
    rpc.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const request = loadInitialChatPage(client, "friend", "thread", "alice");
    clearChatPageCache();
    finish({ data: [{ id: "old", body: "private" }], error: null });
    await request;
    expect(getChatPageCache("alice:friend:thread")).toBeUndefined();
  });
  it("preloads only two recent established conversations and skips pending or blocked users", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const matches = Array.from({ length: 5 }, (_, i) => ({ id: String(i), friend_status: i === 4 ? "pending" : null, is_blocked_by_me: i === 3, last_message: { created_at: `2026-10-21T0${i}:00:00Z` } })) as Match[];
    await warmRecentChats(client, "alice", matches);
    expect(rpc.mock.calls.map((call) => call[1].p_thread)).toEqual(["2", "1"]);
    await warmRecentChats(client, "alice", matches);
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
