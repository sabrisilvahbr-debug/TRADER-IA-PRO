/** Página de login do escritório (HTML puro, sem dependências). */
export function loginPage(error?: string): string {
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

