import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Configuração do motor. Este motor só opera em PAPER: não existe código que envie
 * ordem para corretora, e ele se recusa a iniciar se pedirem outro modo.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;

function num(name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} inválido: ${raw}`);
  return n;
}

export interface RiskConfig {
  /** Fração do patrimônio por operação. */
  positionFraction: number;
  maxOpenPositions: number;
  /** Stop por operação (fração abaixo do preço de entrada). */
  stopLossPct: number;
  /** Perda diária de um agente (fração do capital inicial) que suspende o agente. */
  agentDailyLossPct: number;
  /** Perda diária total (fração do patrimônio no início do dia) que pausa o sistema. */
  globalDailyLossPct: number;
  /** A partir de que parte do limite diário o nível vira CAUTELA. */
  cautionAt: number;
  /** Queda máxima a partir do pico do patrimônio que pausa o sistema. */
  maxDrawdownPct: number;
  agentSuspendMinutes: number;
  /** Preço mais velho que isto não é usado para operar. */
  maxQuoteAgeMs: number;
}

export interface EngineConfig {
  host: string;
  port: number;
  /** Senha do escritório. Obrigatória quando o motor fica acessível fora deste computador. */
  officePassword: string | null;
  initialBalance: number;
  currency: 'USDT';
  feeRate: number;
  tickMs: number;
  labIntervalMs: number;
  dataUrl: string;
  dataDir: string;
  staticDir: string;
  /** Meta diária do agente, como fração do valor alocado por operação. */
  goalPctOfAllocation: number;
  risk: RiskConfig;
}

export function loadConfig(): EngineConfig {
  const mode = (env.TRADING_MODE ?? 'PAPER').toUpperCase();
  if (mode !== 'PAPER') {
    throw new Error(`TRADING_MODE=${mode} não é suportado. Este motor só opera em PAPER (dinheiro simulado).`);
  }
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
    currency: 'USDT',
    feeRate: 0.001,
    tickMs: num('ENGINE_TICK_MS', 15_000),
    labIntervalMs: num('LAB_INTERVAL_MS', 60_000),
    dataUrl: env.BINANCE_DATA_URL ?? 'https://data-api.binance.vision',
    dataDir: env.ENGINE_DATA_DIR ?? path.resolve(here, '../data'),
    staticDir: env.OFFICE_STATIC_DIR ?? path.resolve(here, '../../frontend/dist'),
    goalPctOfAllocation: 0.03,
    risk: DEFAULT_RISK,
  };
}

export const DEFAULT_RISK: RiskConfig = {
  positionFraction: 0.12,
  maxOpenPositions: 5,
  stopLossPct: 0.02,
  agentDailyLossPct: 0.025,
  globalDailyLossPct: 0.06,
  cautionAt: 0.7,
  maxDrawdownPct: 0.15,
  agentSuspendMinutes: 120,
  maxQuoteAgeMs: 60_000,
};
