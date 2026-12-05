import { weekendError } from "./errors";
import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "../components/Paper";
import { loadPlanById, type SavedPlan } from "../lib/plansApi";
import { supabase } from "../lib/supabase";
import { PlanDetailScreen } from "../screens/PlanDetailScreen";
import { WeekendDetail } from "./WeekendDetail";
import { Button, s } from "./ui";
import type { WeekendPlan } from "./api";
export function PlanRoute({
  id,
  userId,
  initial,
  onBack,
  onStart,
  onRecord,
}: {
  id: string;
  userId: string;
  initial?: SavedPlan | null;
  onBack: () => void;
  onStart: (p: SavedPlan) => void;
  onRecord?: (draft: string) => void;
}) {
  const [plan, setPlan] = useState<WeekendPlan | null>(
    initial?.id === id ? initial : null,
  );
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    loadPlanById(supabase, id).then((r) => {
      if (alive) {
        setPlan(r.plan);
        setError(r.error ? weekendError(r.error) : "");
      }
    });
    return () => {
      alive = false;
    };
  }, [id, retry]);
  if (!plan)
    return (
      <View style={s.page}>
        <Button title="‹ 返回" onPress={onBack} />
        <Text style={s.body}>{error || "正在读取行程…"}</Text>
        {!!error && (
          <Button title="重试" onPress={() => setRetry((x) => x + 1)} />
        )}
      </View>
    );
  if (plan.weekend)
    return (
      <WeekendDetail
        key={plan.id}
        plan={plan}
        userId={userId}
        onBack={onBack}
        onRecord={onRecord}
      />
    );
  return (
    <PlanDetailScreen
      planId={id}
      userId={userId}
      initialPlan={plan}
      onBack={onBack}
      onStartTracking={onStart}
    />
  );
}
