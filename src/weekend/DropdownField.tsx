import React, { useRef, useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { Text } from '../components/Paper';
import { C } from '../lib/theme';
import { s } from './ui';

/** 使用原生 Modal 承载锚定菜单，避免被首页滚动容器裁切，也支持系统返回关闭。 */
export function DropdownField({ label, value, disabled, children, onOpenChange }: {
  label: string; value: string; disabled?: boolean;
  children: (close: () => void) => React.ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  const anchor = useRef<View>(null);
  const [box, setBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const screen = useWindowDimensions();
  const close = () => { setBox(null); onOpenChange?.(false); };
  const open = () => {
    Keyboard.dismiss();
    anchor.current?.measureInWindow((x, y, width, height) => {
      setBox({ x, y, width, height }); onOpenChange?.(true);
    });
  };
  const below = box ? screen.height - box.y - box.height - 24 : 0;
  const opensBelow = below >= 180;
  const maxHeight = Math.min(360, Math.max(120, opensBelow ? below : (box?.y || 0) - 24));
  return <View style={{ gap: 6 }}>
    <Text style={s.label}>{label}</Text>
    <View ref={anchor} collapsable={false}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: !!box, disabled }} disabled={disabled} onPress={open} style={[s.input, s.row, { minHeight: 44, paddingVertical: 10 }]}>
        <Text style={{ flex: 1, fontSize: 14 }} numberOfLines={1}>{value}</Text>
        <Feather name={box ? 'chevron-up' : 'chevron-down'} size={18} color={C.text} />
      </Pressable>
    </View>
    <Modal transparent visible={!!box} animationType="none" onRequestClose={close}>
      <Pressable accessibilityRole="button" accessibilityLabel="关闭下拉选择" onPress={close} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} />
      {box && <View accessibilityViewIsModal style={{ position: 'absolute', top: opensBelow ? box.y + box.height + 3 : Math.max(24, box.y - maxHeight - 3), left: Math.max(12, Math.min(box.x, screen.width - box.width - 12)), width: Math.min(box.width, screen.width - 24), maxHeight, backgroundColor: C.modal, borderWidth: 1, borderColor: C.border, borderRadius: 4, elevation: 8, shadowColor: '#30291F', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }}>
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 12, gap: 4 }}>{children(close)}</ScrollView>
      </View>}
    </Modal>
  </View>;
}
