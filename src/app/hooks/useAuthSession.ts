import { clearProtectedImages } from '../../lib/protectedImages';
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { setMonitoringUser } from '../../lib/monitoring';

/**
 * Supabase Session + 同步到 Sentry user（无副作用于业务状态之外）。
 */
export function useAuthSession() {
  const lastUser = useRef<string | null>(null);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [sessionResolved, setSessionResolved] = useState(false);
  const isAuthed = useMemo(() => Boolean(authUserId), [authUserId]);

  useEffect(() => {
    setMonitoringUser(authUserId ? { id: authUserId, email: userEmail } : null);
  }, [authUserId, userEmail]);

  useEffect(() => {
    let mounted = true;
    const applySession = (session: { user: { id: string; email?: string | null } } | null) => {
      if (!mounted) return;
      const nextUser = session?.user?.id ?? null;
      if (lastUser.current !== nextUser) { clearProtectedImages(); lastUser.current = nextUser; }
      setAuthUserId(nextUser);
      setUserEmail(session?.user?.email ?? null);
      setSessionResolved(true);
    };
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        applySession(null);
        return;
      }
      applySession(data.session);
    }).catch(() => { if (mounted) { applySession(null); } });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return { authUserId, userEmail, isAuthed, sessionResolved };
}
