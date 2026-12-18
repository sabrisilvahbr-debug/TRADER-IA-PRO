import type { Quote, SymbolRules } from '../market/types';
import {
  equityOf,
  freshBrokerState,
  recordClose,
  unrealizedOf,
  type BrokerState,
  type BuyRequest,
  type BuyResult,
  type ClosedTrade,
  type CloseReason,
  type Position,
  type Venue,
} from '../venue/types';

/**
 * Corretora de papel: simula ordens a mercado com o preço real do livro
 * (compra no ask, vende no bid), taxa da Binance e regras de lote.
 * Nenhuma ordem sai daqui para lugar nenhum.
 */

export type { BrokerState, BuyResult, ClosedTrade, Position } from '../venue/types';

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
    return freshBrokerState(initialBalance);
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

  sell(agentId: string, quote: Quote, reason: CloseReason, now: number): ClosedTrade | null {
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
    recordClose(this.state, trade);
    return trade;
  }

  equity(quotes: Record<string, Quote>): number {
    return equityOf(this.state, quotes);
  }

  unrealized(quotes: Record<string, Quote>): number {
    return unrealizedOf(this.state, quotes);
  }
}

/** A corretora de papel vista pelo motor (mesma interface da Binance). */
export class PaperVenue implements Venue {
  readonly mode = 'PAPER' as const;
  readonly label = 'Corretora PAPER';
  private readonly broker: PaperBroker;
  persist?: () => void;

  constructor(state: BrokerState, feeRate: number) {
    this.broker = new PaperBroker(state, feeRate);
  }

  get state(): BrokerState {
    return this.broker.state;
  }

  async init(): Promise<void> {}

  position(agentId: string) {
    return this.broker.position(agentId);
  }

  openCount() {
    return this.broker.openCount();
  }

  equity(quotes: Record<string, Quote>) {
    return this.broker.equity(quotes);
  }

  unrealized(quotes: Record<string, Quote>) {
    return this.broker.unrealized(quotes);
  }

  async buy(r: BuyRequest): Promise<BuyResult> {
    return this.broker.buy(r.agentId, r.symbol, r.quote, r.notional, r.rules, r.stopPrice, r.now);
  }

  async sell(agentId: string, quote: Quote | undefined, reason: CloseReason, now: number): Promise<ClosedTrade | null> {
    const p = this.broker.position(agentId);
    if (!p) return null;
    // sem preço recente, vende no último preço conhecido (só no papel)
    return this.broker.sell(agentId, quote ?? { bid: p.entryPrice, ask: p.entryPrice, at: now }, reason, now);
  }

  /** No papel, o stop é conferido aqui com o preço de compra do livro (bid). */
  async sync(quotes: Record<string, Quote>, now: number): Promise<ClosedTrade[]> {
    const out: ClosedTrade[] = [];
    for (const p of Object.values(this.state.positions)) {
      const q = quotes[p.symbol];
      if (q && q.bid <= p.stopPrice) {
        const t = this.broker.sell(p.agentId, q, 'stop', now);
        if (t) out.push(t);
      }
    }
    return out;
  }

  health() {
    return 'UP' as const;
  }
}
