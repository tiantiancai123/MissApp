import type { SupabaseClient } from "@supabase/supabase-js";
import type { Message } from "./matchApi";
export type ChatKind = "friend" | "weekend";
export type ChatCursor = Pick<Message, "created_at" | "id">;
export const CHAT_PAGE_SIZE = 40;
export async function loadChatPage(
  client: SupabaseClient,
  kind: ChatKind,
  thread: string,
  direction?: "before" | "after",
  cursor?: ChatCursor,
): Promise<Message[]> {
  const { data, error } = await client.rpc("rpc_chat_page", {
    p_kind: kind,
    p_thread: thread,
    p_before: direction === "before" ? cursor?.created_at : null,
    p_before_id: direction === "before" ? cursor?.id : null,
    p_after: direction === "after" ? cursor?.created_at : null,
    p_after_id: direction === "after" ? cursor?.id : null,
    p_limit: CHAT_PAGE_SIZE,
  });
  if (error) throw error;
  return (data || []).map((row: Message) => ({
    ...row,
    localStatus: "sent" as const,
  }));
}
export function mergeChatMessages(
  previous: Message[],
  incoming: Message[],
): Message[] {
  if (!incoming.length) return previous;
  const map = new Map(previous.map((m) => [m.id, m]));
  for (const message of incoming) {
    const old = map.get(message.id);
    map.set(message.id, {
      ...old,
      ...message,
      sender_name: message.sender_name || old?.sender_name || null,
      sender_avatar: message.sender_avatar || old?.sender_avatar || null,
    });
  }
  return [...map.values()].sort(
    (a, b) =>
      Date.parse(a.created_at) - Date.parse(b.created_at) ||
      (a.created_at.match(/\.(\d+)/)?.[1] || "")
        .padEnd(6, "0")
        .localeCompare(
          (b.created_at.match(/\.(\d+)/)?.[1] || "").padEnd(6, "0"),
        ) ||
      a.id.localeCompare(b.id),
  );
}
export function messageId(): string {
  // UUID for idempotent message retries; never used as a credential or authorization token.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}
