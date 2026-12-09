import { loginPage } from '../../engine/src/server/loginPage';

/**
 * Login do escritório na Cloudflare (Web Crypto). Mesmo cookie e mesma regra do
 * servidor do computador: senha → cookie HttpOnly que vale para a página e o WebSocket.
 */

const COOKIE = 'tap_session';
const MAX_AGE_S = 30 * 24 * 3600;
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60_000;
const enc = new TextEncoder();

// melhor esforço: limite por instância do Worker
const attempts = new Map<string, { count: number; resetAt: number }>();

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function sessionToken(password: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', await sha256(`tap-office:${password}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode('session-v1')));
}

function cookie(req: Request, name: string): string {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

/**
 * Responde /login e /logout, e bloqueia quem não está logado.
 * Retorna null quando o pedido pode seguir.
 */
export async function authGate(req: Request, password: string, now = Date.now()): Promise<Response | null> {
  const url = new URL(req.url);
  const token = await sessionToken(password);

  if (url.pathname === '/logout') {
    return new Response(null, { status: 302, headers: { location: '/login', 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
  }

  if (url.pathname === '/login') {
    if (req.method !== 'POST') return html(loginPage());
    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    const a = attempts.get(ip);
    if (a && now < a.resetAt && a.count >= MAX_ATTEMPTS) return html(loginPage('Muitas tentativas. Aguarde alguns minutos.'), 429);
    const body = await req.text();
    if (body.length > 4096) return html(loginPage('Pedido inválido.'), 400);
    const given = new URLSearchParams(body).get('password') ?? '';
    if (equal(await sha256(`tap-office:${given}`), await sha256(`tap-office:${password}`))) {
      attempts.delete(ip);
      return new Response(null, {
        status: 302,
        headers: { location: '/', 'set-cookie': `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; Secure; SameSite=Lax` },
      });
    }
    attempts.set(ip, a && now < a.resetAt ? { count: a.count + 1, resetAt: a.resetAt } : { count: 1, resetAt: now + WINDOW_MS });
    return html(loginPage('Senha incorreta.'), 401);
  }

  if (equal(enc.encode(cookie(req, COOKIE)), enc.encode(token))) return null;
  if (url.pathname === '/office') return new Response('Login necessário', { status: 401 });
  return new Response(null, { status: 302, headers: { location: '/login', 'cache-control': 'no-store' } });
}
