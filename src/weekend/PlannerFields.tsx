import React, { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { Text } from '../components/Paper';
import { C } from '../lib/theme';
import { DropdownField } from './DropdownField';
import { INTEREST_OPTIONS, interestSummary, type Interest } from './plannerPreferences';
import { Button, Field, s } from './ui';

const CITIES = '北京 上海 广州 深圳 杭州 苏州 南京 宁波 成都 重庆 武汉 西安 天津 长沙 郑州 青岛 济南 厦门 福州 泉州 合肥 昆明 贵阳 南宁 海口 三亚 珠海 佛山 东莞 惠州 中山 无锡 常州 南通 扬州 镇江 徐州 温州 嘉兴 绍兴 金华 湖州 台州 丽水 舟山 南昌 南阳 洛阳 开封 太原 石家庄 保定 秦皇岛 大连 沈阳 长春 哈尔滨 呼和浩特 银川 兰州 西宁 乌鲁木齐 拉萨 大理 丽江 桂林 柳州 烟台 威海 潍坊 泰安 日照 淄博 济宁 临沂 汕头 潮州 肇庆 江门 湛江 绵阳 德阳 乐山 宜宾 宜昌 襄阳 荆州 黄山 芜湖 蚌埠 九江 景德镇 赣州 上饶 漳州 莆田 龙岩 南平 香港 澳门 台北'.split(' ');
export function CityField({ value, onChange, disabled, onOpenChange }: { value: string; onChange: (city: string) => void; disabled?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [query, setQuery] = useState('');
  const cities = [...new Set([value, ...CITIES].filter(Boolean))].filter(c => c.includes(query.trim().replace(/市$/, '')));
  return <DropdownField label="出发城市" value={value || '选择城市，或使用当前位置'} disabled={disabled} onOpenChange={open => { setQuery(''); onOpenChange?.(open); }}>{close => <>
    <TextInput accessibilityLabel="搜索城市" placeholder="搜索城市" placeholderTextColor={C.placeholder} value={query} onChangeText={setQuery} style={s.input} maxLength={20} />
    {cities.map(city => <Pressable key={city} accessibilityRole="radio" accessibilityLabel={city} accessibilityState={{ checked: value === city }} onPress={() => { onChange(city); close(); }} style={[s.row, { minHeight: 44, paddingHorizontal: 10, backgroundColor: value === city ? C.primaryBg : 'transparent' }]}><Text>{city}</Text>{value === city && <Feather name="check" size={17} color={C.primary} />}</Pressable>)}
    {!cities.length && /^[\u4e00-\u9fa5]{2,12}市?$/.test(query.trim()) && <Button secondary title={`使用「${query.trim()}」搜索地点`} onPress={() => { onChange(query.trim().replace(/市$/, '')); close(); }} />}
    {!cities.length && !/^[\u4e00-\u9fa5]{2,12}市?$/.test(query.trim()) && <Text style={s.small}>请输入中文城市名称。</Text>}
  </>}</DropdownField>;
}
export function InterestField({ value, onChange, disabled, onOpenChange }: { value: Interest[]; onChange: (items: Interest[]) => void; disabled?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [draft, setDraft] = useState(value);
  return <DropdownField label="游玩偏好" value={interestSummary(value)} disabled={disabled} onOpenChange={open => { if (open) setDraft(value); onOpenChange?.(open); }}>{close => <>
    <Text style={s.small}>可多选</Text>
    {INTEREST_OPTIONS.map(option => <Pressable key={option.id} accessibilityRole="checkbox" accessibilityLabel={option.label} accessibilityState={{ checked: draft.includes(option.id) }} onPress={() => setDraft(old => old.includes(option.id) ? old.filter(x => x !== option.id) : [...old, option.id])} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8 }}><Feather name={draft.includes(option.id) ? 'check-square' : 'square'} size={20} color={draft.includes(option.id) ? C.primary : C.muted} /><Text>{option.label}</Text></Pressable>)}
    <View style={s.row}><Text style={s.small}>已选 {draft.length} 项</Text><Button title="确定" disabled={!draft.length} onPress={() => { onChange(draft); close(); }} /></View>
  </>}</DropdownField>;
}
export function QuickNumberField({ label, value, onChange, options, unit, disabled }: { label: string; value: string; onChange: (value: string) => void; options: { label: string; value: string }[]; unit: string; disabled?: boolean }) {
  const [custom, setCustom] = useState(false);
  const isCustom = custom || !options.some(x => x.value === value);
  return <View style={{ gap: 6 }}><Text style={s.label}>{label}</Text><View style={{ flexDirection: 'row', gap: 6 }}>
    {options.map(option => <Pressable key={option.value} accessibilityRole="button" accessibilityLabel={`${label} ${option.label}`} accessibilityState={{ selected: !isCustom && value === option.value }} disabled={disabled} onPress={() => { setCustom(false); onChange(option.value); }} style={[s.chip, { flex: 1, alignItems: 'center', paddingHorizontal: 4, paddingVertical: 10 }, !isCustom && value === option.value && { backgroundColor: C.primary }]}><Text style={{ color: !isCustom && value === option.value ? '#fff' : C.text, fontSize: 13 }}>{option.label}</Text></Pressable>)}
    <Pressable accessibilityRole="button" accessibilityLabel={`自定义${label}`} disabled={disabled} onPress={() => setCustom(!custom)} style={[s.chip, { flex: 1, paddingHorizontal: 4, alignItems: 'center', paddingVertical: 10 }, isCustom && { backgroundColor: C.primary }]}><Text style={{ color: isCustom ? '#fff' : C.text, fontSize: 13 }}>自定义</Text></Pressable>
  </View>{isCustom && <Field label={`${label}（${unit}）`} value={value} onChange={onChange} numeric disabled={disabled} />}</View>;
}
