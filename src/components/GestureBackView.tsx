import React from 'react';
import { StyleSheet, View } from 'react-native';
import { PanGestureHandler } from 'react-native-gesture-handler';

type Props = {
  children: React.ReactNode;
  onBack: () => void;
  enabled?: boolean;
};

export function GestureBackView({ children, onBack, enabled = true }: Props) {
  const onGestureEvent = (event: { nativeEvent: Record<string, unknown> }) => {
    const x = Number(event.nativeEvent.x) || 0;
    const translationX = Number(event.nativeEvent.translationX) || 0;
    const translationY = Number(event.nativeEvent.translationY) || 0;
    const velocityX = Number(event.nativeEvent.velocityX) || 0;
    if (!enabled) return;
    if (x > 36) return;
    if (Math.abs(translationY) > 45) return;
    if (translationX > 95 || (translationX > 55 && velocityX > 700)) {
      onBack();
    }
  };

  return (
    <PanGestureHandler enabled={enabled} activeOffsetX={[20, 9999]} failOffsetY={[-30, 30]} onEnded={onGestureEvent}>
      <View style={styles.root}>{children}</View>
    </PanGestureHandler>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
