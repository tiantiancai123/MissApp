import { recordCoreEvent } from '../lib/coreDiagnostics';
import React, { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { PaperSafeAreaView, Text } from '../components/Paper';
import { C } from '../lib/theme';
import { Hero, Card, Button, Field, s } from './ui';
import { WeekendSummary } from './WeekendSummary';
import type { WeekendPlan } from './api';
import { updateWeekendPlan } from './progressApi';
import { type Transport, type Weekend } from './model';
import { TransportField } from './TransportField';
import { planLocalRoute } from './localPlanner';
import { openNavigation } from './navigation';
import { Companions } from './Companions';
import { completedStops, completeNextStop, endTrip, extendStay, nextStopIndex, nextStopLeg, skipNextStop, tripJournalDraft } from './tripProgress';
import { ContinueTripSheet } from './ContinueTripSheet';
import { SOLO_CONFIG } from './soloRules';

export function WeekendDetail({ plan, userId, onBack, onRecord }: { plan: WeekendPlan; userId: string; onBack: () => void; onRecord?: (draft: string) => void }) {
  const [current, setCurrent] = useState(plan);
  const value = current.weekend!;
  const status = current.status || 'planned';
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [more, setMore] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [stay, setStay] = useState(false);
  const [extra, setExtra] = useState('15');
  const [showFull, setShowFull] = useState(status === 'planned');
  const [showOriginal, setShowOriginal] = useState(false);
  const lock = useRef(false);
  const live = useRef(true);
  React.useEffect(() => () => { live.current = false; }, []);
  async function persist(next: Weekend, nextStatus: 'planned' | 'active' | 'completed') {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError('');
    try {
      const updated = await updateWeekendPlan(current, { ...next, updatedAt: new Date().toISOString() }, nextStatus, userId);
      if ((next.completedPlaceIds?.length || 0) > (value.completedPlaceIds?.length || 0)) recordCoreEvent('stop_visited');
      if ((next.skippedPlaceIds?.length || 0) > (value.skippedPlaceIds?.length || 0)) recordCoreEvent('stop_skipped');
      if (nextStatus === 'completed') recordCoreEvent('trip_ended');
      if (next.continuation !== value.continuation) recordCoreEvent('trip_replanned');
      if (live.current) setCurrent(updated);
      return true;
    } catch (e) { if (live.current) setError(e instanceof Error ? e.message : String(e)); return false; }
    finally { lock.current = false; if (live.current) setBusy(false); }
  }
  async function update(mode: Transport) {
    const next = planLocalRoute({ ...value.preferences, transport: mode }, value.variant, value.places);
    if (!next) { setError('这种出行方式无法满足当前时间和预算，请回首页修改条件。'); return; }
    await persist(next, 'planned');
  }
  const nextIndex = nextStopIndex(value);
  const nextPlace = value.places[nextIndex];
  const done = completedStops(value).length;
  const previous = value.places.filter(p => completedStops(value).includes(p.id)).slice(-1)[0];
  const navigate = () => { if (nextPlace) void openNavigation(nextPlace, value.continuation?.preferences.transport || value.preferences.transport).catch(() => setError('暂时无法打开高德，请稍后重试。')); };
  const finishStop = () => { const next = completeNextStop(value); void persist(next, nextStopIndex(next) < 0 ? 'completed' : 'active'); };
  const skip = () => { const next = skipNextStop(value); void persist(next, nextStopIndex(next) < 0 ? 'completed' : 'active'); };
  async function moreStay() {
    const place = previous || nextPlace;
    if (!place) return;
    try {
      const next = extendStay(value, place.id, Number(extra));
      if (await persist(next, 'active')) { setStay(false); setNotice(`已记下在${place.name}多待 ${extra} 分钟。剩余安排没有被自动删改，可以按现在的位置与时间重新安排。`); }
    } catch (e) { setError(e instanceof Error ? e.message : '请检查时间'); }
  }
  return <ScrollView style={s.root} contentContainerStyle={s.page}>
    <Pressable accessibilityRole="button" accessibilityLabel="返回行程" disabled={busy} onPress={onBack}><Text style={s.link}>‹ 返回行程</Text></Pressable>
    <Hero title={status === 'completed' ? '今天，按自己的节奏' : status === 'active' ? '这一次，慢慢走' : '你的出游安排'} subtitle={`${value.preferences.date} · ${status === 'completed' ? '已结束' : status === 'active' ? '正在出门' : '留着以后去'}`} />
    <Card>
      <View style={s.row}><Text style={[s.heading, { flex: 1 }]}>{current.title}</Text><Pressable accessibilityRole="button" accessibilityLabel="行程更多" accessibilityState={{ expanded: more }} onPress={() => setMore(v => !v)} style={{ padding: 8 }}><Feather name="more-horizontal" size={21} color={C.text} /></Pressable></View>
      <Text style={s.body}>{value.places.map(x => x.name).join(' → ')}</Text>
      {status !== 'planned' && <Text style={s.body}>{done ? `今天走过了 ${done} 个地方。` : '走到哪里，都可以按自己的心情。'}</Text>}
      {status === 'planned' && <Button title="开始出发 →" busy={busy} onPress={() => { setShowFull(false); void persist(value, 'active'); }} />}
      {status === 'active' && nextPlace && <>
        <Text style={s.small}>接下来想去这里吗</Text><Text style={s.heading}>{nextPlace.name}</Text>
        <Text style={s.small}>此段交通预留约 {nextStopLeg(value)?.minutes || 0} 分钟，实际路线以高德为准</Text>
        <Button title="导航去这里 ↗" onPress={navigate} disabled={busy} />
        <Button title="我到过这里" secondary busy={busy} onPress={finishStop} />
        <View style={s.row}><Pressable accessibilityRole="button" accessibilityLabel="跳过这一站" disabled={busy} onPress={skip}><Text style={s.link}>这站先不去了</Text></Pressable><Pressable accessibilityRole="button" disabled={busy} onPress={() => setStay(true)}><Text style={s.link}>想多待一会儿</Text></Pressable></View>
      </>}
      {status === 'active' && <><Button title="换个地方继续" secondary disabled={busy} onPress={() => setContinuing(true)} /><Pressable accessibilityRole="button" accessibilityLabel="今天就到这里" disabled={busy} onPress={() => setConfirmEnd(true)}><Text style={s.link}>今天就到这里</Text></Pressable></>}
      {status === 'completed' && <>
        <Text style={s.body}>{value.endReason === 'user-ended' ? '想停下来，也是一次完整的出门。' : '喜欢的瞬间，可以慢慢写下来。'}记录默认仅自己可见。</Text>
        {onRecord && <Button title="记录一下这次出门 →" onPress={() => onRecord(tripJournalDraft(current.title, value))} />}
      </>}
    </Card>
    {!!notice && <Text accessibilityRole="alert" style={s.body}>{notice}</Text>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {more && <Card>
      {status !== 'completed' && <Pressable accessibilityRole="button" onPress={() => { setMore(false); setInvite(true); }}><Text style={s.link}>找个人一起走 ›</Text></Pressable>}
      {value.original && <Pressable accessibilityRole="button" onPress={() => setShowOriginal(v => !v)}><Text style={s.link}>回看最初的安排 ›</Text></Pressable>}
      <Text style={s.small}>个人行程调整不会自动修改已发出的同行邀请。</Text>
    </Card>}
    {showOriginal && value.original && <Card><Text style={s.heading}>最初的安排</Text>{value.original.places.map((p, i) => <Text key={p.id} style={s.body}>{i + 1}. {p.name} · 原建议停留 {value.original!.stayMinutes[i]} 分钟</Text>)}</Card>}
    <Pressable accessibilityRole="button" accessibilityLabel="查看完整安排" onPress={() => setShowFull(v => !v)} style={s.row}><Text style={s.label}>{showFull ? '收起安排' : '看看这次的安排'}</Text><Feather name={showFull ? 'chevron-up' : 'chevron-down'} size={16} color={C.muted} /></Pressable>
    {showFull && <>{value.version === 2 && status === 'planned' && <TransportField value={value.preferences.transport} disabled={busy} onChange={mode => { void update(mode); }} />}<WeekendSummary value={value.continuation ? { ...value.continuation, completedPlaceIds: value.completedPlaceIds, skippedPlaceIds: value.skippedPlaceIds } : value} /></>}
    {invite && <Companions plan={current} userId={userId} onClose={() => setInvite(false)} />}
    {continuing && <ContinueTripSheet value={value} onClose={() => setContinuing(false)} onAdopt={next => persist(next, 'active')} />}
    <Modal transparent animationType="fade" visible={confirmEnd || stay} onRequestClose={() => { if (!busy) { setConfirmEnd(false); setStay(false); } }}>
      <View style={{ flex: 1, backgroundColor: 'rgba(30,25,20,0.4)', justifyContent: 'center', padding: 24 }}><View style={[s.card, { backgroundColor: C.modal }]}>
        <Text style={s.heading}>{stay ? '给这里多留一点时间' : '今天就到这里？'}</Text>
        {stay ? <><Text style={s.body}>记录在{(previous || nextPlace)?.name}多待的时间。不会猜测你的真实位置。</Text><View style={s.row}>{SOLO_CONFIG.pauseMinutes.map(n => <Button key={n} secondary title={`${n} 分钟`} disabled={busy} onPress={() => setExtra(String(n))} />)}</View><Field label="多待多久（分钟）" value={extra} onChange={setExtra} numeric disabled={busy} /><Button title="记下这段慢时光" busy={busy} onPress={() => { void moreStay(); }} /></> : <><Text style={s.body}>已经走过的记录会保留，剩下的地点不用赶着去。</Text><Button title="结束这次出门" busy={busy} onPress={() => { void persist(endTrip(value), 'completed').then(ok => { if (ok) setConfirmEnd(false); }); }} /></>}
        {!!error && <Text style={s.error}>{error}</Text>}
        <Button title="先返回" secondary disabled={busy} onPress={() => { setConfirmEnd(false); setStay(false); }} />
      </View></View>
    </Modal>
  </ScrollView>;
}
