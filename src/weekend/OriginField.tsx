import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, InteractionManager, Keyboard, Linking, Pressable, TextInput, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import * as Location from "expo-location";
import { Text } from "../components/Paper";
import { C } from "../lib/theme";
import { currentWeekendLocation, type WeekendLocation } from "./currentLocation";
import { places } from "./api";
import { distanceMeters } from "./localPlanner";
import type { Place } from "./model";
import { weekendError } from "./errors";
import { s } from "./ui";
import { openMap } from './navigation';

type Props = {
  value: WeekendLocation | null;
  onChange: (location: WeekendLocation | null, mode: "auto" | "manual") => void;
  disabled?: boolean;
  city?: string;
  compact?: boolean;
};
function originInputText(place?: Place) {
  if (!place) return "";
  return place.id === "current-location" ? place.address?.trim() || place.name : place.name;
}
export function OriginField({ value, onChange, disabled = false, city = '', compact = false }: Props) {
  const [keyword, setKeyword] = useState(originInputText(value?.origin));
  const [nearby, setNearby] = useState<Place[]>(value?.nearby || []);
  const [results, setResults] = useState<Place[]>([]);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const currentFix = useRef<WeekendLocation | null>(value?.origin.id === "current-location" ? value : null);
  const version = useRef(value ? 1 : 0);
  const alive = useRef(true);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelSearchDelay = useCallback(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = null;
  }, []);
  const searchLock = useRef("");
  const searchCache = useRef(new Map<string, { at: number; rows: Place[] }>());
  const locate = useCallback(async (force = true, userInitiated = true) => {
    const id = ++version.current;
    cancelSearchDelay();
    Keyboard.dismiss();
    searchLock.current = "";
    setLocating(userInitiated); setSearching(false); setError(""); setEditing(false); setExpanded(false);
    setKeyword("");
    onChange(null, "auto");
    try {
      const location = await currentWeekendLocation(force);
      if (!alive.current || version.current !== id) return;
      currentFix.current = location;
      setNearby(location.nearby);
      setKeyword(originInputText(location.origin));
      onChange(location, "auto");
    } catch (e) {
      if (alive.current && version.current === id && userInitiated) setError(weekendError(e));
    } finally {
      if (alive.current && version.current === id) setLocating(false);
    }
  }, [onChange, cancelSearchDelay]);
  useEffect(() => {
    alive.current = true;
    const task = InteractionManager.runAfterInteractions(() => {
      void Location.getForegroundPermissionsAsync().then((permission) => {
        if (alive.current && !city && permission.granted && version.current === 0) void locate(false, false);
      }).catch(() => {});
    });
    return () => { alive.current = false; version.current++; task.cancel(); cancelSearchDelay(); };
  }, [locate, cancelSearchDelay, city]);

  async function search(text = keyword, automatic = false) {
    cancelSearchDelay();
    if (!automatic) Keyboard.dismiss();
    if (!automatic && !editing && value?.origin.id === "current-location" && currentFix.current) {
      setError("");
      setExpanded(true);
      return;
    }
    const key = text.trim();
    if (key.length < 2) { setError("请输入至少两个字，例如城市、街道或店名。"); return; }
    if (searchLock.current === key) return;
    const id = ++version.current;
    searchLock.current = key;
    setLocating(false); setSearching(true); setError(""); setEditing(true); setExpanded(true);
    try {
      const cached = searchCache.current.get(key);
      const rows = cached && Date.now() - cached.at < 60000 ? cached.rows : await places(key, city);
      if (!alive.current || version.current !== id) return;
      const valid = rows.filter((p) => p.id && Number.isFinite(p.lat) && Number.isFinite(p.lng));
      searchCache.current.set(key, { at: Date.now(), rows: valid });
      if (searchCache.current.size > 10) searchCache.current.delete(searchCache.current.keys().next().value!);
      setResults(valid.slice(0, 6)); setSearched(true);
    } catch (e) {
      if (alive.current && version.current === id) setError(weekendError(e));
    } finally {
      if (alive.current && version.current === id) { setSearching(false); searchLock.current = ""; }
    }
  }
  function select(place: Place, capturedAt: number) {
    cancelSearchDelay();
    version.current++; searchLock.current = "";
    setKeyword(originInputText(place)); setEditing(false); setExpanded(false); setSearching(false); setLocating(false); setError("");
    const gps = place.id === "current-location" ? currentFix.current : null;
    onChange(gps || { origin: place, city, capturedAt, nearby: [] }, gps ? "auto" : "manual");
    Keyboard.dismiss();
  }
  const candidates = editing ? results : currentFix.current ? [currentFix.current.origin, ...nearby] : [];
  return (
    <View style={{ gap: 10 }}>
      {!compact && <Text style={s.label}>出发位置</Text>}
      <View style={[s.input, { paddingVertical: 0, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="打开高德地图" disabled={disabled} onPress={() => { void openMap(value?.origin).catch(() => setError('暂时无法打开高德，请稍后重试。')); }} style={{ paddingVertical: 12, paddingRight: 8 }}><Feather name="map-pin" size={22} color={C.text} /></Pressable>
        {compact && !editing && value ? <Pressable accessibilityRole="button" accessibilityLabel="修改出发位置" onPress={() => { setEditing(true); setExpanded(true); }} disabled={disabled} style={{ flex: 1, paddingVertical: 12 }}><Text numberOfLines={1} style={{ fontSize: 14 }}>从 {value.origin.name} 出发</Text></Pressable> : <TextInput
          accessibilityLabel="出发位置"
          placeholder="输入小区、街道或店名"
          placeholderTextColor={C.placeholder}
          style={{ flex: 1, minHeight: 52, color: C.text, fontSize: 15, paddingVertical: 12 }}
          value={keyword}
          editable={!disabled}
          maxLength={80}
          returnKeyType="search"
          onFocus={() => setExpanded(true)}
          onPressIn={() => setExpanded(true)}
          onChangeText={(text) => {
            cancelSearchDelay();
            version.current++; searchLock.current = "";
            setKeyword(text); setEditing(true); setExpanded(true); setLocating(false); setSearching(false); setSearched(false); setError(""); setResults([]);
            onChange(null, "manual");
            if (text.trim().length >= 2) {
              searchTimer.current = setTimeout(() => { void search(text, true); }, 350);
            }
          }}
          onSubmitEditing={() => { void search(); }}
        />}
        <Pressable accessibilityRole="button" accessibilityLabel={compact && !editing && value ? '展开地点搜索' : '搜索出发位置'} disabled={disabled || searching || locating} onPress={() => { if (compact && !editing && value) { setEditing(true); setExpanded(true); } else void search(); }} style={{ paddingVertical: 14, paddingLeft: 8 }}>
          {searching ? <ActivityIndicator color={C.primary} size="small" /> : <Text style={{ color: C.text, fontWeight: "600" }}>{compact && !editing && value ? '修改 ›' : '搜索'}</Text>}
        </Pressable>
      </View>
      {(!compact || expanded || !value) && <View style={s.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="获取我的位置" disabled={disabled || locating} onPress={() => { void locate(); }} style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 10 }}>
          {locating ? <ActivityIndicator color={C.primary} size="small" /> : <Feather name="navigation" size={16} color={C.primary} />}
          <Text style={{ color: C.primary, fontWeight: "600" }}>{locating ? "正在定位…" : "我的位置"}</Text>
        </Pressable>
        <Text style={s.small}>{value ? "已选为出发点" : "也可以直接输入地点"}</Text>
      </View>}
      {expanded && !!value?.origin.address && !editing && <Text style={s.small}>{value.origin.address}</Text>}
      {!!error && <View style={{ gap: 4 }}>
        <Text accessibilityRole="alert" style={s.error}>{error}</Text>
        {error.includes("权限") && <Pressable accessibilityRole="button" accessibilityLabel="打开位置权限设置" onPress={() => { void Linking.openSettings().catch(() => setError("请到手机系统设置 → Miss → 权限，允许位置。")); }}><Text style={s.link}>打开位置权限设置 ›</Text></Pressable>}
      </View>}
      {expanded && (candidates.length > 0 || searching || (editing && searched)) && <View style={{ borderTopWidth: 1, borderColor: C.border }}>
        <View style={[s.row, { paddingVertical: 10 }]}>
          <Text style={s.small}>{editing ? "搜索结果 · 高德" : "附近可选地点 · 高德"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="收起地点列表" onPress={() => setExpanded(false)}><Text style={s.small}>收起 ∧</Text></Pressable>
        </View>
        {searching && <Text style={s.small}>正在查找地点…</Text>}
        {!searching && editing && searched && !candidates.length && <Text style={s.small}>没有找到地点，试试加上城市名称。</Text>}
        {candidates.map((place) => {
          const meters = currentFix.current ? distanceMeters(currentFix.current.origin, place) : null;
          return <Pressable key={place.id} accessibilityRole="button" accessibilityLabel={`从${place.name}出发`} disabled={disabled} onPress={() => select(place, Date.now())} style={{ paddingVertical: 12, borderTopWidth: 1, borderColor: C.border, flexDirection: "row", gap: 10, alignItems: "center" }}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[s.label, value?.origin.id === place.id && { color: C.primary }]}>{place.name}</Text>
              {!!place.address && <Text numberOfLines={1} style={s.small}>{place.address}</Text>}
            </View>
            {value?.origin.id === place.id ? <Feather name="check" size={17} color={C.primary} /> : meters != null && <Text style={s.small}>{meters < 1000 ? `${Math.round(meters / 10) * 10}米` : `${(meters / 1000).toFixed(1)}公里`}</Text>}
          </Pressable>;
        })}
      </View>}
    </View>
  );
}
