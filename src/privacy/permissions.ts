import { Alert, Platform } from "react-native";
import * as Location from "expo-location";
import * as ImagePicker from "expo-image-picker";
export function explainPermission(
  title: string,
  message: string,
): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: "暂不允许", style: "cancel", onPress: () => resolve(false) },
        { text: "继续", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}
export async function requestLocationPermission() {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return current;
  const ok = await explainPermission(
    "使用前台位置",
    "用于查找起点、附近地点与打卡。经你选择的位置会交给高德查询，不开启后台定位；拒绝后可手动选择出发地点，或查看已有行程。",
  );
  return ok ? Location.requestForegroundPermissionsAsync() : current;
}
export async function requestPhotoPermission() {
  // Android ACTION_GET_CONTENT grants access only to the chosen files; no library permission is needed.
  if (Platform.OS === "android" || Platform.OS === "web")
    return {
      granted: true,
      status: "granted" as const,
      canAskAgain: false,
      expires: "never" as const,
    };

  const current = await ImagePicker.getMediaLibraryPermissionsAsync();
  if (current.granted) return current;
  const ok = await explainPermission(
    "选择照片",
    "用于头像或你主动发布的图片。只上传你确认选择的照片；拒绝不影响规划和聊天。",
  );
  return ok ? ImagePicker.requestMediaLibraryPermissionsAsync() : current;
}
