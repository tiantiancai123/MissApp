import { recordCoreEvent } from '../lib/coreDiagnostics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Feather from '@expo/vector-icons/Feather';
import { Masthead, Text } from '../components/Paper';
import { C } from '../lib/theme';
import { Button, Card, Field, s } from './ui';
import { type Place, type Preferences, type Transport, type Weekend, TRANSPORT_LABELS, validatePreferences } from './model';
import { nearbyPlaces, saveWeekend } from './api';
import { currentWeekendLocation, getCachedWeekendLocation, type WeekendLocation } from './currentLocation';
import { preferredRoutes, replaceRouteStop, routeSignature } from './preferredPlanner';
import { WeekendSummary } from './WeekendSummary';
import { invalidateHubCache } from '../lib/hubCache';
import { clearSavedPlansCache } from '../lib/savedPlansCache';
import { weekendError } from './errors';
import { OriginField } from './OriginField';
import { TransportField } from './TransportField';
import { TimeWheelField } from './TimeWheelField';
import { DateTimeField } from './DateTimeField';
import { CityField, InterestField, QuickNumberField } from './PlannerFields';
import { OilCarousel } from './OilCarousel';
import { removePlannedStop, singleStopRoute } from './tripProgress';
import { nextDeparture, PLANNER_DEFAULTS, readPlannerPreferences, type Interest } from './plannerPreferences';

