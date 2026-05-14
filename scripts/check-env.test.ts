import { describe, expect, it, vi } from 'vitest';
import { runEnvCheck, validateEnv } from './check-env.mjs';

describe('validateEnv', () => {
  it('returns missing vars when required env is absent', () => {
    const result = validateEnv({});
    expect(result.ok).toBe(false);
    expect(result.missing).toContain('EXPO_PUBLIC_SUPABASE_URL');
    expect(result.missing).toContain('EXPO_PUBLIC_SUPABASE_ANON_KEY');
  });

  it('accepts required EXPO_PUBLIC vars', () => {
    const result = validateEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon',
    });
    expect(result.ok).toBe(true);
    expect(result.missing).toHaveLength(0);
  });

  it('adds warning when production env has no sentry dsn', () => {
    const result = validateEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon',
      EXPO_PUBLIC_APP_ENV: 'production',
    });
    expect(result.ok).toBe(true);
    expect(result.warnings.some((w) => w.includes('SENTRY_DSN'))).toBe(true);
  });

  it('adds warning when production env has no privacy policy url', () => {
    const result = validateEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon',
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_SENTRY_DSN: 'https://dsn@sentry.io/1',
    });
    expect(result.ok).toBe(true);
    expect(result.warnings.some((w) => w.includes('PRIVACY_POLICY'))).toBe(true);
  });
});

describe('runEnvCheck', () => {
  it('returns 1 and prints errors when required vars missing', () => {
    const io = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const code = runEnvCheck({}, io);
    expect(code).toBe(1);
    expect(io.error).toHaveBeenCalled();
  });

  it('returns 0 and warns when legacy vars are present', () => {
    const io = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const code = runEnvCheck(
      {
        EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon',
        SUPABASE_URL: 'legacy',
      },
      io,
    );
    expect(code).toBe(0);
    expect(io.warn).toHaveBeenCalled();
    expect(io.log).toHaveBeenCalledWith('Environment check passed.');
  });

  it('warns when traces sample rate is out of range', () => {
    const io = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const code = runEnvCheck(
      {
        EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon',
        EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: '2.5',
      },
      io,
    );
    expect(code).toBe(0);
    expect(io.warn).toHaveBeenCalledWith(
      expect.stringContaining('EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE'),
    );
  });
});
