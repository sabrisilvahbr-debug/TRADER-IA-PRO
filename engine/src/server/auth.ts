import crypto from 'node:crypto';
import type http from 'node:http';
import { loginPage as page } from './loginPage';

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
