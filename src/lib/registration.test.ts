import { describe, expect, it, vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: {} }));
import { requestRegistration, validateRegistration } from './registration';

function auth(result: unknown) {
  return { signUp: vi.fn().mockResolvedValue(result), signOut: vi.fn().mockResolvedValue({ error: null }) };
}

describe('首次邮箱注册', () => {
  it('拒绝无效邮箱及不符合要求的密码', () => {
    expect(validateRegistration('invalid', 'password123')).toBeTruthy();
    for (const password of ['short1', 'abcdefgh', '12345678']) {
      expect(validateRegistration('a@example.com', password)).toBeTruthy();
    }
    expect(validateRegistration('a@example.com', 'password123')).toBeNull();
  });
  it('发送注册邮件时保存密码，邮箱规范化且不创建登录 session', async () => {
    const client = auth({ data: { user: { identities: [{ id: 'identity' }] }, session: null }, error: null });
    expect(await requestRegistration(client, ' A@Example.com ', 'password123', 'Alice')).toEqual({status: 'verification-required'});
    expect(client.signUp).toHaveBeenCalledWith({ email: 'a@example.com', password: 'password123', options: { data: { user_name: 'Alice' } } });
    expect(client.signOut).not.toHaveBeenCalled();
  });
  it('无效密码不触发创建账号或发送邮件', async () => {
    const client = auth({});
    expect(await requestRegistration(client, 'a@example.com', 'short', 'Alice')).toBeTruthy();
    expect(client.signUp).not.toHaveBeenCalled();
  });
  it('已注册账号提示返回密码登录', async () => {
    const client = auth({ data: { user: { identities: [] }, session: null }, error: null });
    expect(await requestRegistration(client, 'a@example.com', 'password123', 'Alice')).toMatchObject({status:'error', error:expect.stringContaining('已注册')});
  });
  it('服务端允许密码注册时保留成功 session，不误报验证码未启用', async () => {
    const client = auth({ data: { user: { id: 'user' }, session: { access_token: 'test' } }, error: null });
    expect(await requestRegistration(client, 'a@example.com', 'password123', 'Alice')).toEqual({status:'signed-in',userId:'user'});
    expect(client.signOut).not.toHaveBeenCalled();
  });
  it('发送失败时返回错误，允许用户重试', async () => {
    const client = auth({ data: {}, error: { message: 'Email rate limit exceeded' } });
    expect(await requestRegistration(client, 'a@example.com', 'password123', 'Alice')).toBeTruthy();
  });
});
