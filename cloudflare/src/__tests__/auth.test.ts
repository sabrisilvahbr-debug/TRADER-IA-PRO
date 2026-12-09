import { describe, expect, it } from 'vitest';
import { authGate, sessionToken } from '../auth';

const PW = 'senha-de-teste-123';
const req = (path: string, init?: RequestInit & { cookie?: string }) =>
  new Request(`https://trade.example${path}`, { ...init, headers: { ...(init?.cookie ? { cookie: init.cookie } : {}), ...(init?.headers ?? {}) } });
const post = (password: string, ip = '1.1.1.1') =>
  req('/login', { method: 'POST', body: new URLSearchParams({ password }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip } });

describe('authGate (Cloudflare)', () => {
  it('redirects pages to login and refuses the websocket without a session', async () => {
    const page = await authGate(req('/'), PW);
    expect(page?.status).toBe(302);
    expect(page?.headers.get('location')).toBe('/login');
    expect((await authGate(req('/office'), PW))?.status).toBe(401);
  });

  it('serves the login form', async () => {
    const r = await authGate(req('/login'), PW);
    expect(r?.status).toBe(200);
    expect(await r?.text()).toContain('Senha de acesso');
  });

  it('rejects a wrong password and accepts the right one with a secure session cookie', async () => {
    expect((await authGate(post('errada'), PW))?.status).toBe(401);
    const ok = await authGate(post(PW, '2.2.2.2'), PW);
    expect(ok?.status).toBe(302);
    const setCookie = ok!.headers.get('set-cookie')!;
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    const cookie = setCookie.split(';')[0]!;
    expect(await authGate(req('/', { cookie }), PW)).toBeNull();
    expect(await authGate(req('/office', { cookie }), PW)).toBeNull();
  });

  it('matches the session token of the computer version', async () => {
    const { createHmac, createHash } = await import('node:crypto');
    const node = createHmac('sha256', createHash('sha256').update(`tap-office:${PW}`).digest()).update('session-v1').digest('hex');
    expect(await sessionToken(PW)).toBe(node);
  });

  it('blocks repeated wrong attempts from the same address', async () => {
    for (let i = 0; i < 10; i++) await authGate(post(`errada-${i}`, '9.9.9.9'), PW);
    expect((await authGate(post(PW, '9.9.9.9'), PW))?.status).toBe(429);
  });
});
