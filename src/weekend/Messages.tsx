import { useChatFeed } from "../lib/useChatFeed";
import { C } from "../lib/theme";
import { useForegroundRefresh } from "../lib/useForegroundRefresh";
import { weekendError } from "./errors";
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import { prewarmMatches } from "../lib/matchesCache";
import { warmRecentChats } from "../lib/warmChatPage";
import { getWeekendRequests, setWeekendRequests, warmWeekendRequests, weekendRequestsGeneration, type WeekendRequest as Request } from "../lib/weekendRequestsCache";
import {
  Alert,
  InteractionManager,
  Modal,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  TextInput,
  ActivityIndicator,
  View,
} from "react-native";
import { PaperSafeAreaView as SafeAreaView } from "../components/Paper";
import { Text } from "../components/Paper";
import { supabase } from "../lib/supabase";
import { loadProfiles, type Profile } from "../lib/profileApi";
import { blockUser, submitReport } from "../lib/moderationApi";
import { MatchesScreen } from "../screens/MatchesScreen";
import { Button, Card, Chips, Field, Hero, s } from "./ui";
type Message = {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
};
const labels: Record<string, string> = {
  pending: "等待确认",
  accepted: "已约好同行",
  declined: "已婉拒",
  withdrawn: "已撤回",
};
export function Messages({
  userId,
  onBack,
  onUnreadChange,
}: {
  userId: string;
  onBack: () => void;
  onUnreadChange: (n: number) => void;
}) {
  const generation = weekendRequestsGeneration();
  const cached = getWeekendRequests(userId);
  const [tab, setTab] = useState("聊天");
  const [requests, setRequests] = useState<Request[]>(
    () => cached?.rows || [],
  );
  const [profiles, setProfiles] = useState<Record<string, Profile>>(() => cached?.profiles || {});
  const [error, setError] = useState("");
  const [legacy, setLegacy] = useState(false);
  const [chat, setChat] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const [initialLoading, setInitialLoading] = useState(
    !cached,
  );
  const [moreLoading, setMoreLoading] = useState(false);
  const [hasMore, setHasMore] = useState(cached?.hasMore ?? true);
  const firstFetch = useRef(true);
  const moreLock = useRef(false);
  const requestRef = useRef(requests);
  requestRef.current = requests;
  useEffect(() => {
    let alive = true;
    const task = InteractionManager.runAfterInteractions(() => {
      void prewarmMatches(userId).then((data) => {
        if (alive && data) return warmRecentChats(supabase, userId, data.matches);
      }).catch(() => {});
    });
    return () => { alive = false; task.cancel(); };
  }, [userId]);
  const fetchRequests = useCallback(async () => {
    const force = !firstFetch.current;
    firstFetch.current = false;
    try {
      const entry = await warmWeekendRequests(supabase, userId, force);
      if (generation !== weekendRequestsGeneration()) return;
      const { rows, profiles: names } = entry;
      setError("");
      setRequests((previous) => {
        const known = new Set(rows.map((r) => r.id));
        return [...rows, ...previous.filter((r) => !known.has(r.id))];
      });
      if (!requestRef.current.length) setHasMore(entry.hasMore);
      setInitialLoading(false);
      setProfiles((previous) => ({ ...previous, ...names }));
      onUnreadChange(rows.filter((r) => r.status === "pending" && r.invite.owner_id === userId).length);
    } catch (e) {
      setError(weekendError(e));
      setInitialLoading(false);
    }
  }, [userId, onUnreadChange]);
  const refresh = useForegroundRefresh(fetchRequests, 30000, !legacy && !chat);
  async function loadMore() {
    const last = requests[requests.length - 1];
    if (!last || moreLock.current || !hasMore) return;
    moreLock.current = true;
    setMoreLoading(true);
    try {
      const result = await supabase
        .from("weekend_requests")
        .select("*,invite:weekend_invites(*)")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .or(
          `created_at.lt.${last.created_at},and(created_at.eq.${last.created_at},id.lt.${last.id})`,
        )
        .limit(40);
      if (result.error) throw result.error;
      const nextRows = (result.data || []).filter((x) => x.invite) as Request[];
      setHasMore((result.data || []).length === 40);
      setRequests((previous) => {
        const next = [
          ...previous,
          ...nextRows.filter((r) => !previous.some((p) => p.id === r.id)),
        ];
        const entry = getWeekendRequests(userId);
        if (generation === weekendRequestsGeneration() && entry) setWeekendRequests(userId, { ...entry, rows: next, hasMore: (result.data || []).length === 40 });
        return next;
      });
      const names = await loadProfiles(supabase, [
        ...new Set(
          nextRows.flatMap((r) => [r.requester_id, r.invite.owner_id]),
        ),
      ]);
      setProfiles((previous) => ({ ...previous, ...names }));
      setError("");
    } catch (e) {
      setError(weekendError(e));
    } finally {
      moreLock.current = false;
      setMoreLoading(false);
    }
  }
  async function respond(r: Request, status: string) {
    setBusy(true);
    try {
      const { error: e } = await supabase.rpc("respond_weekend_request", {
        p_id: r.id,
        p_status: status,
      });
      if (e) throw e;
      await refresh();
    } catch (e) {
      setError(weekendError(e));
    } finally {
      setBusy(false);
    }
  }
  if (legacy)
    return (
      <MatchesScreen
        userId={userId}
        onBack={() => setLegacy(false)}
        onUnreadChange={onUnreadChange}
      />
    );
  const rows = requests.filter((r) =>
    tab === "聊天"
      ? r.status === "accepted"
      : tab === "同行邀请"
        ? r.status === "pending"
        : r.status !== "pending",
  );
  return (
    <>
    <FlatList
      style={s.root}
      contentContainerStyle={s.page}
      data={rows}
      keyExtractor={(r) => r.id}
      initialNumToRender={8}
      windowSize={5}
      ListHeaderComponent={
        <View style={{ gap: 16 }}>
          <Hero title="消息" subtitle="和同路的人，把周末慢慢聊好。" />
          <Button title="周末同伴与好友 ›" secondary onPress={() => setLegacy(true)} />
          <Chips
            values={["聊天", "同行邀请", "通知"]}
            selected={tab}
            onSelect={setTab}
          />
          <Text style={s.small}>
            仅在应用内刷新消息；双方确认同行后开放聊天。
          </Text>
          {!!error && (
            <Card>
              <Text style={s.error}>{error}</Text>
              <Button
                title="重新加载"
                onPress={() => {
                  void refresh();
                }}
              />
            </Card>
          )}
          {initialLoading && <ActivityIndicator color={C.primary} />}
          {!initialLoading && !rows.length && !error && (
            <Card>
              <Text style={s.body}>
                {tab === "聊天"
                  ? "这里还没有消息。先按自己的节奏过个周末吧。"
                  : tab === "同行邀请"
                    ? "暂时没有待处理邀请。"
                    : "暂无活动状态通知。"}
              </Text>
            </Card>
          )}
        </View>
      }
      renderItem={({ item: r }) => {
        const incoming = r.invite.owner_id === userId;
        const other = incoming ? r.requester_id : r.invite.owner_id;
        return (
          <Card key={r.id}>
            <Text style={s.heading}>
              {profiles[other]?.user_name || "同行用户"}
            </Text>
            <Text style={s.label}>
              {r.invite.title} · {labels[r.status]}
            </Text>
            <Text style={s.body}>
              {r.invite.activity_date} {r.invite.activity_time}
            </Text>
            <Text style={s.body}>{r.invite.meeting}</Text>
            <Text style={s.body}>{r.message}</Text>
            {r.status === "accepted" ? (
              <>
                <Button title="进入聊天 →" onPress={() => setChat(r)} />
                <Button
                  title="取消同行"
                  secondary
                  disabled={busy}
                  onPress={() =>
                    Alert.alert(
                      "取消同行？",
                      "对方会在状态通知中看到取消结果。",
                      [
                        { text: "保留", style: "cancel" },
                        {
                          text: "取消同行",
                          onPress: () => {
                            void respond(r, "withdrawn");
                          },
                        },
                      ],
                    )
                  }
                />
              </>
            ) : (
              r.status === "pending" && (
                <View style={s.wrap}>
                  {incoming ? (
                    <>
                      <Button
                        title="接受邀请"
                        disabled={busy}
                        onPress={() => {
                          void respond(r, "accepted");
                        }}
                      />
                      <Button
                        title="婉拒"
                        secondary
                        disabled={busy}
                        onPress={() => {
                          void respond(r, "declined");
                        }}
                      />
                    </>
                  ) : (
                    <Button
                      title="撤回申请"
                      secondary
                      disabled={busy}
                      onPress={() => {
                        void respond(r, "withdrawn");
                      }}
                    />
                  )}
                </View>
              )
            )}
          </Card>
        );
      }}
      ListFooterComponent={
        <View style={{ gap: 16 }}>
          {hasMore && requests.length > 0 && (
            <Button
              title={moreLoading ? "正在加载…" : "查看更多会话与邀请"}
              secondary
              disabled={moreLoading}
              onPress={() => {
                void loadMore();
              }}
            />
          )}

        </View>
      }
    />
          {chat && (
            <CompanionChat
              request={chat}
              userId={userId}
              name={
                profiles[
                  chat.invite.owner_id === userId
                    ? chat.requester_id
                    : chat.invite.owner_id
                ]?.user_name || "同行用户"
              }
              onClose={() => {
                setChat(null);
                void refresh();
              }}
            />
          )}
    </>
  );
}
function CompanionChat({
  request: r,
  userId,
  name,
  onClose,
}: {
  request: Request;
  userId: string;
  name: string;
  onClose: () => void;
}) {
  const feed = useChatFeed("weekend", r.id, userId);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [report, setReport] = useState(false);
  const [reason, setReason] = useState("");
  const other =
    r.invite.owner_id === userId ? r.requester_id : r.invite.owner_id;
  const list = useRef<FlatList>(null);
  const follow = useRef(true);
  function send() {
    if (!body.trim()) return;
    if (body.trim().length > 2000) {
      setError("消息最多2000字");
      return;
    }
    const value = body.trim();
    setBody("");
    setError("");
    follow.current = true;
    void feed.send(value);
  }
  async function block() {
    const { error: e } = await blockUser(supabase, userId, other);
    if (e) setError(weekendError(e));
    else onClose();
  }
  async function reportUser() {
    const { error: e } = await submitReport(
      supabase,
      userId,
      "user",
      other,
      `同行请求 ${r.id}：${reason}`,
    );
    if (e) setError(weekendError(e));
    else {
      setReport(false);
      Alert.alert("已提交", "举报已发送给运营方处理。");
    }
  }
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.root}>
        <KeyboardAvoidingView
          style={{ flex: 1, minHeight: 0 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View
            style={{
              padding: 16,
              gap: 8,
              borderBottomWidth: 1,
              borderColor: C.border,
            }}
          >
            <Button title={`‹ ${name}`} secondary onPress={onClose} />
            <Text style={s.label}>{r.invite.title}</Text>
            <Text style={s.small}>
              {r.invite.activity_date} {r.invite.activity_time} ·{" "}
              {r.invite.meeting}
            </Text>
            <View style={s.wrap}>
              <Pressable onPress={() => setReport(!report)}>
                <Text style={s.small}>举报</Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  Alert.alert("屏蔽此人？", "屏蔽后无法继续发送同行消息。", [
                    { text: "取消", style: "cancel" },
                    {
                      text: "屏蔽",
                      style: "destructive",
                      onPress: () => {
                        void block();
                      },
                    },
                  ])
                }
              >
                <Text style={s.small}>屏蔽此人</Text>
              </Pressable>
            </View>
            {report && (
              <>
                <Field label="举报原因" value={reason} onChange={setReason} />
                <Button
                  title="提交举报"
                  disabled={!reason.trim()}
                  onPress={() => {
                    void reportUser();
                  }}
                />
              </>
            )}
          </View>
          {!!(error || feed.error) && (
            <Pressable
              onPress={() => {
                void feed.refresh();
              }}
            >
              <Text style={[s.error, { padding: 12 }]}>
                {error || feed.error} · 点击重试
              </Text>
            </Pressable>
          )}
          <FlatList
            style={{ flex: 1, minHeight: 0 }}
            ref={list}
            data={feed.messages}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: 16, gap: 10 }}
            initialNumToRender={16}
            maxToRenderPerBatch={12}
            windowSize={7}
            keyboardShouldPersistTaps="handled"
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            onScroll={({ nativeEvent: e }) => {
              follow.current =
                e.contentSize.height -
                  e.layoutMeasurement.height -
                  e.contentOffset.y <
                80;
            }}
            scrollEventThrottle={100}
            onContentSizeChange={() => {
              if (follow.current)
                list.current?.scrollToEnd({ animated: false });
            }}
            ListHeaderComponent={
              feed.hasOlder && feed.messages.length ? (
                <Button
                  title={feed.olderLoading ? "正在加载…" : "查看更早消息"}
                  secondary
                  disabled={feed.olderLoading}
                  onPress={() => {
                    follow.current = false;
                    void feed.loadOlder();
                  }}
                />
              ) : null
            }
            ListEmptyComponent={
              feed.loading ? (
                <ActivityIndicator color={C.primary} />
              ) : (
                <Text style={s.body}>打个招呼，把见面的细节聊好。</Text>
              )
            }
            renderItem={({ item: m }) => (
              <View>
                <MessageBubble
                  own={m.sender_id === userId}
                  body={m.body}
                  createdAt={m.created_at}
                />
                {m.localStatus === "sending" && (
                  <Text style={[s.small, { textAlign: "right" }]}>发送中…</Text>
                )}
                {m.localStatus === "failed" && (
                  <Pressable
                    accessibilityLabel="重试发送"
                    onPress={() => {
                      void feed.send(m.body, m.id);
                    }}
                  >
                    <Text style={[s.error, { textAlign: "right" }]}>
                      发送失败，点击重试
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          />
          <View
            style={{
              flexDirection: "row",
              gap: 10,
              padding: 12,
              borderTopWidth: 1,
              borderColor: C.border,
            }}
          >
            <TextInput
              accessibilityLabel="发送消息"
              placeholder="说点什么…"
              placeholderTextColor={C.muted}
              value={body}
              onChangeText={setBody}
              maxLength={2000}
              onSubmitEditing={send}
              style={{
                flex: 1,
                padding: 12,
                backgroundColor: C.inputBg,
                color: C.text,
                borderWidth: 1,
                borderColor: C.border,
              }}
            />
            <Button title="发送" disabled={!body.trim()} onPress={send} />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const MessageBubble = memo(function MessageBubble({
  own,
  body,
  createdAt,
}: {
  own: boolean;
  body: string;
  createdAt: string;
}) {
  return (
    <View
      style={{ alignSelf: own ? "flex-end" : "flex-start", maxWidth: "90%" }}
    >
      <Card>
        <Text style={s.body}>{body}</Text>
        <Text style={s.small}>{new Date(createdAt).toLocaleString()}</Text>
      </Card>
    </View>
  );
});
