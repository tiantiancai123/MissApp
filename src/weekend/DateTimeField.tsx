import React, { useState } from "react";
import { Modal, Pressable, ScrollView, TextInput, View } from "react-native";
import { PaperSafeAreaView, Text } from "../components/Paper";
import { Button, Chips, s } from "./ui";
import { C } from "../lib/theme";
import { validDate } from "./model";
import { calendarDays } from "./calendar";
export function DateTimeField({
  label,
  value,
  onChange,
  kind,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  kind: "date" | "time";
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date());
  const [hour, setHour] = useState("13");
  const [minute, setMinute] = useState("00");
  const choose = () => {
    if (disabled) return;
    setMonth(validDate(value) ? new Date(`${value}T12:00:00`) : new Date());
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
    setHour(match?.[1] || "13");
    setMinute(match?.[2] || "00");
    setOpen(true);
  };
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>{label}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChange}
          editable={!disabled}
          placeholder={kind === "date" ? "YYYY-MM-DD" : "HH:mm"}
          style={[s.input, { flex: 1 }]}
        />
        <Button
          title={kind === "date" ? "选择日期 ▾" : "选择时间 ▾"}
          secondary
          disabled={disabled}
          onPress={choose}
        />
      </View>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(35,28,20,0.45)",
            justifyContent: "flex-end",
          }}
        >
          <View style={{ maxHeight: "85%", minHeight: 430 }}>
            <PaperSafeAreaView>
              <ScrollView
                contentContainerStyle={{ padding: 20, gap: 16 }}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={s.heading}>{label} · 也可直接输入</Text>
                {kind === "date" ? (
                  <>
                    <View style={s.row}>
                      <Button
                        title="‹ 上个月"
                        secondary
                        onPress={() =>
                          setMonth(
                            new Date(
                              month.getFullYear(),
                              month.getMonth() - 1,
                              1,
                            ),
                          )
                        }
                      />
                      <Text style={s.label}>
                        {month.getFullYear()}年{month.getMonth() + 1}月
                      </Text>
                      <Button
                        title="下个月 ›"
                        secondary
                        onPress={() =>
                          setMonth(
                            new Date(
                              month.getFullYear(),
                              month.getMonth() + 1,
                              1,
                            ),
                          )
                        }
                      />
                    </View>
                    <View style={{ flexDirection: "row" }}>
                      {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
                        <Text
                          key={d}
                          style={{ width: "14.2857%", textAlign: "center" }}
                        >
                          {d}
                        </Text>
                      ))}
                    </View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                      {calendarDays(month.getFullYear(), month.getMonth()).map(
                        (day, i) => {
                          const date = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                          return (
                            <Pressable
                              key={i}
                              disabled={!day}
                              accessibilityRole="button"
                              accessibilityLabel={day ? date : undefined}
                              onPress={() => {
                                onChange(date);
                                setOpen(false);
                              }}
                              style={{
                                width: "14.2857%",
                                minHeight: 44,
                                alignItems: "center",
                                justifyContent: "center",
                                backgroundColor:
                                  date === value
                                    ? C.primaryLight
                                    : "transparent",
                              }}
                            >
                              <Text>{day || ""}</Text>
                            </Pressable>
                          );
                        },
                      )}
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={s.label}>小时</Text>
                    <Chips
                      values={Array.from({ length: 24 }, (_, i) =>
                        String(i).padStart(2, "0"),
                      )}
                      selected={hour}
                      onSelect={setHour}
                    />
                    <Text style={s.label}>分钟</Text>
                    <Chips
                      values={Array.from({ length: 12 }, (_, i) =>
                        String(i * 5).padStart(2, "0"),
                      )}
                      selected={minute}
                      onSelect={setMinute}
                    />
                    <TextInput
                      accessibilityLabel="手动输入分钟"
                      keyboardType="number-pad"
                      value={minute}
                      maxLength={2}
                      onChangeText={setMinute}
                      style={s.input}
                    />
                    <Button
                      title={`确定 ${hour}:${minute.padStart(2, "0")}`}
                      disabled={
                        !/^\d{1,2}$/.test(minute) || Number(minute) > 59
                      }
                      onPress={() => {
                        onChange(`${hour}:${minute.padStart(2, "0")}`);
                        setOpen(false);
                      }}
                    />
                  </>
                )}
                <Button title="取消" secondary onPress={() => setOpen(false)} />
              </ScrollView>
            </PaperSafeAreaView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
