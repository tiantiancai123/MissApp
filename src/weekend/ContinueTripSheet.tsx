import React, { useRef, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { PaperSafeAreaView, Text } from '../components/Paper';
import { Button, Card, Field, s } from './ui';
import { OriginField } from './OriginField';
import { TimeWheelField } from './TimeWheelField';
import { nearbyPlaces } from './api';
import { preferredRoutes } from './preferredPlanner';
import { completedStops, continueTrip } from './tripProgress';
import { nextDeparture } from './plannerPreferences';
import type { Weekend } from './model';
import type { WeekendLocation } from './currentLocation';
import { WeekendSummary } from './WeekendSummary';

/** 重新规划前明确确认位置、剩余时间和预算，不推断用户真实消费或当前位置。 */
export function ContinueTripSheet({ value, onClose, onAdopt }: { value: Weekend; onClose: () => void; onAdopt: (next: Weekend) => Promise<boolean> }) {
  const visited = value.places.filter(p => completedStops(value).includes(p.id));
  const [location, setLocation] = useState<WeekendLocation | null>(null);
  const initial = useRef(nextDeparture()).current;
  const [start, setStart] = useState(initial.start);
  const [hours, setHours] = useState('2');
  const [budget, setBudget] = useState('');
  const [result, setResult] = useState<Weekend | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const alive = useRef(true);
  React.useEffect(() => () => { alive.current = false; }, []);
  async function generate() {
    if (lock.current) return;
    if (!location || !hours.trim() || !budget.trim()) { setError('请确认继续出发的位置、剩余时间和预算。'); return; }
    lock.current = true; setBusy(true); setError(''); setResult(null);
    try {
      const p = { ...value.preferences, origin: location.origin, city: location.city || value.preferences.city, date: initial.date, start, hours: Number(hours), budget: Number(budget) };
      const data = await nearbyPlaces(p.origin, p.radiusKm || 3);
      const resolved = new Set([...completedStops(value), ...(value.skippedPlaceIds || [])]);
      const next = preferredRoutes(p, data.pois.filter(place => !resolved.has(place.id)))[0];
      if (!next) throw new Error('附近暂时没有符合剩余条件的安排，可以缩短范围或今天就到这里。');
      if (alive.current) setResult(next);
    } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : '暂时无法重新安排，请重试。'); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  async function adopt() {
    if (!result || lock.current) return;
    lock.current = true; setBusy(true);
    try { if (await onAdopt(continueTrip(value, result))) onClose(); }
    catch (e) { if (alive.current) setError(e instanceof Error ? e.message : '保存失败，请重试。'); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  return <Modal animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}><PaperSafeAreaView><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
    <Button title="‹ 返回这次出门" secondary disabled={busy} onPress={onClose} />
    <Text style={s.heading}>换个地方，继续慢慢走</Text>
    <Text style={s.body}>先确认从哪里继续、还想玩多久。已经走过的记录会保留。</Text>
    {!location && visited.length > 0 && <Button secondary title={`我还在${visited[visited.length - 1].name}`} onPress={() => setLocation({ origin: visited[visited.length - 1], city: value.preferences.city, capturedAt: Date.now(), nearby: [] })} />}
    <OriginField value={location} onChange={next => { setLocation(next); setResult(null); }} disabled={busy} city={value.preferences.city} compact />
    <Text style={s.small}>{initial.date} · 可手动修改开始时间。新增预算由你填写，不把原计划预留当成实际消费。</Text>
    <TimeWheelField value={start} onChange={text => { setStart(text); setResult(null); }} disabled={busy} />
    <Field label="还想玩多久（小时，含返程）" value={hours} onChange={text => { setHours(text); setResult(null); }} numeric disabled={busy} />
    <Field label="剩余愿意花多少（元／人）" value={budget} onChange={text => { setBudget(text); setResult(null); }} placeholder="也可以填 0" numeric disabled={busy} />
    <Button title="看看接下来去哪" busy={busy} onPress={() => { void generate(); }} />
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {result && <Card><WeekendSummary value={result} /><Button title="就这样继续 →" busy={busy} onPress={() => { void adopt(); }} /></Card>}
  </ScrollView></PaperSafeAreaView></Modal>;
}
