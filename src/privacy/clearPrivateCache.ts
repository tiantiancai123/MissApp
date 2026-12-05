import { clearCoreDiagnostics } from '../lib/coreDiagnostics';
import { clearChatPageCache } from "../lib/chatPageCache";
import { clearWeekendLocationCache } from "../weekend/currentLocation";
import { clearWeekendMessagesCache } from "../lib/weekendRequestsCache";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { clearProfileCache } from "../lib/profileApi";
import { supabase } from "../lib/supabase";
import { clearFootprintsCache } from "../lib/footprintsCache";
import { clearProtectedImages } from '../lib/protectedImages';
import {
  clearLocationCache,
  stopBackgroundLocation,
} from "../lib/locationTask";

/** Preserve consent and authentication; discard personal drafts and location state. */
export async function clearPrivateCache() {
  clearProtectedImages(); clearCoreDiagnostics();
  clearWeekendLocationCache();
  clearChatPageCache(); clearWeekendMessagesCache();
  clearProfileCache(supabase);
  await stopBackgroundLocation();
  await clearLocationCache();
  clearFootprintsCache();
  const keys = await AsyncStorage.getAllKeys();
  const privateKeys = keys.filter(
    (key) =>
      key.startsWith("hubCache:v1:") ||
      key.startsWith("@miss/preferences/") ||
      key.startsWith('miss:planner-preferences:') ||
      ["@dwell_state", "@pending_checkins", "@today_plan_locations"].includes(
        key,
      ),
  );
  if (privateKeys.length) await AsyncStorage.multiRemove(privateKeys);
}
