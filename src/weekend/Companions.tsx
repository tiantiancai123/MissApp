import { DateTimeField } from "./DateTimeField";
import { weekendError } from "./errors";
import React, { useEffect, useState } from "react";
import {
  Alert,
  Modal,
  ScrollView,
  View,
} from "react-native";
import { PaperSafeAreaView as SafeAreaView } from "../components/Paper";
import { Text } from "../components/Paper";
import { supabase } from "../lib/supabase";
import { loadProfiles, type Profile } from "../lib/profileApi";
import { Hero, Card, Button, Field, s } from "./ui";
import type { WeekendPlan } from "./api";
export type Invite = {
  id: string;
  owner_id: string;
  plan_id: string;
  title: string;
  activity_date: string;
  activity_time: string;
  meeting: string;
  preference: string;
  status: string;
};
export function Companions({
  plan,
  userId,
  onClose,
}: {
  plan: WeekendPlan;
  userId: string;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(plan.title);
  const [time, setTime] = useState("");
  const [meeting, setMeeting] = useState("");
  const [preference, setPreference] = useState("");
  const [adult, setAdult] = useState(false);
  const [publishConsent, setPublishConsent] = useState(false);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  async function refresh() {
    setError("");
    const { data, error: e } = await supabase
      .from("weekend_invites")
      .select("*")
      .eq("activity_date", plan.plan_date)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(30);
    if (e) {
      setError(weekendError(e));
      return;
    }
    setInvites(data || []);
    setProfiles(
      await loadProfiles(
        supabase,
        (data || []).map((x) => x.owner_id),
      ),
    );
    const requests = await supabase
      .from("weekend_requests")
      .select("invite_id")
      .eq("requester_id", userId);
    setSent((requests.data || []).map((x) => x.invite_id));
  }
  useEffect(() => {
    void refresh();
  }, [plan.id]);
  async function publish() {
    if (!adult || !publishConsent) {
      setError("请确认已满18周岁，并确认公开下列活动信息");
      return;
    }
    if (!title.trim() || !time.trim() || !meeting.trim()) {
      setError("请填写活动、时段和公共集合点");
      return;
    }
    setBusy(true);
    const { error: e } = await supabase.from("weekend_invites").insert({
      owner_id: userId,
      plan_id: plan.id,
      title: title.trim(),
      activity_date: plan.plan_date,
      activity_time: time.trim(),
      meeting: meeting.trim(),
      preference,
    });
    setBusy(false);
    if (e) setError(weekendError(e));
    else {
      Alert.alert("已发布", "仅公开本页确认的活动信息，不公开你的私人起点。");
      await refresh();
    }
  }
  async function request(invite: Invite) {
    if (!adult) {
      setError("同行仅面向成年人，请先确认年龄");
      return;
    }
    setBusy(true);
    const { error: e } = await supabase.from("weekend_requests").insert({
      invite_id: invite.id,
      requester_id: userId,
      message: preference || "想一起参加这次活动",
    });
    setBusy(false);
    if (e) setError(weekendError(e));
    else {
      setSent([...sent, invite.id]);
      Alert.alert("邀请已发送", "对方接受后可在消息中聊天。");
    }
  }
  async function closeInvite(id: string) {
    const { error: e } = await supabase
      .from("weekend_invites")
      .update({ status: "closed" })
      .eq("id", id);
    if (e) setError(weekendError(e));
    else void refresh();
  }
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.root}>
        <ScrollView
          contentContainerStyle={s.page}
          keyboardShouldPersistTaps="handled"
        >
          <Button title="‹ 返回行程" secondary onPress={onClose} />
          <Hero title="找个同伴一起走" subtitle="同一段时光，遇见同路的人。" />
          <Card>
            <Text style={s.heading}>你想怎样同行？</Text>
            <Text style={s.body}>
              {plan.plan_date} · 可约全程，也可以只约一站
            </Text>
            <Field label="公开活动名称" value={title} onChange={setTitle} />
            <DateTimeField kind="time"
              label="集合时间（也可手动填写时段）"
              value={time}
              onChange={setTime}
            />
            <Field
              label="公共集合点"
              value={meeting}
              onChange={setMeeting}
              placeholder="请填写公共场所，不填写住址"
            />
            <Field
              label="相处偏好或邀请说明"
              value={preference}
              onChange={setPreference}
              placeholder="安静同行、互相拍照、各自消费……"
            />
            <Button
              title={`${adult ? "✓" : "○"} 我已满18周岁`}
              secondary
              onPress={() => setAdult(!adult)}
            />
            <Button
              title={`${publishConsent ? "✓" : "○"} 同意向登录用户公开以上活动信息`}
              secondary
              onPress={() => setPublishConsent(!publishConsent)}
            />
            <Text style={s.small}>
              不发布私人起点和实时位置。发布后可随时关闭邀请；与陌生人同行请在公共场所集合。
            </Text>
            <Button
              title="发布同行邀请"
              onPress={() => {
                void publish();
              }}
              busy={busy}
            />
          </Card>
          <Text style={s.heading}>同一天的同行活动</Text>
          <Text style={s.small}>
            请自行确认区域、时间与相处偏好，不代表系统核验身份或保证匹配。
          </Text>
          {invites.length === 0 && !error && (
            <Card>
              <Text style={s.body}>
                暂时没有活动。你可以先发布邀请，也可以按自己的计划出发。
              </Text>
            </Card>
          )}
          {invites.map((i) => (
            <Card key={i.id}>
              <Text style={s.heading}>
                {profiles[i.owner_id]?.user_name || "同行用户"}
              </Text>
              <Text style={s.label}>{i.title}</Text>
              <Text style={s.body}>
                {i.activity_time} · {i.meeting}
              </Text>
              <Text style={s.body}>{i.preference}</Text>
              {i.owner_id === userId ? (
                <Button
                  title="关闭我的邀请"
                  secondary
                  onPress={() => {
                    void closeInvite(i.id);
                  }}
                />
              ) : (
                <Button
                  title={
                    sent.includes(i.id)
                      ? "已发送，可在消息中查看"
                      : "申请一起去"
                  }
                  disabled={busy || sent.includes(i.id)}
                  onPress={() => {
                    void request(i);
                  }}
                />
              )}
            </Card>
          ))}
          {!!error && <Text style={s.error}>{error}</Text>}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
