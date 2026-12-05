import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../../supabaseConfig';
import { createTimedFetch } from './network';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { fetch: createTimedFetch(fetch) },
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Example helpers
export async function createDemoUser(name: string) {
  const { data, error } = await supabase
    .from('users')
    .insert([{ anon_name: name }])
    .select('*')
    .single();
  return { data, error };
}

export async function createCheckin(
  user_id: string,
  place_id: string,
  checkin_at = new Date().toISOString(),
  duration_minutes = 90,
) {
  const { data, error } = await supabase
    .from('checkins')
    .insert([{ user_id, place_id, checkin_at, duration_minutes }])
    .select('*')
    .single();
  return { data, error };
}

export async function uploadFootprintMeta(user_id: string, checkin_id: string, storage_path: string) {
  const { data, error } = await supabase
    .from('footprints')
    .insert([
      {
        user_id,
        checkin_id,
        storage_path,
        expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
      },
    ])
    .select('*')
    .single();
  return { data, error };
}
