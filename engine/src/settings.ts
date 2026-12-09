/**
 * Configuração do motor sem dependência de Node: usada no computador (config.ts)
 * e na Cloudflare (Worker / Durable Object).
 */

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

export const DEFAULT_ENGINE: Omit<EngineConfig, 'host' | 'port' | 'officePassword' | 'dataDir' | 'staticDir'> = {
  initialBalance: 100,
  currency: 'USDT',
  feeRate: 0.001,
  tickMs: 15_000,
  labIntervalMs: 60_000,
  dataUrl: 'https://data-api.binance.vision',
  goalPctOfAllocation: 0.03,
  risk: DEFAULT_RISK,
};
