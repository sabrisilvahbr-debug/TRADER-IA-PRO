import { authGate } from './auth';
import { ENGINE_NAME, type Env } from './env';

export { OfficeEngine } from './officeEngine';

/**
 * Worker do TRADE AI PRO: exige login, entrega o escritório (assets) e encaminha
 * o WebSocket para o motor. O cron de 1 em 1 minuto mantém o motor agendado.
 */

const SETUP = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TRADE AI PRO</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e2e8f0;font:15px system-ui,sans-serif">
<div style="max-width:420px;padding:24px"><h1 style="font-size:20px">TRADE AI PRO</h1>
<p>Falta definir a senha de acesso. No painel da Cloudflare: <b>Workers &amp; Pages → trader-ia-pro → Settings → Variables and Secrets → Add</b>,
tipo <b>Secret</b>, nome <code>OFFICE_PASSWORD</code>, com pelo menos 10 caracteres.</p>
<p style="color:#94a3b8">O motor PAPER já está rodando. Nenhuma ordem real é enviada.</p></div></body></html>`;

function engine(env: Env) {
  return env.ENGINE.get(env.ENGINE.idFromName(ENGINE_NAME));
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') return Response.json({ ok: true, mode: 'PAPER' });

    ctx.waitUntil(engine(env).ensureRunning());

    const password = env.OFFICE_PASSWORD?.trim() ?? '';
    if (password.length < 10) {
      return new Response(SETUP, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }

    const gate = await authGate(request, password);
    if (gate) return gate;

    if (url.pathname === '/office') return engine(env).fetch(request);
    return env.ASSETS.fetch(request);
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(engine(env).ensureRunning());
  },
} satisfies ExportedHandler<Env>;
