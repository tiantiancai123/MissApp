import type { Match } from "./matchApi";

/** Both discovery directions share one conversation list; request-only rows stay in contacts. */
export function weekendCompanions(matches: Match[]): Match[] {
  return matches
    .filter((match) => !match.is_friend && match.friend_status === null)
    .sort((a, b) => {
      const pinned = Number(!!b.user_settings?.pinned) - Number(!!a.user_settings?.pinned);
      return pinned || (b.last_message?.created_at || b.created_at).localeCompare(a.last_message?.created_at || a.created_at) || a.id.localeCompare(b.id);
    });
}
