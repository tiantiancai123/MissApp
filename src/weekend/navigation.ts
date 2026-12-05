import { Linking, Platform } from "react-native";
import type { Place, Transport } from "./model";
import { routeTransport } from "./model";
export function mapUrls(place: Place | undefined, os: string) {
  const query = place ? `&poiname=${encodeURIComponent(place.name)}&lat=${place.lat}&lon=${place.lng}&dev=0` : '';
  return {
    native: `${os === 'ios' ? 'iosamap' : 'androidamap'}://${!place && os !== 'ios' ? 'rootmap' : 'viewMap'}?sourceApplication=Miss${query}`,
    web: place ? `https://uri.amap.com/marker?position=${place.lng},${place.lat}&name=${encodeURIComponent(place.name)}&coordinate=gaode&callnative=1` : 'https://www.amap.com/',
  };
}
/** 定位图标只打开地图标注；不把外部 App 的选点冒充为已同步的出发点。 */
export async function openMap(place?: Place) {
  const urls = mapUrls(place, Platform.OS);
  if (Platform.OS !== 'web') {
    try { await Linking.openURL(urls.native); return; } catch { /* 未安装时打开高德网页。 */ }
  }
  await Linking.openURL(urls.web);
}
export function navigationUrls(place: Place, transport: Transport, os: string) {
  const routeMode = routeTransport(transport);
  const type = { drive: 0, transit: 1, walk: 2, bike: 3 }[routeMode];
  const native = `${os === "ios" ? "iosamap://path" : "amapuri://route/plan/"}?sourceApplication=Miss&dlat=${place.lat}&dlon=${place.lng}&dname=${encodeURIComponent(place.name)}&dev=0&t=${type}`;
  const mode = { drive: "car", transit: "bus", walk: "walk", bike: "ride" }[
    routeMode
  ];
  const web = `https://uri.amap.com/navigation?to=${place.lng},${place.lat},${encodeURIComponent(place.name)}&mode=${mode}&coordinate=gaode&callnative=1`;
  return { native, web };
}
export async function openNavigation(
  place: Place,
  transport: Transport = "walk",
) {
  const urls = navigationUrls(place, transport, Platform.OS);
  if (Platform.OS !== "web") {
    try {
      await Linking.openURL(urls.native);
      return;
    } catch {
      /* Amap not installed: use its official web route. */
    }
  }
  await Linking.openURL(urls.web);
}