export function WeekendPlanner({ userId, onSaved, onViewChange, onOpenMessages, totalUnread = 0 }: {
  userId: string; onSaved: (id: string) => void; onViewChange?: () => void; onOpenMessages?: () => void; totalUnread?: number;
}) {
  const initial = useRef(nextDeparture()).current;
  const [location, setLocation] = useState<WeekendLocation | null>(() => getCachedWeekendLocation());
  const [city, setCity] = useState(() => getCachedWeekendLocation()?.city || '');
  const [originMode, setOriginMode] = useState<'auto' | 'manual'>('auto');
  const [start, setStart] = useState(initial.start);
  const [date, setDate] = useState(initial.date);
  const [hours, setHours] = useState(String(PLANNER_DEFAULTS.hours));
  const [budget, setBudget] = useState(String(PLANNER_DEFAULTS.budget));
  const [radius, setRadius] = useState(String(PLANNER_DEFAULTS.radiusKm));
  const [transport, setTransport] = useState<Transport>(PLANNER_DEFAULTS.transport);
  const [interests, setInterests] = useState<Interest[]>(['walk', 'cafe']);
  const [more, setMore] = useState(false);
  const [indoorOnly, setIndoorOnly] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [result, setResult] = useState<Weekend | null>(null);
  const [tried, setTried] = useState(false);
  const [pool, setPool] = useState<Place[]>([]);
  const [partial, setPartial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const alive = useRef(true);
  const touched = useRef(false);
  const lock = useRef(false);
  const savedId = useRef<string | null>(null);
  const visited = useRef(new Set<string>());
  const replacements = useRef(new Map<number, string[]>());
  const cache = useRef<{ key: string; at: number; data: Awaited<ReturnType<typeof nearbyPlaces>> } | null>(null);
  useEffect(() => {
    alive.current = true;
    void Promise.all([AsyncStorage.getItem(`miss:planner-preferences:${userId}`), AsyncStorage.getItem(`@miss/preferences/${userId}`)]).then(([raw, general]) => {
      if (!alive.current || touched.current) return;
      const p = readPlannerPreferences(raw);
      if (p) { setHours(String(p.hours)); setBudget(String(p.budget)); setRadius(String(p.radiusKm)); setTransport(p.transport); setInterests(p.interests); }
      if (general && !getCachedWeekendLocation()) {
        const saved = JSON.parse(general);
        if (typeof saved.city === 'string') setCity(saved.city);
      }
    }).catch(() => {});
    return () => { alive.current = false; };
  }, [userId]);
  const changeOrigin = useCallback((next: WeekendLocation | null, mode: 'auto' | 'manual') => {
    setLocation(next); setOriginMode(mode); cache.current = null; setError('');
    if (next?.city) setCity(next.city.replace(/市$/, ''));
  }, []);
  const change = <T,>(setter: (v: T) => void) => (v: T) => { touched.current = true; setter(v); setError(''); };
  const chooseCity = (value: string) => {
    touched.current = true;
    if (value !== city) { setCity(value); setLocation(null); setOriginMode('manual'); cache.current = null; }
  };
  async function generate() {
    if (lock.current) return;
    Keyboard.dismiss(); touched.current = true; setNotice('');
    if (!location) { setError('请先选择一个出发地点，或获取当前位置。'); return; }
    const p: Preferences = { city, origin: location.origin, date, start, hours: Number(hours), budget: Number(budget), transport, radiusKm: Number(radius), interests: interests.join('|'), indoorOnly };
    const validation = validatePreferences(p);
    if (validation || !hours.trim() || !budget.trim() || !radius.trim()) { setError(validation || '请填写时间、范围和预算'); setMore(true); return; }
    lock.current = true; setBusy(true); setError('');
    try {
      const current = originMode === 'auto' && Date.now() - location.capturedAt > 120000 ? await currentWeekendLocation() : location;
      p.origin = current.origin; p.city = current.city || city;
      if (alive.current) setLocation(current);
      const key = `${current.origin.lat},${current.origin.lng}:${radius}`;
      const data = cache.current?.key === key && !cache.current.data.partial && Date.now() - cache.current.at < 120000 ? cache.current.data : await nearbyPlaces(current.origin, Number(radius));
      const routes = preferredRoutes(p, data.pois);
      if (routes.length) recordCoreEvent('route_generated');
      if (!alive.current) return;
      cache.current = { key, at: Date.now(), data };
      setPool(data.pois); setResult(routes[0] || null); setTried(true); setPartial(data.partial);
      savedId.current = null; replacements.current.clear(); visited.current = new Set(routes[0] ? [routeSignature(routes[0])] : []);
      void AsyncStorage.setItem(`miss:planner-preferences:${userId}`, JSON.stringify({ hours: p.hours, budget: p.budget, radiusKm: p.radiusKm, transport, interests })).catch(() => {});
      void AsyncStorage.setItem(`@miss/preferences/${userId}`, JSON.stringify({ city: p.city, interests: p.interests, transport })).catch(() => {});
      onViewChange?.();
    } catch (e) { if (alive.current) setError(weekendError(e)); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  function replace(index: number) {
    if (!result || busy) return;
    const next = replaceRouteStop(result, index, pool, replacements.current.get(index));
    if (!next) { setNotice('附近暂时没有其他符合这次时间、预算和品类的地点，可以修改条件再试。'); return; }
    replacements.current.set(index, [...(replacements.current.get(index) || []), result.places[index].id]);
    setResult(next); savedId.current = null; visited.current.add(routeSignature(next)); setNotice('已更换地点，并重新核算整条路线的时间和预算。');
  }
  function reshuffle() {
    if (!result || busy) return;
    const next = preferredRoutes(result.preferences, pool).find(route => !visited.current.has(routeSignature(route)));
    if (!next) { setNotice('当前条件下的合适组合已经看完，可以修改偏好、时间或范围。'); return; }
    setResult(next); savedId.current = null; visited.current.add(routeSignature(next)); replacements.current.clear(); setNotice('已换一套安排，仍使用原来的条件。'); onViewChange?.();
  }
  async function save() {
    if (!result || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      // 保留成功返回的 ID，返回本页重复点击时直接打开已有行程。
      const id = savedId.current || await saveWeekend(result);
      if (!savedId.current) recordCoreEvent('route_saved');
      savedId.current = id; invalidateHubCache(); clearSavedPlansCache();
      if (alive.current) onSaved(id);
    } catch (e) { if (alive.current) setError(weekendError(e)); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  const edit = () => { setTried(false); setError(''); setNotice(''); onViewChange?.(); };
  return <View style={{ gap: 12 }}>
    <View style={{ position: 'relative' }}><Masthead compact />{onOpenMessages && <Pressable accessibilityRole="button" accessibilityLabel={totalUnread ? `消息，${totalUnread}条未读` : '打开消息'} onPress={onOpenMessages} style={{ position: 'absolute', right: 0, top: 0, padding: 8 }}><Feather name="message-circle" size={21} color={C.text} />{totalUnread > 0 && <View style={{ position: 'absolute', right: 6, top: 5, width: 6, height: 6, borderRadius: 3, backgroundColor: C.primary }} />}</Pressable>}</View>
    <OilCarousel paused={menuOpen || more || busy} />
    {tried ? <>
      <Pressable accessibilityRole="button" onPress={edit} disabled={busy}><Text style={s.link}>‹ 修改城市、偏好和时间</Text></Pressable>
      {partial && <Text style={s.small}>部分地点暂未加载，已用查到的地点安排。修改条件后可以重试。</Text>}
      {result ? <>
        <WeekendSummary value={result} hideDate onReplace={replace} onRemove={i => { const next = removePlannedStop(result, i); if (next) { setResult(next); savedId.current = null; setNotice('已去掉这一站，往返时间与预算已重新安排。'); } else setNotice('至少保留一个地点，或返回修改条件。'); }} onOnly={i => { const next = singleStopRoute(result, i); if (next) { setResult(next); savedId.current = null; setNotice('这次只去这一站，慢慢走。'); } }} disabled={busy} />
        {!!notice && <Text accessibilityRole="alert" style={s.body}>{notice}</Text>}
        <Button title="换一套安排" secondary onPress={reshuffle} disabled={busy} />
        <Button title="就按这条走 →" onPress={() => { void save(); }} busy={busy} />
        <Text style={s.small}>行程会先保存，出发后也可以跳过或随时结束。</Text>
      </> : <Card><Text style={s.heading}>这次先不凑行程</Text><Text style={s.body}>附近暂未找到符合偏好、时间与预算的组合。可以调整范围、增加时间，或换一种偏好。</Text><Button title="调整这次条件" secondary onPress={edit} /></Card>}
    </> : <>
      <CityField value={city} onChange={chooseCity} disabled={busy} onOpenChange={setMenuOpen} />
      <OriginField key={city} city={city} compact value={location} onChange={changeOrigin} disabled={busy} />
      <InterestField value={interests} onChange={change(setInterests)} disabled={busy} onOpenChange={setMenuOpen} />
      <QuickNumberField label="这次大概有多久？" unit="小时，含往返" value={hours} onChange={change(setHours)} disabled={busy} options={[{ label: '2小时', value: '2' }, { label: '3小时', value: '3' }, { label: '半天', value: '4' }]} />
      <QuickNumberField label="最多想花多少" unit="元／人，含交通" value={budget} onChange={change(setBudget)} disabled={busy} options={[{ label: '¥50', value: '50' }, { label: '¥100', value: '100' }, { label: '¥200', value: '200' }]} />
      <Pressable accessibilityRole="button" accessibilityLabel="更多条件" accessibilityState={{ expanded: more }} onPress={() => setMore(v => !v)} style={[s.input, { gap: 4, paddingVertical: 10 }]}><View style={s.row}><Text style={s.label}>更多条件</Text><Feather name={more ? 'chevron-up' : 'chevron-down'} size={17} color={C.text} /></View><Text style={s.small}>{date} {start} · {TRANSPORT_LABELS[transport]} · {radius}公里内</Text></Pressable>
      {more && <Card>
        <Pressable accessibilityRole="checkbox" accessibilityLabel="这次想待在室内" accessibilityState={{ checked: indoorOnly }} onPress={() => setIndoorOnly(v => !v)} style={s.row}><Text>这次想待在室内</Text><Feather name={indoorOnly ? 'check-square' : 'square'} size={20} color={C.primary} /></Pressable>
        {indoorOnly && <Text style={s.small}>按场所类别筛选；步行路段可能露天，营业与预约请出发前确认。</Text>}
        <DateTimeField kind="date" label="出发日期" value={date} onChange={change(setDate)} disabled={busy} />
        <TimeWheelField value={start} onChange={change(setStart)} disabled={busy} />
        <Field label="附近范围（公里）" value={radius} onChange={change(setRadius)} numeric placeholder="0.5–10 公里" disabled={busy} />
        <TransportField value={transport} onChange={change(setTransport)} disabled={busy} />
      </Card>}
      <Button title="看看我的附近安排 →" busy={busy} onPress={() => { void generate(); }} />
    </>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  </View>;
}
