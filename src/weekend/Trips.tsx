import { getStaleSavedPlans, setSavedPlansCache } from '../lib/savedPlansCache';
import { weekendError } from './errors';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Platform, Pressable, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { Text } from '../components/Paper';
import { C } from '../lib/theme';
import { supabase } from '../lib/supabase';
import { loadMyPlans, deleteSavedPlan } from '../lib/plansApi';
import { Hero, Card, Button, Chips, s } from './ui';
import { type WeekendPlan } from './api';
import { TRANSPORT_LABELS } from './model';
import { completedStops } from './tripProgress';
import { invalidateHubCache } from '../lib/hubCache';
export function Trips({ userId, onOpen, onCreate }: { userId: string; onOpen: (p: WeekendPlan) => void; onCreate: () => void }) {
  const [plans, setPlans] = useState<WeekendPlan[]>(() => getStaleSavedPlans(userId) || []);
  const [tab, setTab] = useState('待出发');
  const [loading, setLoading] = useState(!getStaleSavedPlans(userId));
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    setLoading(true);
    const r = await loadMyPlans(supabase, userId);
    if (!r.error) { setPlans(r.plans); setSavedPlansCache(userId, r.plans); }
    setError(r.error ? weekendError(r.error) : ''); setLoading(false);
  }, [userId]);
  useEffect(() => { void refresh(); }, [refresh]);
  const statuses: Record<string, string> = { 待出发: 'planned', 进行中: 'active', 已结束: 'completed' };
  async function remove(p: WeekendPlan) {
    if (removing) return;
    setRemoving(p.id);
    const r = await deleteSavedPlan(supabase, p.id);
    if (r.error) setError(weekendError(r.error));
    else { setPlans(previous => { const next = previous.filter(x => x.id !== p.id); setSavedPlansCache(userId, next); return next; }); invalidateHubCache(); }
    setRemoving(null); setMenu(null);
  }
  const confirmRemove = (p: WeekendPlan) => {
    const message = '会删除计划与关联同行邀请，无法撤销。';
    if (Platform.OS === 'web') { if (window.confirm(`删除行程？\n${message}`)) void remove(p); }
    else Alert.alert('删除行程？', message, [{ text: '取消', style: 'cancel' }, { text: '删除', style: 'destructive', onPress: () => { void remove(p); } }]);
  };
  const filtered = plans.filter(p => (p.status || 'planned') === statuses[tab]);
  return <FlatList style={s.root} contentContainerStyle={s.page} data={filtered} keyExtractor={p => p.id} initialNumToRender={5} windowSize={5}
    ListHeaderComponent={<View style={{ gap: 16 }}>
      <Hero title="我的行程" subtitle="把期待，慢慢走成回忆。" />
      <Button title="＋ 新计划" secondary onPress={onCreate} />
      <Chips values={Object.keys(statuses)} selected={tab} onSelect={setTab} />
      {loading && <Text style={s.body}>正在读取行程…</Text>}
      {!!error && <><Text style={s.error}>{error}</Text><Button title="重新加载" onPress={() => { void refresh(); }} /></>}
      {!loading && !error && !filtered.length && <Card><Text style={s.heading}>这里还没有{tab}的行程</Text><Text style={s.body}>从你的时间和预算开始，安排附近半天。</Text><Button title="安排一次出门" onPress={onCreate} /></Card>}
    </View>}
    renderItem={({ item: p }) => <Card>
      <View style={s.row}><Text style={s.small}>{p.plan_date} · {tab}</Text><Pressable accessibilityRole="button" accessibilityLabel={`更多操作：${p.title}`} onPress={() => setMenu(menu === p.id ? null : p.id)} style={{ padding: 6 }}><Feather name="more-horizontal" size={20} color={C.text} /></Pressable></View>
      <Text style={s.heading}>{p.title}</Text>
      <Text style={s.body}>{(p.weekend?.places || p.locations).map(l => l.name).join(' → ') || '尚未添加地点'}</Text>
      {p.weekend && <Text style={s.small}>{p.weekend.preferences.start} 出发 · {p.weekend.preferences.hours} 小时内 · {TRANSPORT_LABELS[p.weekend.preferences.transport]} · 预算 ¥{p.weekend.preferences.budget}／人</Text>}
      {p.weekend && tab !== '待出发' && <Text style={s.small}>这次走过了 {completedStops(p.weekend).length} 个地方</Text>}
      <Button title={tab === '进行中' ? '继续行程 →' : tab === '已结束' ? '看看这次足迹 →' : '查看行程 →'} onPress={() => onOpen(p)} />
      {menu === p.id && <Button title="删除行程" secondary busy={removing === p.id} onPress={() => confirmRemove(p)} />}
    </Card>} />;
}
