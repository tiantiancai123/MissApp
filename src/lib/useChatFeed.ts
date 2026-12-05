import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { supabase } from "./supabase";
import {
  CHAT_PAGE_SIZE,
  loadChatPage,
  mergeChatMessages,
  messageId,
  type ChatCursor,
  type ChatKind,
} from "./chatPages";
import {
  getChatPageCache,
  setChatPageCache,
  chatCacheGeneration,
} from "./chatPageCache";
import { createPollingTask } from "./polling";
import type { Message } from "./matchApi";
import { loadInitialChatPage } from "./warmChatPage";
import { weekendError } from "../weekend/errors";

export function useChatFeed(
  kind: ChatKind,
  thread: string | null,
  userId: string,
) {
  const key = `${userId}:${kind}:${thread}`;
  const displayedKey = useRef(key);
  const [messages, setMessages] = useState<Message[]>(
    () => getChatPageCache(key) || [],
  );
  const [loading, setLoading] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasOlder, setHasOlder] = useState(true);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const generation = chatCacheGeneration();
  const liveKey = useRef(key);
  liveKey.current = key;
  const listRef = useRef(messages);
  listRef.current = messages;
  const refreshRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const olderLock = useRef(false);
  const sendLocks = useRef(new Set<string>());
  const commit = useCallback(
    (incoming: Message[]) => {
      if (generation !== chatCacheGeneration()) return;
      setChatPageCache(
        key,
        mergeChatMessages(getChatPageCache(key) || [], incoming),
      );
      if (!mounted.current || liveKey.current !== key) return;
      setMessages((previous) => {
        const next = mergeChatMessages(previous, incoming);
        listRef.current = next;
        setChatPageCache(key, next);
        return next;
      });
    },
    [key, generation],
  );
  useEffect(() => {
    let alive = true;
    const cached = getChatPageCache(key) || [];
    displayedKey.current = key;
    listRef.current = cached;
    setMessages(cached);
    setLoading(!!thread && !cached.length);
    setError("");
    setHasOlder(true);
    setConnected(false);
    setOlderLoading(false);
    olderLock.current = false;
    if (!thread) return;
    // Watermark only advances after a successful catch-up page, never from a realtime event.
    // This avoids skipping messages when a live event races the reconnect fetch.
    let watermark: ChatCursor | undefined = [...cached]
      .reverse()
      .find((m) => !m.localStatus || m.localStatus === "sent");
    let realtimeReady = false;
    const worker = createPollingTask(async () => {
      try {
        let count = 0;
        do {
          const initialPage = !watermark;
          const rows = initialPage ? await loadInitialChatPage(supabase, kind, thread, userId) : await loadChatPage(
            supabase,
            kind,
            thread,
            watermark ? "after" : undefined,
            watermark,
          );
          if (!alive) return;
          if (!watermark) setHasOlder(rows.length === CHAT_PAGE_SIZE);
          commit(rows);
          setLoading(false);
          if (rows.length) watermark = rows[rows.length - 1];
          // The initial page already contains the latest messages; no redundant catch-up roundtrip.
          if (initialPage) break;
          if (rows.length < CHAT_PAGE_SIZE) break;
          count++;
        } while (count < 5 && alive && AppState.currentState === "active");
        setError("");
      } catch (e) {
        if (alive) setError(weekendError(e));
      } finally {
        if (alive) setLoading(false);
      }
    }, () => realtimeReady ? 30000 : 5000);
    refreshRef.current = worker.refresh;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const stopChannel = () => {
      if (channel) {
        void supabase.removeChannel(channel);
        channel = null;
      }
      realtimeReady = false;
      if (alive) setConnected(false);
    };
    const startChannel = () => {
      if (channel || !alive) return;
      channel = supabase
        .channel(`chat-v2:${kind}:${thread}:${Date.now()}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: kind === "weekend" ? "weekend_messages" : "messages",
            filter: `${kind === "weekend" ? "request_id" : "match_id"}=eq.${thread}`,
          },
          (payload) => {
            if (!alive) return;
            const row = payload.new as Message;
            if (row.id && row.sender_id && typeof row.body === "string")
              commit([
                {
                  ...row,
                  match_id: thread,
                  sender_name: null,
                  sender_avatar: null,
                  localStatus: "sent",
                },
              ]);
          },
        )
        .on("system", {}, (event: { status?: string; extension?: string }) => {
          if (!alive || event.extension !== "postgres_changes") return;
          realtimeReady = event.status === "ok"; setConnected(realtimeReady);
          if (realtimeReady) void worker.refresh();
        })
        .subscribe((status) => {
          if (!alive) return;
          if (status !== "SUBSCRIBED") { realtimeReady = false; setConnected(false); }
          if (status === "SUBSCRIBED") void worker.refresh();
        });
    };
    const activate = (active: boolean) => {
      worker.setActive(active);
      if (active) startChannel();
      else stopChannel();
    };
    activate(AppState.currentState === "active");
    const subscription = AppState.addEventListener("change", (state) =>
      activate(state === "active"),
    );
    return () => {
      alive = false;
      subscription.remove();
      worker.dispose();
      stopChannel();
      refreshRef.current = () => Promise.resolve();
    };
  }, [kind, thread, key, commit]);
  const loadOlder = async () => {
    if (!thread || olderLock.current || !hasOlder) return;
    const cursor = listRef.current.find(
      (m) => !m.localStatus || m.localStatus === "sent",
    );
    if (!cursor) return;
    olderLock.current = true;
    setOlderLoading(true);
    try {
      const rows = await loadChatPage(supabase, kind, thread, "before", cursor);
      if (!mounted.current || liveKey.current !== key) return;
      commit(rows);
      setHasOlder(rows.length === CHAT_PAGE_SIZE);
      setError("");
    } catch (e) {
      if (mounted.current && liveKey.current === key) setError(weekendError(e));
    } finally {
      if (mounted.current && liveKey.current === key) {
        olderLock.current = false;
        setOlderLoading(false);
      }
    }
  };
  const send = async (body: string, retryId?: string) => {
    if (!thread || !body.trim()) return;
    if (body.trim().length > 2000) {
      setError("消息最多2000字");
      return;
    }
    const id = retryId || messageId();
    if (sendLocks.current.has(id)) return;
    sendLocks.current.add(id);
    const old = listRef.current.find((m) => m.id === id);
    const draft: Message = {
      id,
      match_id: thread,
      sender_id: userId,
      sender_name: "我",
      sender_avatar: null,
      body: body.trim(),
      created_at: old?.created_at || new Date().toISOString(),
      localStatus: "sending",
    };
    commit([draft]);
    try {
      const table = kind === "weekend" ? "weekend_messages" : "messages";
      const { data, error: e } = await supabase
        .from(table)
        .upsert(
          {
            id,
            [kind === "weekend" ? "request_id" : "match_id"]: thread,
            sender_id: userId,
            body: draft.body,
          },
          { onConflict: "id", ignoreDuplicates: true },
        )
        .select("id,sender_id,body,created_at");
      if (e) throw e;
      // An uncertain previous attempt may already exist; retrieve its authoritative timestamp.
      let row = data?.[0];
      if (!row) {
        const result = await supabase
          .from(table)
          .select("id,sender_id,body,created_at")
          .eq("id", id)
          .single();
        if (result.error) throw result.error;
        row = result.data;
      }
      commit([
        { ...draft, ...row, localStatus: "sent", localError: undefined },
      ]);
      if (mounted.current && liveKey.current === key) setError("");
    } catch (e) {
      // A realtime acknowledgement wins over a late HTTP timeout.
      if (
        getChatPageCache(key)?.find((m) => m.id === id)?.localStatus !== "sent"
      )
        commit([
          { ...draft, localStatus: "failed", localError: weekendError(e) },
        ]);
    } finally {
      sendLocks.current.delete(id);
    }
  };
  return {
    messages: displayedKey.current === key ? messages : getChatPageCache(key) || [],
    loading,
    olderLoading,
    hasOlder,
    error,
    connected,
    loadOlder,
    send,
    refresh: () => refreshRef.current(),
  };
}
