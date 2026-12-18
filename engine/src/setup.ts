import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { SYMBOLS } from './agents/roster';
import { BinanceClient, explain } from './live/binanceClient';
import { BinanceVenue } from './live/binanceVenue';
import { maskKey, updateEnv } from './live/envFile';
import { lockHolder } from './live/guard';
import { Prompter } from './live/prompt';
import { LIVE_PHRASE, MAX_CAPITAL, MIN_CAPITAL, readTradingSettings, type TradingSettings } from './live/tradingSettings';
import { DEFAULT_ENGINE } from './settings';
import { freshBrokerState } from './venue/types';

/**
 * npm run configurar — assistente que prepara o engine/.env.
 * A chave é digitada só aqui, no seu computador: aparece como **** e vai direto para o arquivo.
 * Antes de gravar, testa a chave na Binance com as mesmas travas que o robô usa ao ligar.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const ENV_FILE = process.env.ENGINE_ENV_FILE ?? path.resolve(here, '../.env');
const EXAMPLE = path.resolve(here, '../.env.example');
const DATA_DIR = process.env.ENGINE_DATA_DIR ?? path.resolve(here, '../data');
const TESTNET_SITE = 'https://testnet.binance.vision';
const API_PAGE = 'https://www.binance.com/pt-BR/my/settings/api-management';

const say = (s = '') => console.log(s);
const yes = (a: string, byDefault: boolean) => (a === '' ? byDefault : /^s(im)?$/i.test(a));

function openUrl(url: string) {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd as string, args as string[], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true })
      .on('error', () => {})
      .unref();
  } catch {
    /* sem navegador: o endereço já foi mostrado */
  }
}

async function askKeys(p: Prompter): Promise<{ key: string; secret: string }> {
  say('  (O que você colar aparece como ****. A chave não é mostrada nem enviada para ninguém além da Binance.)');
  const key = await p.ask('  Cole a API Key e aperte Enter: ', { hidden: true });
  const secret = await p.ask('  Cole a Secret Key e aperte Enter: ', { hidden: true });
  return { key, secret };
}

/** Testa a chave com as mesmas travas de segurança que o robô confere ao ligar. */
async function checkKey(s: Exclude<TradingSettings, { mode: 'PAPER' }>): Promise<boolean> {
  say('\n  Conferindo a chave na Binance...');
  const warnings: string[] = [];
  const client = new BinanceClient({ baseUrl: s.restUrl, apiKey: s.apiKey, apiSecret: s.apiSecret });
  const venue = new BinanceVenue({
    mode: s.mode,
    client,
    state: freshBrokerState(s.maxCapital),
    maxCapital: s.maxCapital,
    symbols: SYMBOLS,
    feeRate: DEFAULT_ENGINE.feeRate,
    log: (l) => warnings.push(l),
    // o saldo é só informado aqui; quem decide é o robô ao ligar (ele considera posições já abertas)
    emergencyOnly: true,
  });
  let free: number;
  try {
    await venue.init();
    const acct = await client.signed<{ balances?: { asset: string; free: string }[] }>('GET', '/api/v3/account', { omitZeroBalances: true });
    free = Number(acct.balances?.find((b) => b.asset === 'USDT')?.free ?? 0);
  } catch (err) {
    say(`  ✗ ${explain(err)}`);
    return false;
  }
  say(`  ✓ Chave ${maskKey(s.apiKey)} aprovada: pode operar à vista${s.mode === 'LIVE' ? ', sem saque e presa ao seu IP' : ''}.`);
  say(`  ${free >= s.maxCapital ? '✓' : '!'} Saldo livre de USDT na ${s.mode === 'LIVE' ? 'sua conta' : 'Testnet'}: ${free.toFixed(2)} (teto do robô: ${s.maxCapital}).`);
  if (free < s.maxCapital) say('  ! Com saldo livre menor que o teto, o robô novo não liga: deposite USDT na carteira Spot ou diminua o teto.');
  for (const w of warnings) say(`  ! ${w}`);
  return true;
}

function save(text: string, changes: Record<string, string>) {
  fs.mkdirSync(path.dirname(ENV_FILE), { recursive: true });
  fs.writeFileSync(ENV_FILE, updateEnv(text, changes));
  if (process.platform !== 'win32') fs.chmodSync(ENV_FILE, 0o600);
}

const p = new Prompter();

