import React, { useEffect } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { PanGestureHandler } from 'react-native-gesture-handler';
import { BACK_GESTURE, shouldCompleteBackGesture } from '../navigation/backGesture';

type Props = {
  children: React.ReactNode;
  onBack: () => void;
  enabled?: boolean;
};

export function GestureBackView({ children, onBack, enabled = true }: Props) {
  useEffect(() => {
    if (!enabled) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [enabled, onBack]);

  const onGestureEvent = (event: { nativeEvent: Record<string, unknown> }) => {
    const { x, translationX, translationY, velocityX } = event.nativeEvent;
    if (enabled && shouldCompleteBackGesture({
      x: Number(x),
      translationX: Number(translationX),
      translationY: Number(translationY),
      velocityX: Number(velocityX),
    })) onBack();
  };

  return (
    <PanGestureHandler
      enabled={enabled}
      hitSlop={{ left: 0, width: BACK_GESTURE.edgeWidth }}
      activeOffsetX={BACK_GESTURE.activationDistance}
      failOffsetY={[-BACK_GESTURE.verticalTolerance, BACK_GESTURE.verticalTolerance]}
      maxPointers={1}
      onEnded={onGestureEvent}
    >
      <View collapsable={false} style={styles.root}>{children}</View>
    </PanGestureHandler>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
