import type { DataSource, ServiceStatus, TradingMode } from '../../../frontend/src/office3d/realtime/contract';
import type { Quote, SymbolRules } from '../market/types';

/**
 * Onde as ordens são executadas.
 * - PAPER: no papel, dentro do motor (padrão; também é o único modo na Cloudflare).
 * - TESTNET: na rede de teste da Binance (dinheiro de mentira, ordens de verdade).
 * - LIVE: na sua conta Binance, com dinheiro real.
 */
export type VenueMode = 'PAPER' | 'TESTNET' | 'LIVE';

export interface Position {
  agentId: string;
  symbol: string;
  /** Quantidade que o robô pode vender (já descontada a taxa paga na moeda comprada). */
  qty: number;
  entryPrice: number;
  /** Tudo que custou além de qty × entryPrice (taxas e sobra que não dá para vender), em USDT. */
  entryFee: number;
  stopPrice: number;
  openedAt: number;
  /** Só Binance: identificador das ordens do robô e da ordem de stop registrada na Binance. */
  clientId?: string;
  stopOrderId?: number | null;
  /** Quantas vezes o stop já foi enviado (dá um identificador novo a cada tentativa). */
  stopSeq?: number;
}

/**
 * Sobra de moeda abaixo do lote mínimo da Binance (acontece quando a taxa é cobrada na moeda comprada).
 * Continua sendo do usuário: vale pelo preço de mercado e é vendida junto na próxima saída da mesma moeda.
 */
export interface Dust {
  qty: number;
  cost: number;
}

export type CloseReason = 'signal' | 'stop' | 'emergency' | 'external';

export interface ClosedTrade {
  id: string;
  agentId: string;
  symbol: string;
  qty: number;
  entryPrice: number;
  exitPrice: number;
  fees: number;
  pnl: number;
  openedAt: number;
  closedAt: number;
  reason: CloseReason;
}

/** Ordem enviada à Binance cuja resposta não chegou: conferida no próximo ciclo antes de qualquer outra coisa. */
export interface PendingOrder {
  clientId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  stopPrice: number;
  reason: CloseReason | null;
  at: number;
}

export interface BrokerState {
  initialBalance: number;
  /** Capital do robô que não está em posição. Nunca passa do teto definido por você (mais o resultado do próprio robô). */
  cash: number;
  positions: Record<string, Position>;
  closed: ClosedTrade[];
  closedCount: number;
  wins: number;
  realizedPnl: number;
  seq: number;
  pending?: Record<string, PendingOrder>;
  dust?: Record<string, Dust>;
}

export type BuyResult = { ok: true; position: Position; cost: number; fee: number; tradeId: string } | { ok: false; reason: string };

export interface BuyRequest {
  agentId: string;
  symbol: string;
  quote: Quote;
  notional: number;
  rules: SymbolRules;
  stopPrice: number;
  now: number;
}

export interface Venue {
  readonly mode: VenueMode;
  /** Nome mostrado no painel de serviços. */
  readonly label: string;
  readonly state: BrokerState;
  /** Chamado pelo motor para gravar o estado logo depois de enviar uma ordem. */
  persist?: () => void;
  init(): Promise<void>;
  position(agentId: string): Position | undefined;
  openCount(): number;
  equity(quotes: Record<string, Quote>): number;
  unrealized(quotes: Record<string, Quote>): number;
  buy(req: BuyRequest): Promise<BuyResult>;
  sell(agentId: string, quote: Quote | undefined, reason: CloseReason, now: number): Promise<ClosedTrade | null>;
  /**
   * Confere stops e ordens pendentes. Recebe só preços recentes.
   * Devolve as operações que foram fechadas (por exemplo, stop executado na Binance).
   */
  sync(quotes: Record<string, Quote>, now: number): Promise<ClosedTrade[]>;
  health(): ServiceStatus;
}

export const MODE_OF: Record<VenueMode, TradingMode> = { PAPER: 'PAPER', TESTNET: 'SIMULATION', LIVE: 'LIVE' };
export const SOURCE_OF: Record<VenueMode, DataSource> = { PAPER: 'PAPER', TESTNET: 'SIMULATED', LIVE: 'REAL' };

const MAX_HISTORY = 200;

/** Registra uma operação fechada no estado (comum ao papel e à Binance). */
export function recordClose(state: BrokerState, trade: ClosedTrade): void {
  state.closed = [trade, ...state.closed].slice(0, MAX_HISTORY);
  state.closedCount += 1;
  if (trade.pnl > 0) state.wins += 1;
  state.realizedPnl += trade.pnl;
}

export function marketValue(p: Position, quotes: Record<string, Quote>): number {
  return p.qty * (quotes[p.symbol]?.bid ?? p.entryPrice);
}

const dustValue = (symbol: string, d: Dust, quotes: Record<string, Quote>) => (quotes[symbol] ? d.qty * quotes[symbol]!.bid : d.cost);

export function equityOf(state: BrokerState, quotes: Record<string, Quote>): number {
  let total = state.cash;
  for (const p of Object.values(state.positions)) total += marketValue(p, quotes);
  for (const [symbol, d] of Object.entries(state.dust ?? {})) total += dustValue(symbol, d, quotes);
  return total;
}

export function unrealizedOf(state: BrokerState, quotes: Record<string, Quote>): number {
  let total = 0;
  for (const p of Object.values(state.positions)) total += marketValue(p, quotes) - (p.qty * p.entryPrice + p.entryFee);
  for (const [symbol, d] of Object.entries(state.dust ?? {})) total += dustValue(symbol, d, quotes) - d.cost;
  return total;
}

export function freshBrokerState(initialBalance: number): BrokerState {
  return { initialBalance, cash: initialBalance, positions: {}, closed: [], closedCount: 0, wins: 0, realizedPnl: 0, seq: 1 };
}