async function main() {
  const original = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : fs.existsSync(EXAMPLE) ? fs.readFileSync(EXAMPLE, 'utf8') : '';
  const current = parseEnv(original.replace(/^\uFEFF/, ''));

  say('');
  say('  TRADE AI PRO — configuração');
  say(`  Modo atual: ${(current.TRADING_MODE || 'PAPER').toUpperCase()}`);
  say('');
  say('  1) Testar na Testnet da Binance (ordens de verdade, dinheiro de mentira) — faça isto primeiro');
  say('  2) Operar com DINHEIRO REAL na sua conta Binance');
  say('  3) Voltar para o modo papel (PAPER, sem chave)');
  say('  4) Sair sem mudar nada');
  const choice = await p.ask('\n  Escolha 1, 2, 3 ou 4: ');

  let mode: 'TESTNET' | 'LIVE' | 'PAPER';
  let changes: Record<string, string>;

  if (choice === '3') {
    mode = 'PAPER';
    changes = { TRADING_MODE: 'PAPER' };
  } else if (choice === '1') {
    mode = 'TESTNET';
    say('\n  Na Testnet:');
    say(`   1. Abra ${TESTNET_SITE} e clique em "Log In with GitHub".`);
    say('   2. Clique em "Generate HMAC_SHA256 Key", dê um nome e copie a API Key e a Secret Key.');
    if (yes(await p.ask('\n  Abrir o site agora? (S/n): '), true)) openUrl(TESTNET_SITE);
    const { key, secret } = await askKeys(p);
    const env = { TRADING_MODE: 'TESTNET', BINANCE_TESTNET_API_KEY: key, BINANCE_TESTNET_API_SECRET: secret, MAX_CAPITAL_USDT: current.MAX_CAPITAL_USDT || '100' };
    let s: TradingSettings;
    try {
      s = readTradingSettings(env);
    } catch (err) {
      say(`\n  ✗ ${(err as Error).message}\n  Nada foi gravado. Rode npm run configurar de novo.`);
      return;
    }
    if (s.mode === 'PAPER') return;
    if (!(await checkKey(s)) && !yes(await p.ask('  Gravar a chave mesmo assim? (s/N): '), false)) {
      say('  Nada foi gravado.');
      return;
    }
    changes = env;
  } else if (choice === '2') {
    mode = 'LIVE';
    say('\n  ATENÇÃO: no modo real o robô compra e vende com o SEU dinheiro e pode perder parte ou todo o teto.');
    say('  Resultado no papel ou na Testnet não garante resultado real. Isto não é recomendação de investimento.');
    if (!yes(await p.ask('\n  Você já rodou na Testnet e viu uma compra com stop e o npm run panic funcionando? (s/N): '), false)) {
      say('  O recomendado é testar na Testnet primeiro (opção 1).');
      if (!yes(await p.ask('  Continuar mesmo assim? (s/N): '), false)) return;
    }
    const ip = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(8000) })
      .then((r) => r.text())
      .catch(() => null);
    say('\n  Crie a chave na Binance: Perfil → Gerenciamento de API → Criar API → "Gerada pelo sistema".');
    say('   - Deixe marcado SÓ: "Habilitar leitura" e "Habilitar Spot e Margem" (Enable Spot & Margin Trading).');
    say('   - NÃO marque saques, transferências, futuros nem margem.');
    say(`   - Marque "Restringir acesso somente a IPs confiáveis" e coloque o IP deste computador: ${ip ?? '(abra https://api.ipify.org para ver)'}`);
    say('   - Deixe na carteira Spot pelo menos o valor do teto em USDT livre.');
    if (yes(await p.ask('\n  Abrir a página de chaves da Binance agora? (S/n): '), true)) openUrl(API_PAGE);
    await p.ask('  Quando a chave estiver criada, aperte Enter.');
    const { key, secret } = await askKeys(p);
    const cap = (await p.ask(`  Teto de dinheiro real que o robô pode usar, em USDT (${MIN_CAPITAL} a ${MAX_CAPITAL}) [50]: `)) || '50';
    say('\n  Para ligar o modo real, digite exatamente a frase abaixo (em maiúsculas):');
    say(`  ${LIVE_PHRASE}`);
    let phrase = '';
    for (let i = 0; i < 3 && phrase !== LIVE_PHRASE; i++) {
      phrase = await p.ask('  > ');
      if (phrase !== LIVE_PHRASE) say('  A frase não confere.');
    }
    if (phrase !== LIVE_PHRASE) {
      say('  Nada foi gravado.');
      return;
    }
    const env = { TRADING_MODE: 'LIVE', BINANCE_API_KEY: key, BINANCE_API_SECRET: secret, MAX_CAPITAL_USDT: cap, LIVE_CONFIRMATION: phrase };
    let s: TradingSettings;
    try {
      s = readTradingSettings(env);
    } catch (err) {
      say(`\n  ✗ ${(err as Error).message}\n  Nada foi gravado. Rode npm run configurar de novo.`);
      return;
    }
    if (s.mode === 'PAPER') return;
    if (!(await checkKey(s))) {
      say('  O robô não vai ligar com esta chave do jeito que está. Nada foi gravado: corrija na Binance e rode npm run configurar de novo.');
      return;
    }
    changes = env;
  } else {
    say('  Nada foi mudado.');
    return;
  }

  save(original, changes);
  say(`\n  ✓ Configuração gravada em ${ENV_FILE} (modo ${mode}). Esse arquivo fica só no seu computador.`);
  const running = (['TESTNET', 'LIVE'] as const).find((m) => lockHolder(DATA_DIR, m));
  if (running) say(`  ! Há um robô ${running} ligado. Feche-o (Ctrl+C) e ligue de novo para valer a nova configuração.`);
  say('\n  Para ligar o robô:            npm start          (Windows: dois cliques em INICIAR.bat)');
  if (mode !== 'PAPER') say('  Para vender tudo e desligar:  npm run panic      (Windows: dois cliques em PARAR-TUDO.bat)');
  say('');
}

main()
  .catch((err) => {
    console.error(`\n  Erro: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => p.close());
