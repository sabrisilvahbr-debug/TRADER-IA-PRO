import type { Quote, SymbolRules } from '../market/types';

/**
 * Corretora de papel: simula ordens a mercado com o preço real do livro
 * (compra no ask, vende no bid), taxa da Binance e regras de lote.
 * Nenhuma ordem sai daqui para lugar nenhum.
 */

export interface Position {
  agentId: string;
  symbol: string;
  qty: number;
  entryPrice: number;
  entryFee: number;
  stopPrice: number;
  openedAt: number;
}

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
  reason: 'signal' | 'stop';
}

export interface BrokerState {
  initialBalance: number;
  cash: number;
  positions: Record<string, Position>;
  closed: ClosedTrade[];
  closedCount: number;
  wins: number;
  realizedPnl: number;
  seq: number;
}

export type BuyResult = { ok: true; position: Position; cost: number; fee: number; tradeId: string } | { ok: false; reason: string };

const MAX_HISTORY = 200;

export function floorToStep(qty: number, step: number): number {
  if (step <= 0) return qty;
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  const units = Math.floor(qty / step + 1e-9);
  return Number((units * step).toFixed(decimals));
}

export class PaperBroker {
  constructor(
    public state: BrokerState,
    private readonly feeRate: number,
  ) {}

  static fresh(initialBalance: number): BrokerState {
    return { initialBalance, cash: initialBalance, positions: {}, closed: [], closedCount: 0, wins: 0, realizedPnl: 0, seq: 1 };
  }

  openCount(): number {
    return Object.keys(this.state.positions).length;
  }

  position(agentId: string): Position | undefined {
    return this.state.positions[agentId];
  }

  buy(agentId: string, symbol: string, quote: Quote, notional: number, rules: SymbolRules, stopPrice: number, now: number): BuyResult {
    if (this.state.positions[agentId]) return { ok: false, reason: 'agente já tem posição aberta' };
    const qty = floorToStep(notional / quote.ask, rules.stepSize);
    const cost = qty * quote.ask;
    const fee = cost * this.feeRate;
    if (qty < rules.minQty || cost < rules.minNotional) return { ok: false, reason: `valor abaixo do mínimo da Binance (${rules.minNotional} USDT)` };
    if (cost + fee > this.state.cash + 1e-9) return { ok: false, reason: 'saldo insuficiente' };
    const position: Position = { agentId, symbol, qty, entryPrice: quote.ask, entryFee: fee, stopPrice, openedAt: now };
    this.state.cash -= cost + fee;
    this.state.positions[agentId] = position;
    return { ok: true, position, cost, fee, tradeId: `p-${this.state.seq++}` };
  }

  sell(agentId: string, quote: Quote, reason: ClosedTrade['reason'], now: number): ClosedTrade | null {
    const p = this.state.positions[agentId];
    if (!p) return null;
    const proceeds = p.qty * quote.bid;
    const fee = proceeds * this.feeRate;
    const pnl = proceeds - fee - (p.qty * p.entryPrice + p.entryFee);
    this.state.cash += proceeds - fee;
    delete this.state.positions[agentId];
    const trade: ClosedTrade = {
      id: `p-${this.state.seq++}`,
      agentId,
      symbol: p.symbol,
      qty: p.qty,
      entryPrice: p.entryPrice,
      exitPrice: quote.bid,
      fees: p.entryFee + fee,
      pnl,
      openedAt: p.openedAt,
      closedAt: now,
      reason,
    };
    this.state.closed = [trade, ...this.state.closed].slice(0, MAX_HISTORY);
    this.state.closedCount += 1;
    if (pnl > 0) this.state.wins += 1;
    this.state.realizedPnl += pnl;
    return trade;
  }

  /** Valor de mercado das posições, pelo bid (o que se receberia vendendo agora, antes da taxa). */
  private marketValue(p: Position, quotes: Record<string, Quote>): number {
    return p.qty * (quotes[p.symbol]?.bid ?? p.entryPrice);
  }

  equity(quotes: Record<string, Quote>): number {
    let total = this.state.cash;
    for (const p of Object.values(this.state.positions)) total += this.marketValue(p, quotes);
    return total;
  }

  unrealized(quotes: Record<string, Quote>): number {
    let total = 0;
    for (const p of Object.values(this.state.positions)) total += this.marketValue(p, quotes) - (p.qty * p.entryPrice + p.entryFee);
    return total;
  }
}
