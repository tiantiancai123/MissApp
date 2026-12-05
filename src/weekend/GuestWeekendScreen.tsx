import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Masthead, Text } from '../components/Paper';
import { OilCarousel } from './OilCarousel';
import { Button, Card, s } from './ui';
import { C } from '../lib/theme';

const BEIJING_REFERENCES = [
  { title: '地坛周边，给自己一段散步', stops: '地坛周边慢走 → 找个地方坐坐', time: '约 1–2 小时', detail: '先在周边走一走。想进公园时，再确认开放、门票与预约；咖啡和餐饮由你到附近后选择，不预设具体商家。' },
  { title: '景山附近，看城里的慢时光', stops: '景山附近 → 胡同街巷', time: '约 2–3 小时', detail: '挑一段自己愿意走的街巷。登高和进入景区均由你决定，需提前确认门票、预约和开放情况，累了随时停下。' },
  { title: '亮马河畔，慢慢放空', stops: '河畔散步 → 找个公共休息点', time: '约 1–2 小时', detail: '沿开放的公共步道走一段，按天气和现场条件决定方向。注意临水安全，不把未知施工、封闭路段当成可通行路线。' },
];
export function GuestWeekendScreen({ onLogin }: { onLogin: () => void }) {
  const [expanded, setExpanded] = useState<number | null>(null);
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
    <Masthead compact />
    <OilCarousel />
    <Text style={s.heading}>一个人，慢慢过周末。</Text>
    <Text style={s.body}>不想做攻略的时候，先看看附近半天可以怎样过。</Text>
    <View style={s.row}><Text style={[s.label, { color: C.primary }]}>北京 · 首发试点</Text><Text style={s.small}>参考场景</Text></View>
    <Text style={s.small}>以下是区域灵感，尚未实地核验，不是基于你当前位置生成的实时路线。营业、预约和实际道路需自行确认。</Text>
    {BEIJING_REFERENCES.map((route, i) => <Card key={route.title}>
      <Pressable accessibilityRole="button" accessibilityLabel={`查看${route.title}`} accessibilityState={{ expanded: expanded === i }} onPress={() => setExpanded(expanded === i ? null : i)}><Text style={s.heading}>{route.title}</Text><Text style={s.body}>{route.stops}</Text><Text style={s.small}>{route.time} · 随时可以停下来</Text></Pressable>
      {expanded === i && <Text style={s.body}>{route.detail}</Text>}
    </Card>)}
    <Button title="开始安排我的周末 →" onPress={onLogin} />
    <Text style={s.small}>登录后按你的真实起点、时间和预算生成并保存安排。地图图标、单人规划和私人记录都可以独自使用。</Text>
  </ScrollView>;
}
