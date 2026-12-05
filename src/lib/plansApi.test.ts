import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  addLocationToPlan,
  deleteSavedPlan,
  loadMyPlans,
  loadPlanById,
  loadTodayPlan,
  removeLocationFromPlan,
  savePlan,
} from './plansApi';

const planRow = {
  id: 'p1',
  user_id: 'u-1',
  title: 'P1',
  plan_date: '2026-05-01',
  steps: [],
  created_at: 't1',
};

const locationRow = {
  id: 'loc-1',
  plan_id: 'p1',
  name: 'N',
  address: 'A',
  lat: 1,
  lng: 2,
  sort_order: 0,
  amap_poi_id: null,
};

function buildPlansSupabaseMock(opts: {
  saveSingle?: () => Promise<{ data: Record<string, unknown> | null; error: Error | null }>;
  plansOrder?: () => Promise<{ data: unknown[] | null; error: Error | null }>;
  locsOrder?: () => Promise<{ data: unknown[] | null; error: Error | null }>;
}) {
  const saveSingle = vi.fn(opts.saveSingle ?? (() => Promise.resolve({
    data: {
      id: 'plan-1',
      user_id: 'u-1',
      title: '一日游',
      plan_date: '2026-05-09',
      steps: ['a', 'b'],
      created_at: 't0',
    },
    error: null,
  })));

  const orderPlans = vi.fn(opts.plansOrder ?? (() => Promise.resolve({ data: [{...planRow,locations:[locationRow]}], error: null })));
  const orderLocs = vi.fn(opts.locsOrder ?? (() => Promise.resolve({ data: [locationRow], error: null })));

  const from = vi.fn((table: string) => {
    if (table === 'saved_plans') {
      return {
        insert: vi.fn(() => ({
          select: vi.fn(() => ({
            single: saveSingle,
          })),
        })),
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: orderPlans,
          })),
        })),
      };
    }
    if (table === 'plan_locations') {
      return {
        select: vi.fn(() => ({
          in: vi.fn(() => ({
            order: orderLocs,
          })),
        })),
      };
    }
    return {};
  });

  return { from, saveSingle, orderPlans, orderLocs };
}

function buildSinglePlanSupabaseMock(opts: {
  todayPlan?: { data: Record<string, unknown> | null; error: Error | null };
  planById?: { data: Record<string, unknown> | null; error: Error | null };
  locs?: { data: unknown[] | null; error: Error | null };
}) {
  const maybeSingle = vi.fn(() => Promise.resolve(opts.todayPlan ?? { data: planRow, error: null }));
  const single = vi.fn(() => Promise.resolve(opts.planById ?? { data: planRow, error: null }));
  const locsOrder = vi.fn(() => Promise.resolve(opts.locs ?? { data: [locationRow], error: null }));

  const from = vi.fn((table: string) => {
    if (table === 'saved_plans') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn(() => ({ maybeSingle })),
              })),
            })),
            single,
          })),
        })),
      };
    }
    if (table === 'plan_locations') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: locsOrder,
          })),
        })),
      };
    }
    return {};
  });

  return { from, maybeSingle, single, locsOrder };
}

function buildMutationSupabaseMock(opts: {
  insertSingle?: { data: Record<string, unknown> | null; error: Error | null };
  deleteError?: Error | null;
}) {
  const single = vi.fn(() => Promise.resolve(opts.insertSingle ?? { data: locationRow, error: null }));
  const deleteEq = vi.fn(() => Promise.resolve({ error: opts.deleteError ?? null }));
  const from = vi.fn(() => ({
    insert: vi.fn(() => ({
      select: vi.fn(() => ({ single })),
    })),
    delete: vi.fn(() => ({ eq: deleteEq })),
  }));
  return { from, single, deleteEq };
}

describe('savePlan', () => {
  it('returns plan with empty locations on success', async () => {
    const m = buildPlansSupabaseMock({});
    const supabase = m as unknown as SupabaseClient;

    const { plan, error } = await savePlan(supabase, 'u-1', '一日游', '2026-05-09', ['a', 'b']);

    expect(error).toBeNull();
    expect(plan?.id).toBe('plan-1');
    expect(plan?.locations).toEqual([]);
    expect(m.saveSingle).toHaveBeenCalled();
  });

  it('returns error when insert fails', async () => {
    const err = new Error('db');
    const m = buildPlansSupabaseMock({
      saveSingle: () => Promise.resolve({ data: null, error: err }),
    });
    const supabase = m as unknown as SupabaseClient;

    const { plan, error } = await savePlan(supabase, 'u-1', 'x', '2026-05-09', []);

    expect(plan).toBeNull();
    expect(error).toBe(err);
  });
});

describe('loadMyPlans', () => {
  it('loads plans and their locations in one request', async () => {
    const m = buildPlansSupabaseMock({});
    const supabase = m as unknown as SupabaseClient;

    const { plans, error } = await loadMyPlans(supabase, 'u-1');

    expect(error).toBeNull();
    expect(plans).toHaveLength(1);
    expect(plans[0].locations).toHaveLength(1);
    expect(plans[0].locations[0].name).toBe('N');
    expect(m.orderPlans).toHaveBeenCalled();
    expect(m.orderLocs).not.toHaveBeenCalled();
  });

  it('returns empty list when no plans', async () => {
    const m = buildPlansSupabaseMock({
      plansOrder: () => Promise.resolve({ data: [], error: null }),
    });
    const supabase = m as unknown as SupabaseClient;

    const { plans, error } = await loadMyPlans(supabase, 'u-1');

    expect(error).toBeNull();
    expect(plans).toEqual([]);
  });
});

describe('loadTodayPlan', () => {
  it('returns locations query error', async () => {
    const err = new Error('locations failed');
    const m = buildSinglePlanSupabaseMock({ locs: { data: null, error: err } });
    const supabase = m as unknown as SupabaseClient;

    const { plan, error } = await loadTodayPlan(supabase, 'u-1', '2026-05-01');

    expect(plan).toBeNull();
    expect(error).toBe(err);
  });
});

describe('loadPlanById', () => {
  it('returns locations query error', async () => {
    const err = new Error('locations failed');
    const m = buildSinglePlanSupabaseMock({ locs: { data: null, error: err } });
    const supabase = m as unknown as SupabaseClient;

    const { plan, error } = await loadPlanById(supabase, 'p1');

    expect(plan).toBeNull();
    expect(error).toBe(err);
  });
});

describe('plan mutations', () => {
  it('returns error when adding a location fails', async () => {
    const err = new Error('insert failed');
    const m = buildMutationSupabaseMock({ insertSingle: { data: null, error: err } });
    const supabase = m as unknown as SupabaseClient;

    const { location, error } = await addLocationToPlan(supabase, 'p1', {
      name: 'N',
      address: 'A',
      lat: 1,
      lng: 2,
      sort_order: 0,
    });

    expect(location).toBeNull();
    expect(error).toBe(err);
  });

  it('returns error when removing a location fails', async () => {
    const err = new Error('delete failed');
    const m = buildMutationSupabaseMock({ deleteError: err });
    const supabase = m as unknown as SupabaseClient;

    const { error } = await removeLocationFromPlan(supabase, 'loc-1');

    expect(error).toBe(err);
  });

  it('returns error when deleting a plan fails', async () => {
    const err = new Error('delete failed');
    const m = buildMutationSupabaseMock({ deleteError: err });
    const supabase = m as unknown as SupabaseClient;

    const { error } = await deleteSavedPlan(supabase, 'p1');

    expect(error).toBe(err);
  });
});
