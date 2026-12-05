import type { SupabaseClient } from "@supabase/supabase-js";
import { loadProfiles, type Profile } from "./profileApi";
import type { Invite } from "../weekend/Companions";

export type WeekendRequest = {
  id: string; created_at: string; invite_id: string; requester_id: string;
  message: string; status: string; invite: Invite;
};
type Entry = { rows: WeekendRequest[]; profiles: Record<string, Profile>; hasMore: boolean; loadedAt: number };
const entries = new Map<string, Entry>();
const pending = new WeakMap<SupabaseClient, Map<string, Promise<Entry>>>();
let generation = 0;
export function weekendRequestsGeneration() { return generation; }
export function clearWeekendMessagesCache() { generation++; entries.clear(); }
export function getWeekendRequests(userId: string) { return entries.get(userId); }
export function setWeekendRequests(userId: string, entry: Entry) { entries.set(userId, entry); }

/** Startup and the message screen share a bounded page, including participant names. */
export function warmWeekendRequests(client: SupabaseClient, userId: string, force = false): Promise<Entry> {
  const cached = entries.get(userId);
  if (!force && cached && Date.now() - cached.loadedAt < 30000) return Promise.resolve(cached);
  const started = generation;
  const key = `${started}:${userId}`;
  let requests = pending.get(client);
  if (!requests) { requests = new Map(); pending.set(client, requests); }
  const running = requests.get(key);
  if (running) return running;
  const work = (async () => {
    const { data, error } = await client.from("weekend_requests")
      .select("*,invite:weekend_invites(*)")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(40);
    if (error) throw error;
    const rows = (data || []).filter((r) => r.invite) as WeekendRequest[];
    const profiles = await loadProfiles(client, [...new Set(rows.flatMap((r) => [r.requester_id, r.invite.owner_id]))]);
    const entry: Entry = { rows, profiles, hasMore: (data || []).length === 40, loadedAt: Date.now() };
    if (started === generation) entries.set(userId, entry);
    return entry;
  })().finally(() => { if (requests!.get(key) === work) requests!.delete(key); });
  requests.set(key, work);
  return work;
}
