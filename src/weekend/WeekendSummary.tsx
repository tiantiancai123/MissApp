import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { Text } from '../components/Paper';
import { C } from '../lib/theme';
import { Button, Card, s } from './ui';
import { clockAfter, TRANSPORT_LABELS, type Weekend, type Place } from './model';
import { openNavigation } from './navigation';
import { routeTitle } from './preferredPlanner';
import { preferenceReason } from './plannerPreferences';
import { soloHint } from './soloRules';
export { openNavigation } from './navigation';
export function WeekendSummary({ value, hideDate = false, onReplace, onRemove, onOnly, disabled = false }: { value: Weekend; hideDate?: boolean; onReplace?: (index: number) => void; onRemove?: (index: number) => void; onOnly?: (index: number) => void; disabled?: boolean }) {
  const [error, setError] = useState('');
  const [details, setDetails] = useState(false);
  const { preferences: p, places, legs, stayMinutes } = value;
  const travel = legs.reduce((n, l) => n + l.minutes, 0);
  const elapsed = travel + stayMinutes.reduce((n, m) => n + m, 0);
  const total = value.activities?.reduce((n, a) => n + a.budget, value.transportBudget || 0);
  const navigate = (place: Place) => { setError(''); void openNavigation(place, p.transport).catch(() => setError('暂时无法打开高德，请稍后重试。')); };
  return <>
    <View style={{ gap: 10 }}>
      <Text style={s.heading}>{value.version === 2 ? routeTitle(value) : '收藏的周末路线'}</Text>
      <Text style={[s.label, { lineHeight: 24 }]}>{places.map(place => place.name).join(' → ')}</Text>
      <Text style={s.label}>约 {Math.round(elapsed / 6) / 10} 小时 · {total == null ? `预算上限 ¥${p.budget}` : `建议预留 ¥${total}`}／人</Text>
      <Text style={s.small}>{TRANSPORT_LABELS[p.transport]}交通预留约 {travel} 分钟 · {p.radiusKm ? `${p.radiusKm}公里内` : `${places.length}个地点`}</Text>
      <Text style={s.small}>{hideDate ? '' : `${p.date} · `}{p.start} 出发 · 已为返程和休息留出时间</Text>
    </View>
    <Card>
      {places.map((place, i) => {
        const minutes = legs.slice(0, i + 1).reduce((n, l) => n + l.minutes, 0) + stayMinutes.slice(0, i).reduce((n, m) => n + m, 0);
        const activity = value.activities?.[i];
        return <View key={place.id} style={{ gap: 7, paddingBottom: i === places.length - 1 ? 0 : 14, borderBottomWidth: i === places.length - 1 ? 0 : 1, borderBottomColor: C.border }}>
          <View style={s.row}>
            <Text style={[s.heading, { flex: 1, fontSize: 19 }]}>{i + 1}. {place.name}</Text>
            {onReplace && <Pressable accessibilityRole="button" accessibilityLabel={`更换第${i + 1}站`} disabled={disabled} onPress={() => onReplace(i)} style={{ paddingVertical: 8 }}><Text style={s.link}>换一个 ›</Text></Pressable>}
          </View>
          <Text style={s.small}>{value.completedPlaceIds?.includes(place.id) ? '走过这里 · ' : value.skippedPlaceIds?.includes(place.id) ? '已跳过 · ' : ''}建议停留约 {stayMinutes[i]} 分钟{details ? ` · 参考时间 ${clockAfter(p.start, minutes)}—${clockAfter(p.start, minutes + stayMinutes[i])}` : ''}</Text>
          <Text style={s.body}>{value.version === 2 ? preferenceReason(place, p.interests) : activity?.title || '此前保存的地点，可以继续导航。'}</Text>
          {!!place.address && <Text style={s.small}>{place.address}</Text>}
          {activity && <Text style={s.small}>{activity.priceSource === 'reference' ? '消费参考' : '建议预留'} ¥{activity.budget}／人 · 营业及预约需确认</Text>}
          <Text style={s.small}>{soloHint(place)}</Text>
          {(onRemove || onOnly) && <View style={s.row}>{onRemove && <Pressable accessibilityRole="button" accessibilityLabel={`不去第${i + 1}站`} disabled={disabled || places.length < 2} onPress={() => onRemove(i)}><Text style={s.link}>不去这里</Text></Pressable>}{onOnly && <Pressable accessibilityRole="button" accessibilityLabel={`只去第${i + 1}站`} disabled={disabled} onPress={() => onOnly(i)}><Text style={s.link}>只去这一站</Text></Pressable>}</View>}
          <Pressable accessibilityRole="button" accessibilityLabel={`导航到${place.name}`} onPress={() => navigate(place)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7 }}><Feather name="navigation" size={15} color={C.primary} /><Text style={s.link}>查看地点与导航 ↗</Text></Pressable>
        </View>;
      })}
    </Card>
    <Pressable accessibilityRole="button" accessibilityLabel="时间与费用说明" accessibilityState={{ expanded: details }} onPress={() => setDetails(v => !v)} style={s.row}><Text style={s.small}>时间与费用说明</Text><Feather name={details ? 'chevron-up' : 'chevron-down'} size={15} color={C.muted} /></Pressable>
    {details && <Card>
      <Text style={s.small}>你的预算 ¥{p.budget}／人 · 往返交通预留 ¥{value.transportBudget || 0}。交通分钟按距离估算，不是实时路况；消费额度不是商家报价。</Text>
      <Text style={s.small}>{clockAfter(p.start, elapsed)} 左右返回，另留 20 分钟机动时间。请在高德确认实际道路、营业与预约。</Text>
      <Button title="导航返回出发位置 ↗" secondary onPress={() => navigate(p.origin)} />
    </Card>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  </>;
}
