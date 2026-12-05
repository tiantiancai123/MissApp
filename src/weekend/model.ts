export type Transport = "walk" | "bike" | "shared_bike" | "transit" | "taxi" | "drive";
export const TRANSPORT_LABELS: Record<Transport, string> = {
  walk: "步行",
  bike: "自行车",
  shared_bike: "共享单车",
  transit: "公共交通",
  taxi: "打车",
  drive: "自驾",
};
export const TRANSPORT_HINTS: Record<Transport, string> = {
  walk: "慢慢走，沿路看看",
  bike: "骑自己的自行车出发",
  shared_bike: "预留租车费用，骑行路线见高德",
  transit: "公交、地铁组合出行",
  taxi: "预留车费，叫车需自行下单",
  drive: "预留油费与停车费用",
};
export function routeTransport(mode: Transport): "walk" | "bike" | "transit" | "drive" {
  return mode === "shared_bike" ? "bike" : mode === "taxi" ? "drive" : mode;
}
export type Place = {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  rating?: number | null;
  cost?: number | null;
  category?: string;
  kind?: "food" | "cafe" | "walk" | "culture" | "play" | "craft";
  solo?: 'verified' | 'unknown' | 'group';
  environment?: 'indoor' | 'outdoor' | 'unknown';
  reservation?: 'required' | 'not-required' | 'unknown';
  verifiedAt?: string;
};
export type Preferences = {
  city: string;
  date: string;
  start: string;
  hours: number;
  budget: number;
  transport: Transport;
  origin: Place;
  interests: string;
  radiusKm?: number;
  indoorOnly?: boolean;
};
export type TransitStep = {
  instruction: string;
  minutes: number;
  line?: string;
  from?: string;
  to?: string;
  direction?: string;
  stops?: number;
  entrance?: string;
  exit?: string;
};
export type Leg = {
  minutes: number;
  distance: number;
  cost: number | null;
  steps: TransitStep[];
};
export type Weekend = {
  preferences: Preferences;
  variant: number;
  places: Place[];
  legs: Leg[];
  stayMinutes: number[];
  updatedAt: string;
  note: string;
  version?: 2;
  activities?: {
    title: string;
    budget: number;
    priceSource: "reference" | "allowance";
  }[];
  transportBudget?: number;
  /** 用户主动标记完成的站点；与真实定位打卡分开，避免制造相遇数据。 */
  completedPlaceIds?: string[];
  skippedPlaceIds?: string[];
  endReason?: 'all-visited' | 'user-ended' | 'all-resolved';
  endedAt?: string;
  /** 首次采用的方案保留供回看；已走过地点不因中途调整被改写。 */
  original?: { preferences: Preferences; places: Place[]; stayMinutes: number[] };
  continuation?: Weekend;
  /** 用户自行填写的剩余条件，不把历史预算预留当作真实消费。 */
  extraStayMinutes?: Record<string, number>;
};
export const VARIANTS = ["热门轻打卡", "慵懒 City Walk", "一个人的新体验"];
export const TITLES = [
  "附近好店，轻轻打个卡",
  "遛遛街，让时间慢下来",
  "给自己一点新鲜体验",
];
export function dateAfter(day: number, today = new Date()): string {
  const d = new Date(today);
  d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function validDate(value: string): boolean {
  const d = new Date(`${value}T12:00:00`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(d.getTime()) &&
    d.getFullYear() === Number(value.slice(0, 4)) &&
    d.getMonth() + 1 === Number(value.slice(5, 7)) &&
    d.getDate() === Number(value.slice(8))
  );
}
export function clockAfter(start: string, minutes: number): string {
  const [h, m] = start.split(":").map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
export function validatePreferences(p: Preferences): string | null {
  if (!validDate(p.date)) return "请填写有效日期，例如 2026-10-24";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.start))
    return "开始时间请使用 HH:mm 格式";
  if (!Number.isFinite(p.hours) || p.hours < 1 || p.hours > 12)
    return "可用时间应为1至12小时";
  const [h, m] = p.start.split(":").map(Number);
  if (h * 60 + m + p.hours * 60 >= 1440)
    return "首版支持当天往返，请调整开始时间";
  if (!Number.isFinite(p.budget) || p.budget < 0 || p.budget > 10000)
    return "请填写0至10000元预算";
  if (
    !p.origin?.id ||
    !Number.isFinite(p.origin.lat) ||
    !Number.isFinite(p.origin.lng)
  )
    return "请定位当前出发地点";
  if (p.radiusKm != null && (!Number.isFinite(p.radiusKm) || p.radiusKm < 0.5 || p.radiusKm > 10))
    return "附近范围请输入0.5至10公里";
  return null;
}
export function allocateStays(
  hours: number,
  legs: Leg[],
  count: number,
): number[] | null {
  const available = Math.floor(
    hours * 60 - legs.reduce((n, l) => n + l.minutes, 0) - 20,
  ); // 保留20分钟缓冲
  if (count < 1 || available < count * 30) return null;
  return Array.from({ length: count }, () => Math.floor(available / count));
}
