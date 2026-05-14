import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { warmupLocation } from '../../lib/locationTask';
import { setMonitoringUser } from '../../lib/monitoring';

/**
 * Supabase Session + 同步到 Sentry user（无副作用于业务状态之外）。
 */
export function useAuthSession() {
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const isAuthed = useMemo(() => Boolean(authUserId), [authUserId]);

  useEffect(() => {
    setMonitoringUser(authUserId ? { id: authUserId, email: userEmail } : null);
  }, [authUserId, userEmail]);

  useEffect(() => {
    let mounted = true;
    const applySession = (session: { user: { id: string; email?: string | null } } | null) => {
      setAuthUserId(session?.user?.id ?? null);
      setUserEmail(session?.user?.email ?? null);
    };
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        applySession(null);
        return;
      }
      applySession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session);
    });
    void warmupLocation();
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return { authUserId, userEmail, isAuthed };
}
