import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ names: vi.fn() }));
vi.mock("./profileApi", () => ({ loadProfiles: mocks.names }));
import { clearWeekendMessagesCache, getWeekendRequests, warmWeekendRequests } from "./weekendRequestsCache";

describe("startup/message page shared cache", () => {
  const limit = vi.fn();
  const query = { select: () => query, order: () => query, limit };
  const from = vi.fn(() => query);
  const client = { from } as never;
  const row = { id: "request", requester_id: "alice", invite: { owner_id: "bob" } };
  beforeEach(() => {
    clearWeekendMessagesCache(); vi.clearAllMocks();
    limit.mockResolvedValue({ data: [row], error: null });
    mocks.names.mockResolvedValue({ bob: { id: "bob", user_name: "小林" } });
  });
  it("coalesces startup and entry even during force refresh, reusing participant names", async () => {
    const [a, b] = await Promise.all([warmWeekendRequests(client, "alice"), warmWeekendRequests(client, "alice", true)]);
    expect(a).toEqual(b); expect(limit).toHaveBeenCalledTimes(1); expect(limit).toHaveBeenCalledWith(40);
    expect(getWeekendRequests("alice")?.profiles.bob.user_name).toBe("小林");
    await warmWeekendRequests(client, "alice"); expect(limit).toHaveBeenCalledTimes(1);
    await warmWeekendRequests(client, "bob"); expect(limit).toHaveBeenCalledTimes(2);
  });
  it("does not restore old private data when startup finishes after cache clearing", async () => {
    let finish!: (value: unknown) => void;
    limit.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const request = warmWeekendRequests(client, "alice");
    clearWeekendMessagesCache(); finish({ data: [row], error: null }); await request;
    expect(getWeekendRequests("alice")).toBeUndefined();
  });
  it("does not cache failures and allows a later retry", async () => {
    limit.mockResolvedValueOnce({ data: null, error: Error("offline") });
    await expect(warmWeekendRequests(client, "alice")).rejects.toThrow("offline");
    expect(getWeekendRequests("alice")).toBeUndefined();
    await warmWeekendRequests(client, "alice"); expect(getWeekendRequests("alice")?.rows).toHaveLength(1);
  });
});
