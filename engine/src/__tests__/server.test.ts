import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { OfficeMessage } from '../../../frontend/src/office3d/realtime/contract';
import { startOfficeServer, type OfficeServer } from '../server/officeServer';

const SNAP: OfficeMessage = {
  type: 'snapshot',
  ts: '2026-12-09T12:00:00.000Z',
  payload: { mode: 'PAPER', system: { status: 'RUNNING' }, agents: [] },
};

let server: OfficeServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

const start = async (password: string | null) => {
  server = await startOfficeServer({ host: '127.0.0.1', port: 0, staticDir: '/nao/existe', password, snapshot: () => SNAP });
  return `http://127.0.0.1:${server.port}`;
};

function wsFirstMessage(url: string, cookie?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, cookie ? { headers: { cookie } } : undefined);
    ws.on('message', (d) => {
      resolve(String(d));
      ws.close();
    });
    ws.on('error', reject);
    ws.on('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
  });
}

const login = (base: string, password: string) =>
  fetch(`${base}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ password }).toString(),
  });

describe('office server', () => {
  it('without a password, serves the page and the snapshot directly', async () => {
    const base = await start(null);
    expect((await fetch(base)).status).toBe(200);
    expect(JSON.parse(await wsFirstMessage(`${base.replace('http', 'ws')}/office`)).type).toBe('snapshot');
  });

  it('with a password, redirects to login and refuses the websocket', async () => {
    const base = await start('senha-de-teste-123');
    const res = await fetch(base, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
    await expect(wsFirstMessage(`${base.replace('http', 'ws')}/office`)).rejects.toThrow('401');
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });

  it('rejects a wrong password and accepts the right one with a session cookie', async () => {
    const base = await start('senha-de-teste-123');
    expect((await login(base, 'errada')).status).toBe(401);
    const ok = await login(base, 'senha-de-teste-123');
    expect(ok.status).toBe(302);
    const cookie = ok.headers.get('set-cookie')!.split(';')[0]!;
    expect(cookie).toMatch(/^tap_session=/);
    expect((await fetch(base, { headers: { cookie }, redirect: 'manual' })).status).toBe(200);
    expect(JSON.parse(await wsFirstMessage(`${base.replace('http', 'ws')}/office`, cookie)).type).toBe('snapshot');
  });

  it('blocks repeated wrong attempts', async () => {
    const base = await start('senha-de-teste-123');
    for (let i = 0; i < 10; i++) await login(base, `errada-${i}`);
    expect((await login(base, 'senha-de-teste-123')).status).toBe(429);
  });

  it('does not serve files outside the office folder', async () => {
    const base = await start(null);
    const res = await fetch(`${base}/..%2f..%2fpackage.json`);
    expect(await res.text()).not.toContain('"name"');
  });
});
