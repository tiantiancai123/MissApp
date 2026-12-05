import {
  type Place,
  type Preferences,
  type Weekend,
  type Leg,
  validatePreferences,
  routeTransport,
} from "./model";

type Kind = NonNullable<Place["kind"]>;
const DETAILS: Record<
  Kind,
  { title: string; minutes: number; allowance: number }
> = {
  food: { title: "找家小店，好好吃一顿", minutes: 45, allowance: 45 },
  cafe: { title: "喝杯喜欢的，坐着发会儿呆", minutes: 40, allowance: 30 },
  walk: { title: "随意走走，拍一片树叶或一束光", minutes: 35, allowance: 0 },
  culture: { title: "看看展览或翻几页书", minutes: 60, allowance: 40 },
  play: { title: "留点时间，玩一个喜欢的项目", minutes: 60, allowance: 80 },
  craft: { title: "慢慢做一件属于自己的小作品", minutes: 75, allowance: 100 },
};
export function distanceMeters(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function estimateLeg(from: Place, to: Place, p: Preferences): Leg {
  const distance = distanceMeters(from, to);
  // Planning allowance only. Road topology, timetables and actual fare are delegated to Amap.
  const mode = routeTransport(p.transport);
  const speed = { walk: 65, bike: 180, transit: 280, drive: 380 }[mode];
  const overhead = p.transport === "taxi" ? 10 : { walk: 3, bike: 5, transit: 15, drive: 12 }[mode];
  const minutes = Math.ceil((distance * 1.5) / speed + overhead);
  return { distance, minutes, cost: null, steps: [] };
}
function suitablePlace(place: Place): boolean {
  const text = place.name + (place.category || "");
  if (/培训|学校|幼儿|夜总会|夜店|酒吧|棋牌|博彩|网吧|殡|旅行社/.test(text))
    return false;
  if (!place.category) return true;
  if (place.kind === "culture")
    return /博物馆|美术馆|画廊|展览馆|书店|图书馆/.test(text);
  if (place.kind === "walk") return /公园|广场|步行街|商业街|绿道/.test(text);
  if (place.kind === "play")
    return /游戏厅|电玩城|游艺|射箭|KTV|卡拉OK|保龄球|溜冰|电影院/i.test(text);
  if (place.kind === "craft")
    return (
      /DIY|手作|手工|陶艺|拼豆|tuft|簇绒/i.test(text) &&
      (!/餐饮服务|糕饼店|冷饮店/.test(text) ||
        /拼豆|陶艺|tuft|簇绒/i.test(place.name))
    );
  return true;
}
function stayDuration(place: Place): number {
  return /电影院/.test(place.category || "")
    ? 120
    : DETAILS[place.kind || "walk"].minutes;
}
function activity(place: Place) {
  const kind = place.kind || "walk";
  const detail = DETAILS[kind];
  let title = detail.title;
  const text = place.name + place.category;
  if (kind === "walk" && /步行街|商业街|商场/.test(text))
    title = "遛遛街，看看橱窗，拍一张喜欢的街景";
  if (kind === "culture")
    title = /书/.test(text) ? "翻几页书，给自己一小段安静" : "慢慢看一场展览";
  if (kind === "play")
    title = /射箭/.test(text)
      ? "试试射箭，专注于眼前这一箭"
      : /KTV|卡拉|唱歌/i.test(text)
        ? "一个人也可以唱得尽兴"
        : /电玩|游戏|游艺/.test(text)
          ? "去电玩城，玩几局喜欢的游戏"
          : "体验一个喜欢的室内娱乐项目";
  if (kind === "play" && /电影院/.test(text))
    title = "留一场电影的时间给自己（场次需确认）";
  const reference =
    place.cost != null && Number.isFinite(place.cost) && place.cost > 0;
  return {
    title,
    budget: reference ? Math.ceil(place.cost!) : detail.allowance,
    priceSource: reference ? ("reference" as const) : ("allowance" as const),
  };
}
export function planLocalRoute(
  p: Preferences,
  variant: number,
  selected: Place[],
): Weekend | null {
  if (validatePreferences(p) || !selected.length || new Set(selected.map(x => x.id)).size !== selected.length || selected.some(x => !x.id || !Number.isFinite(x.lat) || !Number.isFinite(x.lng) || !x.kind || !DETAILS[x.kind] || !suitablePlace(x) || distanceMeters(p.origin, x) > (p.radiusKm || 3) * 1000)) return null;
  const points = [p.origin, ...selected, p.origin];
  const legs = points
    .slice(0, -1)
    .map((from, i) => estimateLeg(from, points[i + 1], p));
  const travel = legs.reduce((sum, l) => sum + l.minutes, 0);
  const stays = selected.map(stayDuration);
  const activities = selected.map(activity);
  const transportBudget =
    p.transport === "walk" || p.transport === "bike"
      ? 0
      : p.transport === "shared_bike"
        ? 10
        : p.transport === "transit"
          ? legs.length * 6
          : p.transport === "taxi"
            ? legs.reduce((sum, l) => sum + Math.max(15, Math.ceil(l.distance / 1000 * 1.5 * 3)), 0)
          : Math.ceil(
              (legs.reduce((sum, l) => sum + l.distance, 0) / 1000) * 1.5 + 20,
            );
  if (
    activities.reduce((sum, a) => sum + a.budget, transportBudget) > p.budget ||
    travel > p.hours * 60 * 0.45 ||
    travel + stays.reduce((a, b) => a + b, 0) + 20 > p.hours * 60
  )
    return null;
  return {
    preferences: p,
    variant,
    places: selected,
    legs,
    stayMinutes: stays,
    activities,
    transportBudget,
    version: 2,
    updatedAt: new Date().toISOString(),
    note: "时间按距离预留，未查询实时路况；实际路线、公交地铁请打开高德。预算含各站消费额度及往返交通预留，不是商家报价。请在高德确认营业、票价及预约。",
  };
}
export type LocalOption = { value: Weekend | null; reason: string };
export function buildLocalOptions(p: Preferences, raw: Place[]): LocalOption[] {
  const invalid = validatePreferences(p);
  if (invalid) throw new Error(invalid);
  const seen = new Set<string>();
  const pool = raw.filter((place) => {
    if (
      !place.id ||
      seen.has(place.id) ||
      !place.kind ||
      !DETAILS[place.kind] ||
      !Number.isFinite(place.lat) ||
      !Number.isFinite(place.lng) ||
      distanceMeters(p.origin, place) > (p.radiusKm || 3) * 1000 ||
      !suitablePlace(place)
    )
      return false;
    seen.add(place.id);
    return true;
  });
  const styles: { anchors: Kind[]; supports: Kind[][] }[] = [
    {
      anchors: ["food", "cafe"],
      supports: [
        ["culture", "play"],
        ["cafe", "walk", "food"],
      ],
    },
    {
      anchors: ["walk"],
      supports: [
        ["cafe", "culture"],
        ["food", "walk"],
      ],
    },
    {
      anchors: ["craft", "play"],
      supports: [
        ["food", "cafe"],
        ["culture", "walk"],
      ],
    },
  ];
  const usedAnchors = new Set<string>();
  return styles.map((style, variant) => {
    const anchors = pool.filter(
      (place) =>
        style.anchors.includes(place.kind!) && !usedAnchors.has(place.id),
    );
    if (variant === 1)
      anchors.sort(
        (a, b) => distanceMeters(p.origin, a) - distanceMeters(p.origin, b),
      );
    let best: Weekend | null = null;
    let bestScore = -Infinity;
    for (const [rank, anchor] of anchors.slice(0, 16).entries()) {
      let route = planLocalRoute(p, variant, [anchor]);
      if (!route) continue;
      for (const group of style.supports.slice(0, p.hours <= 2 ? 1 : 2)) {
        const current: Weekend = route;
        const last = current.places[current.places.length - 1];
        const candidates = pool
          .filter(
            (place) =>
              group.includes(place.kind!) &&
              !current.places.some(
                (x) => x.id === place.id || x.kind === place.kind,
              ),
          )
          .sort((a, b) => distanceMeters(last, a) - distanceMeters(last, b));
        for (const candidate of candidates) {
          const added = planLocalRoute(p, variant, [
            ...current.places,
            candidate,
          ]);
          if (added) {
            route = added;
            break;
          }
        }
      }
      const score =
        route.places.length * 1000 -
        route.legs.reduce((n, l) => n + l.minutes, 0) -
        rank * (variant === 0 ? 6 : 1);
      if (score > bestScore) {
        best = route;
        bestScore = score;
      }
    }
    if (best) usedAnchors.add(best.places[0].id);
    return {
      value: best,
      reason: best
        ? ""
        : variant === 2
          ? "这个范围内暂未找到符合时间和预算的手作或娱乐地点，可扩大范围或增加预算。"
          : "附近暂无符合时间和预算的这类组合，可以扩大范围、增加时间或调整出行方式。",
    };
  });
}
