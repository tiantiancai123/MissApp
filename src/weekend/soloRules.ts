import type { Place } from './model';

// 随性周末优先少折腾；配置值不是营业、票价或路况承诺。
export const SOLO_CONFIG = { maxAnchors: 48, shortTripHours: 2, preferredStops: 2, maxStops: 3, travelFraction: 0.35, pauseMinutes: [15, 30], maxExtraMinutes: 180 };
export function placeEnvironment(place: Place) {
  if (place.environment) return place.environment;
  if (place.kind === 'walk') return 'outdoor';
  if (/书店|图书馆|美术馆|博物馆|咖啡|餐饮|电影院/.test(place.category || '')) return 'indoor';
  return 'unknown';
}
export function soloEligible(place: Place, indoorOnly = false) {
  if (place.solo === 'group') return false;
  if ((place.kind === 'craft' || place.kind === 'play') && place.solo !== 'verified') return false;
  return !indoorOnly || placeEnvironment(place) === 'indoor';
}
export function soloHint(place: Place) {
  if (place.solo === 'verified' && place.verifiedAt) return `单人参与条件已核验 · ${place.verifiedAt}`;
  return place.reservation === 'required' ? '需预约，出发前请确认单人参与与场次。' : '单人参与、营业与预约情况请出发前确认。';
}
