import { useEffect, useState } from 'react';
import { hydrateHubCacheFromStorage, prewarmHub } from '../../lib/hubCache';
import { prewarmMatches } from '../../lib/matchesCache';
import { setupKeepAlive, teardownKeepAlive } from '../../lib/keepAlive';

/**
 * 登录后 Hub 缓存恢复 + 后台预热；与 Edge Function 保活生命周期绑定在用户 id 上。
 */
export function useHubHydration(authUserId: string | null): boolean {
  const [hubHydrated, setHubHydrated] = useState(false);

  useEffect(() => {
    if (!authUserId) {
      setHubHydrated(false);
      return;
    }
    setHubHydrated(true);
    hydrateHubCacheFromStorage(authUserId)
      .then(() => prewarmHub(authUserId))
      .catch(() => {});
    prewarmMatches(authUserId).catch(() => {});
    setupKeepAlive();
    return () => {
      teardownKeepAlive();
    };
  }, [authUserId]);

  return hubHydrated;
}
