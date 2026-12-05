import { describe, expect, it, vi } from 'vitest';

const { upsertMock, fromMock } = vi.hoisted(() => {
  const upsert = vi.fn();
  const from = vi.fn(() => ({ upsert }));
  return { upsertMock: upsert, fromMock: from };
});

vi.mock('./supabase', () => ({
  supabase: {
    from: fromMock,
  },
}));

import { ensureProfile, mapLoginError, mapRegisterError } from './authErrors';

describe('mapLoginError', () => {
  it('maps invalid credentials to friendly message', () => {
    const out = mapLoginError({ message: 'Invalid login credentials', code: 'invalid_credentials' });
    expect(out.title).toBe('登录失败');
    expect(out.message).toContain('密码不正确');
  });

  it('falls back to raw message when unknown', () => {
    const out = mapLoginError({ message: 'some unknown error' });
    expect(out.message).toBe('some unknown error');
  });
});

describe('mapRegisterError', () => {
  it('maps already registered message', () => {
    const out = mapRegisterError({ message: 'User already registered', code: 'user_already_exists' });
    expect(out.title).toBe('注册失败');
    expect(out.message).toContain('已注册');
  });
});

describe('ensureProfile', () => {
  it('creates a profile without overwriting an existing nickname', async () => {
    upsertMock.mockResolvedValueOnce({ error: null });
    const result = await ensureProfile('u-1', 'alice');

    expect(fromMock).toHaveBeenCalledWith('profiles');
    expect(upsertMock).toHaveBeenCalledWith([{ id: 'u-1', user_name: 'alice' }], { onConflict: 'id', ignoreDuplicates: true });
    expect(result.error).toBeNull();
  });
});
