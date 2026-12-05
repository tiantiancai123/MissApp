import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Modal, Platform, Pressable, ScrollView, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { PaperSheet, Text } from "../components/Paper";
import { C } from "../lib/theme";
import { Button, s } from "./ui";

const ROW_HEIGHT = 44;
const WHEEL_HEIGHT = ROW_HEIGHT * 5;
const pad = (value: number) => String(value).padStart(2, "0");

function ClockWheel({
  count, initial, unit, onChange,
}: {
  count: number; initial: number; unit: string; onChange: (value: number) => void;
}) {
  const scroll = useRef<ScrollView>(null);
  const initialized = useRef(false);
  const [selected, setSelected] = useState(initial);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (settle.current) clearTimeout(settle.current); }, []);
  const choose = (index: number) => {
    setSelected(index);
    onChange(index);
  };
  return (
    <View style={{ flex: 1, height: WHEEL_HEIGHT, overflow: "hidden" }}>
      <ScrollView
        ref={scroll}
        testID={`clock-wheel-${unit}`}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW_HEIGHT}
        decelerationRate="fast"
        onContentSizeChange={() => {
          if (initialized.current) return;
          initialized.current = true;
          scroll.current?.scrollTo({ y: initial * ROW_HEIGHT, animated: false });
        }}
        contentContainerStyle={{ paddingVertical: ROW_HEIGHT * 2 }}
        scrollEventThrottle={16}
        onScroll={(event) => {
          const index = Math.max(0, Math.min(count - 1, Math.round(event.nativeEvent.contentOffset.y / ROW_HEIGHT)));
          choose(index);
          // Also settle mouse-wheel scrolling on web, where native snap is absent.
          if (Platform.OS === "web") {
            if (settle.current) clearTimeout(settle.current);
            settle.current = setTimeout(() => {
              scroll.current?.scrollTo({ y: index * ROW_HEIGHT, animated: false });
            }, 160);
          }
        }}
      >
        {Array.from({ length: count }, (_, index) => (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={`${pad(index)}${unit}`}
            accessibilityState={{ selected: selected === index }}
            onPress={() => {
              choose(index);
              scroll.current?.scrollTo({ y: index * ROW_HEIGHT, animated: false });
            }}
            style={{ height: ROW_HEIGHT, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: selected === index ? 32 : 24, color: selected === index ? C.primary : C.muted, opacity: Math.max(0.25, 1 - Math.abs(selected - index) * 0.3), fontVariant: ["tabular-nums"], fontWeight: selected === index ? "700" : "400" }}>{pad(index)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function TimeWheelField({ value, onChange, disabled = false }: {
  value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState({ hour: 13, minute: 0 });
  const [hour, setHour] = useState(13);
  const [minute, setMinute] = useState(0);
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>出发时间</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`出发时间 ${value}，选择时间`}
        disabled={disabled}
        style={[s.input, s.row, { minHeight: 52 }]}
        onPress={() => {
          Keyboard.dismiss();
          const [h, m] = value.split(":").map(Number);
          setInitial({ hour: h, minute: m });
          setHour(h); setMinute(m); setOpen(true);
        }}
      >
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Feather name="clock" size={18} color={C.muted} />
          <Text style={{ fontSize: 23, fontVariant: ["tabular-nums"] }}>{value}</Text>
        </View>
        <Feather name="chevron-down" size={19} color={C.muted} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(35,28,20,0.4)" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭时间选择" style={{ flex: 1 }} onPress={() => setOpen(false)} />
          <PaperSheet style={{ flexGrow: 0, padding: 24, paddingBottom: 34, gap: 16 }}>
            <View style={s.row}>
              <Text style={s.heading}>几点出发</Text>
              <Text style={s.small}>24 小时制</Text>
            </View>
            <View style={{ flexDirection: "row" }}>
              <Text style={{ flex: 1, textAlign: "center", color: C.muted }}>时</Text>
              <Text style={{ flex: 1, textAlign: "center", color: C.muted }}>分</Text>
            </View>
            {open && <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View pointerEvents="none" style={{ position: "absolute", top: ROW_HEIGHT * 2, height: ROW_HEIGHT, left: 0, right: 0, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border, backgroundColor: C.inputBg }} />
              <ClockWheel count={24} initial={initial.hour} unit="时" onChange={setHour} />
              <Text style={{ fontSize: 28, color: C.primary }}>:</Text>
              <ClockWheel count={60} initial={initial.minute} unit="分" onChange={setMinute} />
            </View>}
            <Button title={`确定 ${pad(hour)}:${pad(minute)}`} onPress={() => {
              onChange(`${pad(hour)}:${pad(minute)}`); setOpen(false);
            }} />
            <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ alignItems: "center", padding: 10 }}><Text style={s.body}>取消</Text></Pressable>
          </PaperSheet>
        </View>
      </Modal>
    </View>
  );
}
