import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ update: vi.fn(), eq: vi.fn(), select: vi.fn(), single: vi.fn(), from: vi.fn(), cached: vi.fn(), cache: vi.fn(), invalidate: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { from: mocks.from } }));
vi.mock('../lib/savedPlansCache', () => ({ getStaleSavedPlans: mocks.cached, setSavedPlansCache: mocks.cache }));
vi.mock('../lib/hubCache', () => ({ invalidateHubCache: mocks.invalidate }));
import { updateWeekendPlan } from './progressApi';
import type { WeekendPlan } from './api';
import type { Weekend } from './model';
const plan = { id: 'plan', user_id: 'user', locations: [], weekend: { updatedAt: 'old' }, status: 'active' } as unknown as WeekendPlan;
const next = { updatedAt: 'new', completedPlaceIds: ['one'] } as Weekend;
describe('trip progress persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const chain = { update: mocks.update, eq: mocks.eq, select: mocks.select, single: mocks.single };
    for (const fn of [mocks.from, mocks.update, mocks.eq, mocks.select]) fn.mockReturnValue(chain);
    mocks.cached.mockReturnValue([plan]);
  });
  it('atomically persists progress and status scoped to owner and source version', async () => {
    mocks.single.mockResolvedValue({ data: { ...plan, weekend: next, status: 'completed' }, error: null });
    await updateWeekendPlan(plan, next, 'completed', 'user');
    expect(mocks.update).toHaveBeenCalledWith({ weekend: next, status: 'completed' });
    expect(mocks.eq.mock.calls).toEqual([['id', 'plan'], ['user_id', 'user'], ['weekend->>updatedAt', 'old']]);
    expect(mocks.cache.mock.calls[0][1][0].weekend).toEqual(next);
    expect(mocks.invalidate).toHaveBeenCalledOnce();
  });
  it('does not advance cached progress after a failed write or stale snapshot', async () => {
    mocks.single.mockResolvedValue({ data: null, error: { code: 'PGRST116' } });
    await expect(updateWeekendPlan(plan, next, 'active', 'user')).rejects.toThrow('行程已发生变化');
    expect(mocks.cache).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
    mocks.single.mockResolvedValue({ data: null, error: { message: '网络暂时不可用' } });
    await expect(updateWeekendPlan(plan, next, 'active', 'user')).rejects.toThrow();
    expect(mocks.cache).not.toHaveBeenCalled();
  });
});
