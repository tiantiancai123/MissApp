import { describe, expect, it } from "vitest";
import { weekendCompanions } from "./weekendCompanions";
import type { Match } from "./matchApi";

function match(id: string, direction: Match["direction"], overrides: Partial<Match> = {}): Match {
  return {
    id, direction, kind: direction, user_a: "me", user_b: id,
    initiated_by: direction === "initiated" ? "me" : id,
    is_friend: false, friend_status: null, match_date: "2026-10-21",
    created_at: "2026-10-21T01:00:00Z", other_user_id: id, other_profile: null, unread: 2,
    ...overrides,
  };
}
describe("weekend companion conversations", () => {
  it("combines both directions, preserves unread counts, excludes request-only and friend rows and sorts by latest conversation", () => {
    const received = match("received", "received");
    const initiated = match("initiated", "initiated", { last_message: { body: "周末见", sender_id: "me", created_at: "2026-10-21T03:00:00Z" }, unread: 3 });
    const source = [received, match("pending", "received", { friend_status: "pending" }), match("declined", "initiated", { friend_status: "declined" }), initiated, match("friend", "received", { is_friend: true, kind: "friend" })];
    const result = weekendCompanions(source);
    expect(result.map((m) => m.id)).toEqual(["initiated", "received"]);
    expect(result.reduce((sum, m) => sum + m.unread, 0)).toBe(5);
    expect(source[0]).toBe(received);
  });
});
