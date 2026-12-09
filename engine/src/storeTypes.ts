import type { Quote, SymbolRules } from './market/types';
import type { BrokerState } from './paper/broker';
import type { RiskState } from './risk/riskEngine';

/** Estado salvo (disco no computador, Durable Object na Cloudflare) para a carteira PAPER continuar depois de reiniciar. */
export interface SavedState {
  version: 1;
  createdAt: string;
  broker: BrokerState;
  risk: RiskState;
  agents: Record<string, { tradesAnalyzed: number; pnl: number; lastEvent: string | null }>;
  lab: { evaluatedTotal: number; index: number };
  /** Última vela analisada por agente (para não analisar a mesma vela duas vezes depois de reiniciar). */
  lastEvaluated?: Record<string, number>;
  /** Regras de lote da Binance e quando foram lidas. */
  rules?: Record<string, SymbolRules>;
  rulesAt?: number;
  /** Últimos preços recebidos (com horário; preço velho nunca é usado para operar). */
  quotes?: Record<string, Quote>;
}

export interface Store {
  load(): SavedState | null;
  save(state: SavedState): void;
}

