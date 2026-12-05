import React from 'react';
import { StyleSheet, View } from 'react-native';
import { C } from '../lib/theme';

/** 纯原生花朵装饰，不参与触控或辅助阅读。 */
export function BloomArt({ small = false }: { small?: boolean }) {
  return (
    <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.canvas, small && styles.small]}>
      <View style={styles.arch} />
      <View style={styles.sun} />
      <View style={styles.stem} />
      <View style={[styles.leaf, styles.leftLeaf]} />
      <View style={[styles.leaf, styles.rightLeaf]} />
      {[0, 60, 120, 180, 240, 300].map(angle => (
        <View key={angle} style={[styles.petalOrbit, { transform: [{ rotate: `${angle}deg` }] }]}>
          <View style={styles.petal} />
        </View>
      ))}
      <View style={styles.center} />
      <View style={styles.ground} />
    </View>
  );
}
const styles = StyleSheet.create({
  canvas: { width: 134, height: 154 },
  small: { transform: [{ scale: 0.8 }], margin: -12 },
  arch: { position: 'absolute', left: 12, top: 10, width: 112, height: 140, borderTopLeftRadius: 60, borderTopRightRadius: 60, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: C.peach },
  sun: { position: 'absolute', width: 24, height: 24, borderRadius: 12, top: 24, right: 19, backgroundColor: C.card },
  stem: { position: 'absolute', width: 3, height: 68, left: 66, top: 71, backgroundColor: C.success, transform: [{ rotate: '-8deg' }] },
  leaf: { position: 'absolute', width: 30, height: 15, borderTopLeftRadius: 24, borderBottomRightRadius: 24, backgroundColor: C.successBorder },
  leftLeaf: { left: 38, top: 104, transform: [{ rotate: '25deg' }] },
  rightLeaf: { left: 65, top: 116, transform: [{ rotate: '-40deg' }] },
  petalOrbit: { position: 'absolute', left: 31, top: 30, width: 70, height: 70, alignItems: 'center' },
  petal: { width: 27, height: 39, borderRadius: 3, backgroundColor: C.primaryLight },
  center: { position: 'absolute', width: 23, height: 23, borderRadius: 12, left: 55, top: 54, backgroundColor: C.primary },
  ground: { position: 'absolute', width: 64, height: 3, borderRadius: 2, bottom: 13, left: 35, backgroundColor: C.successBorder },
});
