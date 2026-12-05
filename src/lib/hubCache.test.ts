import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  plan: vi.fn(), checkins: vi.fn(), visits: vi.fn(), unread: vi.fn(),
  get: vi.fn(), set: vi.fn(), remove: vi.fn(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: mocks.get, setItem: mocks.set, removeItem: mocks.remove } }));
vi.mock('./supabase', () => ({ supabase: {} }));
vi.mock('./plansApi', () => ({ loadTodayPlan: mocks.plan }));
vi.mock('./checkinApi', () => ({ loadTodayCheckins: mocks.checkins, loadCheckinsCountSince: mocks.visits }));
vi.mock('./matchApi', () => ({ loadTotalUnread: mocks.unread }));
vi.mock('./monitoring', () => ({ captureException: vi.fn() }));
import { clearHubCache, getHubCache, hydrateHubCacheFromStorage, prewarmHub, invalidateHubCache } from './hubCache';

describe('首页缓存性能与一致性', () => {
  beforeEach(() => {
    mocks.remove.mockResolvedValue(undefined);
    clearHubCache();
    vi.clearAllMocks();
    mocks.set.mockResolvedValue(undefined);
    mocks.get.mockResolvedValue(null);
    mocks.plan.mockResolvedValue({ plan: null, error: null });
    mocks.checkins.mockResolvedValue({ checkins: [], error: null });
    mocks.visits.mockResolvedValue({ count: 2, error: null });
    mocks.unread.mockResolvedValue(0);
  });
  it('并发首屏刷新只发一组请求，30 秒内重新进入复用结果', async () => {
    await Promise.all([prewarmHub('u'), prewarmHub('u'), prewarmHub('u')]);
    await prewarmHub('u');
    expect(mocks.plan).toHaveBeenCalledTimes(1);
    expect(mocks.checkins).toHaveBeenCalledTimes(1);
  });
  it('编辑计划后即使缓存仍在有效期也重新请求', async () => {
    await prewarmHub('u');
    invalidateHubCache();
    await prewarmHub('u');
    expect(mocks.plan).toHaveBeenCalledTimes(2);
  });
  it('用户主动刷新仍访问服务端', async () => {
    await prewarmHub('u');
    await prewarmHub('u', { force: true });
    expect(mocks.plan).toHaveBeenCalledTimes(2);
  });
  it('退出后迟到的请求不会恢复旧账号缓存', async () => {
    let finish!: (result: unknown) => void;
    mocks.plan.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const request = prewarmHub('u');
    clearHubCache();
    finish({ plan: null, error: null });
    await request;
    expect(getHubCache('u')).toBeNull();
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it('较旧的磁盘快照不会覆盖已经返回的网络结果', async () => {
    await prewarmHub('u');
    const fresh = getHubCache('u')!;
    mocks.get.mockResolvedValue(JSON.stringify({ ...fresh, monthlyVisits: 0, loadedAt: fresh.loadedAt - 1000 }));
    await hydrateHubCacheFromStorage('u');
    expect(getHubCache('u')?.monthlyVisits).toBe(2);
  });
});
