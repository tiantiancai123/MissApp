import React, { useState } from "react";
import { Keyboard, Pressable, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { Text } from "../components/Paper";
import { C } from "../lib/theme";
import { TRANSPORT_HINTS, TRANSPORT_LABELS, type Transport } from "./model";
import { s } from "./ui";

export function TransportField({ value, onChange, disabled = false }: {
  value: Transport;
  onChange: (value: Transport) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>出行方式</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`出行方式：${TRANSPORT_LABELS[value]}`}
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={() => { Keyboard.dismiss(); setOpen(!open); }}
        style={[s.input, s.row, { minHeight: 52, opacity: disabled ? 0.5 : 1 }]}
      >
        <Text style={{ fontSize: 16 }}>{TRANSPORT_LABELS[value]}</Text>
        <Feather name={open ? "chevron-up" : "chevron-down"} size={19} color={C.muted} />
      </Pressable>
      {open && (
        <View accessibilityRole="radiogroup" accessibilityLabel="选择出行方式" style={{ borderWidth: 1, borderColor: C.border, backgroundColor: C.bg, borderRadius: 3 }}>
          {(Object.keys(TRANSPORT_LABELS) as Transport[]).map((mode, index) => (
            <Pressable
              key={mode}
              accessibilityRole="radio"
              accessibilityLabel={TRANSPORT_LABELS[mode]}
              accessibilityState={{ checked: value === mode, disabled }}
              disabled={disabled}
              onPress={() => { setOpen(false); onChange(mode); }}
              style={[s.row, { paddingHorizontal: 14, paddingVertical: 12, minHeight: 60, borderTopWidth: index ? 1 : 0, borderColor: C.border, backgroundColor: value === mode ? C.primaryBg : "transparent" }]}
            >
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[s.label, value === mode && { color: C.primary }]}>{TRANSPORT_LABELS[mode]}</Text>
                <Text style={s.small}>{TRANSPORT_HINTS[mode]}</Text>
              </View>
              {value === mode && <Feather name="check" size={18} color={C.primary} />}
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
