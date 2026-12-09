import crypto from 'node:crypto';
import type http from 'node:http';

/**
 * Senha de acesso ao escritório (para quando ele fica num endereço público).
 * Login por formulário → cookie HttpOnly. O cookie vale para a página e para o WebSocket.
 */

const COOKIE = 'tap_session';
const MAX_AGE_S = 30 * 24 * 3600;
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60_000;

export interface Auth {
  required: boolean;
  isAuthorized(req: http.IncomingMessage): boolean;
  /** Trata /login e /logout. Retorna true se respondeu. */
  handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean>;
}

const sha = (s: string) => crypto.createHash('sha256').update(s).digest();

function cookies(req: http.IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function clientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return first || req.socket.remoteAddress || '?';
}

function readBody(req: http.IncomingMessage, limit = 4096): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk.toString('utf8');
      if (data.length > limit) {
        reject(new Error('corpo grande demais'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function page(error?: string): string {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TRADE AI PRO — Entrar</title>
<style>
  *{box-sizing:border-box} body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e2e8f0;font:15px system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}
  form{width:min(340px,90vw);padding:28px;border-radius:14px;background:#0f1828;border:1px solid rgba(59,130,246,.25);box-shadow:0 10px 30px rgba(0,0,0,.4)}
  h1{margin:0 0 4px;font-size:20px;letter-spacing:.02em} h1 span{color:#38bdf8} p{margin:0 0 18px;color:#94a3b8;font-size:13px}
  label{display:block;font-size:13px;color:#cbd5e1;margin-bottom:6px}
  input{width:100%;padding:11px 12px;border-radius:9px;border:1px solid #26354f;background:#0b1220;color:#e2e8f0;font-size:15px}
  input:focus{outline:2px solid #38bdf8;border-color:transparent}
  button{width:100%;margin-top:14px;padding:11px;border:0;border-radius:9px;background:#2563eb;color:#fff;font-weight:700;font-size:15px;cursor:pointer}
  .err{margin:12px 0 0;color:#fca5a5;font-size:13px} .note{margin-top:16px;font-size:12px;color:#64748b}
</style></head>
<body><form method="post" action="/login">
  <h1>TRADE AI <span>PRO</span></h1><p>Escritório 3D · modo PAPER</p>
  <label for="p">Senha de acesso</label>
  <input id="p" name="password" type="password" autocomplete="current-password" autofocus required>
  <button type="submit">Entrar</button>
  ${error ? `<p class="err">${error}</p>` : ''}
  <p class="note">Dinheiro simulado. Nenhuma ordem real é enviada.</p>
</form></body></html>`;
}

export function createAuth(password: string | null): Auth {
  if (!password) {
    return { required: false, isAuthorized: () => true, handle: async () => false };
  }
  const expectedHash = sha(`tap-office:${password}`);
  const token = crypto.createHmac('sha256', expectedHash).update('session-v1').digest('hex');
  const tokenBuf = Buffer.from(token);
  const attempts = new Map<string, { count: number; resetAt: number }>();

  const isAuthorized = (req: http.IncomingMessage) => {
    const got = Buffer.from(cookies(req)[COOKIE] ?? '');
    return got.length === tokenBuf.length && crypto.timingSafeEqual(got, tokenBuf);
  };

  const send = (res: http.ServerResponse, status: number, html: string, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers });
    res.end(html);
  };

  return {
    required: true,
    isAuthorized,
    async handle(req, res) {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname === '/logout') {
        res.writeHead(302, { location: '/login', 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax` });
        res.end();
        return true;
      }
      if (url.pathname !== '/login') return false;
      if (req.method !== 'POST') {
        send(res, 200, page());
        return true;
      }
      const ip = clientIp(req);
      const now = Date.now();
      const a = attempts.get(ip);
      if (a && now < a.resetAt && a.count >= MAX_ATTEMPTS) {
        send(res, 429, page('Muitas tentativas. Aguarde alguns minutos.'));
        return true;
      }
      let password = '';
      try {
        password = new URLSearchParams(await readBody(req)).get('password') ?? '';
      } catch {
        send(res, 400, page('Pedido inválido.'));
        return true;
      }
      if (crypto.timingSafeEqual(sha(`tap-office:${password}`), expectedHash)) {
        attempts.delete(ip);
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        res.writeHead(302, { location: '/', 'set-cookie': `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Lax${secure}` });
        res.end();
        return true;
      }
      attempts.set(ip, a && now < a.resetAt ? { count: a.count + 1, resetAt: a.resetAt } : { count: 1, resetAt: now + WINDOW_MS });
      send(res, 401, page('Senha incorreta.'));
      return true;
    },
  };
}
