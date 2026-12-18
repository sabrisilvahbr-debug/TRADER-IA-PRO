import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { DEFAULT_ENGINE, DEFAULT_RISK, type EngineConfig } from './settings';

/**
 * Configuração do motor no computador. Lê também o arquivo engine/.env (que fica só no
 * seu computador e nunca vai para o GitHub). O modo de operação e as chaves da Binance
 * são validados à parte, em live/tradingSettings.ts.
 */

export * from './settings';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ENV_FILE = path.resolve(here, '../.env');
try {
  // tira o BOM que alguns editores do Windows colocam no começo do arquivo
  const text = fs.readFileSync(ENV_FILE, 'utf8').replace(/^\uFEFF/, '');
  for (const [k, v] of Object.entries(parseEnv(text))) if (process.env[k] === undefined) process.env[k] = v;
} catch {
  /* sem engine/.env: tudo no padrão (PAPER) */
}
const env = process.env;

function num(name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} inválido: ${raw}`);
  return n;
}

export function loadConfig(): EngineConfig {
  const host = env.HOST ?? '127.0.0.1';
  const officePassword = env.OFFICE_PASSWORD?.trim() || null;
  const local = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!local && !officePassword && env.OFFICE_PUBLIC !== '1') {
    throw new Error(
      `HOST=${host} deixa o escritório acessível pela rede. Defina OFFICE_PASSWORD (recomendado) ou OFFICE_PUBLIC=1 para abrir sem senha.`,
    );
  }
  if (officePassword && officePassword.length < 10) throw new Error('OFFICE_PASSWORD precisa ter pelo menos 10 caracteres.');
  return {
    host,
    port: num('PORT', 8787),
    officePassword,
    initialBalance: num('PAPER_INITIAL_BALANCE', 100),
    currency: DEFAULT_ENGINE.currency,
    feeRate: DEFAULT_ENGINE.feeRate,
    tickMs: num('ENGINE_TICK_MS', DEFAULT_ENGINE.tickMs),
    labIntervalMs: num('LAB_INTERVAL_MS', DEFAULT_ENGINE.labIntervalMs),
    dataUrl: env.BINANCE_DATA_URL ?? DEFAULT_ENGINE.dataUrl,
    dataDir: env.ENGINE_DATA_DIR ?? path.resolve(here, '../data'),
    staticDir: env.OFFICE_STATIC_DIR ?? path.resolve(here, '../../frontend/dist'),
    goalPctOfAllocation: DEFAULT_ENGINE.goalPctOfAllocation,
    risk: DEFAULT_RISK,
  };
}

