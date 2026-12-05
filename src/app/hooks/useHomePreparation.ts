import { useEffect } from 'react';
import { AppState, InteractionManager } from 'react-native';
import { Asset } from 'expo-asset';
import Feather from '@expo/vector-icons/Feather';
import * as Location from 'expo-location';
import { setupKeepAlive, teardownKeepAlive } from '../../lib/keepAlive';
import { warmFootprints } from '../../lib/warmFootprints';
import { supabase } from '../../lib/supabase';
import { newsPhoto, paperTexture } from '../../components/Paper';
import { clearWeekendLocationCache, currentWeekendLocation } from '../../weekend/currentLocation';
import { loadProfile } from '../../lib/profileApi';
import { prewarmMatches } from '../../lib/matchesCache';
import { warmRecentChats } from '../../lib/warmChatPage';
import { warmWeekendRequests } from '../../lib/weekendRequestsCache';
import { warmHomeInBackground } from '../warmHome';

/** Local artwork loads alongside session restoration; no network job blocks the home. */
export function useHomePreparation(authUserId: string | null): void {
  useEffect(() => {
    void Promise.allSettled([Asset.loadAsync([paperTexture, newsPhoto]), Feather.loadFont()]);
  }, []);

  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    const isActive = () => !cancelled && AppState.currentState !== 'background';
    let background: ReturnType<typeof InteractionManager.runAfterInteractions> | undefined;
    const frame = requestAnimationFrame(() => {
      background = InteractionManager.runAfterInteractions(() => {
        void warmHomeInBackground([
          async () => {
            // Never open a permission prompt during startup. Explicit location keeps its explanation.
            const permission = await Location.getForegroundPermissionsAsync();
            if (!isActive()) return;
            if (!permission.granted) { clearWeekendLocationCache(); return; }
            await currentWeekendLocation();
          },
          () => warmFootprints(supabase, authUserId, 'mine'),
          () => loadProfile(supabase, authUserId),
          async () => {
            await Promise.allSettled([
              warmWeekendRequests(supabase, authUserId),
              prewarmMatches(authUserId).then(async (data) => {
                if (isActive() && data) await warmRecentChats(supabase, authUserId, data.matches);
              }),
            ]);
          },
          async () => { if (isActive()) setupKeepAlive(); },
        ], isActive);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      background?.cancel();
      teardownKeepAlive();
    };
  }, [authUserId]);
}
