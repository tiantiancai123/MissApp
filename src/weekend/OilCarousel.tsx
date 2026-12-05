/* eslint-disable @typescript-eslint/no-require-imports -- 本地油画离线打包，避免首页依赖图片网络。 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Image, Pressable, ScrollView, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { Text } from '../components/Paper';
import { C } from '../lib/theme';
import { CAROUSEL_CONFIG } from './plannerPreferences';

const SCENES = [
  { image: require('../../assets/oil-scenes/newton.jpg'), title: '牛顿沉思', caption: '一颗苹果，一段沉思。' },
  { image: require('../../assets/oil-scenes/butterfly.jpg'), title: '庄周梦蝶', caption: '梦里有蝶，心里有风。' },
  { image: require('../../assets/oil-scenes/chrysanthemums.jpg'), title: '东篱采菊', caption: '采菊东篱，慢看南山。' },
  { image: require('../../assets/oil-scenes/waterlilies.jpg'), title: '睡莲花园', caption: '看水面，把时间放慢。' },
  { image: require('../../assets/oil-scenes/picnic.jpg'), title: '河畔野餐', caption: '把午后留给阳光和朋友。' },
  { image: require('../../assets/oil-scenes/reading.jpg'), title: '窗边读书', caption: '翻几页书，听一会儿风。' },
];
export function OilCarousel({ paused = false }: { paused?: boolean }) {
  const scroll = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [manualPause, setManualPause] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [reducedMotion, setReducedMotion] = useState(true);
  const resumeAt = useRef(0);
  const dragging = useRef(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(v => { if (alive) setReducedMotion(v); });
    const reduce = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    const app = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => { alive = false; reduce.remove(); app.remove(); };
  }, []);
  useEffect(() => {
    if (!width || paused || manualPause || !foreground || reducedMotion) return;
    const timer = setInterval(() => {
      if (dragging.current || Date.now() < resumeAt.current) return;
      const next = (index + 1) % SCENES.length;
      scroll.current?.scrollTo({ x: next * width, animated: next !== 0 });
      setIndex(next);
    }, CAROUSEL_CONFIG.intervalMs);
    return () => clearInterval(timer);
  }, [width, index, paused, foreground, manualPause, reducedMotion]);
  useEffect(() => { if (width) scroll.current?.scrollTo({ x: index * width, animated: false }); }, [width]);
  const select = useCallback((i: number) => {
    resumeAt.current = Date.now() + CAROUSEL_CONFIG.resumeDelayMs;
    setIndex(i); scroll.current?.scrollTo({ x: i * width, animated: !reducedMotion });
  }, [width, reducedMotion]);
  return <View testID="oil-carousel" style={{ gap: 4 }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <ScrollView ref={scroll} horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ height: width / CAROUSEL_CONFIG.aspectRatio, backgroundColor: C.inputBg }}
      onScrollBeginDrag={() => { dragging.current = true; resumeAt.current = Date.now() + CAROUSEL_CONFIG.resumeDelayMs; }}
      onScrollEndDrag={() => { dragging.current = false; resumeAt.current = Date.now() + CAROUSEL_CONFIG.resumeDelayMs; }}
      onMomentumScrollEnd={event => { if (width) setIndex(Math.max(0, Math.min(SCENES.length - 1, Math.round(event.nativeEvent.contentOffset.x / width)))); }}>
      {SCENES.map(scene => <Image key={scene.title} source={scene.image} accessibilityLabel={`${scene.title}油画`} style={{ width, height: width / CAROUSEL_CONFIG.aspectRatio }} resizeMode="cover" />)}
    </ScrollView>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
      <Text style={{ flex: 1, fontSize: 11, color: C.text }}>{SCENES[index].caption}</Text>
      <View style={{ flexDirection: 'row' }}>{SCENES.map((scene, i) => <Pressable key={scene.title} accessibilityRole="button" accessibilityLabel={`查看${scene.title}油画`} accessibilityState={{ selected: i === index }} onPress={() => select(i)} style={{ paddingHorizontal: 5, paddingVertical: 10 }}><View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: i === index ? C.primary : C.border }} /></Pressable>)}</View>
      <Pressable accessibilityRole="button" accessibilityLabel={manualPause ? '播放油画轮播' : '暂停油画轮播'} onPress={() => setManualPause(v => !v)} style={{ padding: 6 }}><Feather name={manualPause ? 'play' : 'pause'} size={12} color={C.muted} /></Pressable>
    </View>
  </View>;
}
