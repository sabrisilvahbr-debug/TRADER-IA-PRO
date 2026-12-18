import type { ServiceStatus } from '../../../frontend/src/office3d/realtime/contract';
import type { Quote } from '../market/types';
import { floorToStep } from '../paper/broker';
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
import { codeOf, explain, isDefinitive, type BinanceClient } from './binanceClient';

/**
 * Executa as ordens do robô na Binance (Testnet ou conta real).
 *
 * Regras que este arquivo garante:
 * - nunca usa mais que o teto de capital, mesmo que a conta tenha mais;
 * - toda compra recebe um stop registrado na própria Binance (se não der, o robô vigia o preço e vende no stop);
 * - só vende o que o próprio robô comprou; suas outras moedas e ordens ficam intocadas;
 * - ordem sem resposta é conferida antes de qualquer outra ação, para não comprar ou vender duas vezes.
 */

export interface SymbolInfo {
  base: string;
  tickSize: number;
  stepSize: number;
  minQty: number;
  minNotional: number;
}

interface OrderView {
  orderId: number;
  clientOrderId: string;
  status: string;
  executedQty: string;
  cummulativeQuoteQty: string;
  fills?: Fill[];
}
interface Fill {
  price: string;
  qty: string;
  commission: string;
  commissionAsset: string;
}
interface Restrictions {
  ipRestrict?: boolean;
  enableWithdrawals?: boolean;
  enableInternalTransfer?: boolean;
  permitsUniversalTransfer?: boolean;
  enableSpotAndMarginTrading?: boolean;
  enableFutures?: boolean;
  enableMargin?: boolean;
}

export interface BinanceVenueOptions {
  mode: 'TESTNET' | 'LIVE';
  client: BinanceClient;
  state: BrokerState;
  /** Teto de capital do robô em USDT. */
  maxCapital: number;
  symbols: string[];
  /** Taxa usada só para estimativas (a taxa real vem das execuções). */
  feeRate: number;
  log?: (line: string) => void;
  /** Parada de emergência com o motor desligado: não confere saldo nem teto, só vende. */
  emergencyOnly?: boolean;
}

const DONE = new Set(['CANCELED', 'EXPIRED', 'REJECTED', 'EXPIRED_IN_MATCH']);
const ACTIVE = new Set(['NEW', 'PARTIALLY_FILLED', 'PENDING_NEW']);
const num = (v: unknown) => Number(v ?? 0) || 0;
const decimals = (step: number) => Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
const fmt = (v: number, step: number) => v.toFixed(decimals(step));
/** Uma ordem sem resposta que a Binance diz não existir só é dada como não enviada depois deste tempo. */
const PENDING_GRACE_MS = 30_000;

export class BinanceVenue implements Venue {
  readonly mode: 'TESTNET' | 'LIVE';
  readonly label: string;
  readonly state: BrokerState;
  persist?: () => void;
  private readonly rules: Record<string, SymbolInfo> = {};
  private readonly lastQuotes: Record<string, Quote> = {};
  private readonly log: (line: string) => void;
  private ready = false;
  private status: ServiceStatus = 'DOWN';

  constructor(private readonly o: BinanceVenueOptions) {
    this.mode = o.mode;
    this.label = o.mode === 'LIVE' ? 'Binance · dinheiro real' : 'Binance Testnet';
    this.log = o.log ?? (() => {});
    // carteira ainda sem nenhuma operação: começa com o teto atual
    const s = o.state;
    const untouched = s.closedCount === 0 && Object.keys(s.positions).length === 0 && Object.keys(s.pending ?? {}).length === 0 && s.realizedPnl === 0;
    this.state = untouched && s.initialBalance !== o.maxCapital ? freshBrokerState(o.maxCapital) : s;
    this.state.pending ??= {};
    this.state.dust ??= {};
  }

  // ------------------------------------------------------------------ início

  async init(): Promise<void> {
    const { client } = this.o;
    await client.syncTime();
    const account = await client.signed<{ canTrade?: boolean; balances?: { asset: string; free: string }[] }>('GET', '/api/v3/account', { omitZeroBalances: true });
    if (account.canTrade === false) {
      throw new Error('A chave não tem permissão para operar. Na Binance, edite a chave e marque só "Enable Reading" e "Enable Spot & Margin Trading".');
    }
    if (this.mode === 'LIVE') this.checkRestrictions(await client.signed<Restrictions>('GET', '/sapi/v1/account/apiRestrictions'));

    const info = await client.public<{ symbols: { symbol: string; status: string; baseAsset: string; orderTypes: string[]; quoteOrderQtyMarketAllowed?: boolean; filters: Record<string, string>[] }[] }>(
      '/api/v3/exchangeInfo',
      { symbols: JSON.stringify(this.o.symbols) },
    );
    for (const s of info.symbols) {
      const f = (t: string) => s.filters.find((x) => x.filterType === t);
      if (s.status !== 'TRADING' || !s.orderTypes.includes('MARKET') || !s.orderTypes.includes('STOP_LOSS') || s.quoteOrderQtyMarketAllowed === false) {
        throw new Error(`${s.symbol} não aceita os tipos de ordem que o robô usa (mercado e stop) neste momento.`);
      }
      this.rules[s.symbol] = {
        base: s.baseAsset,
        tickSize: num(f('PRICE_FILTER')?.tickSize) || 0.01,
        stepSize: num(f('LOT_SIZE')?.stepSize) || 0.00001,
        minQty: num(f('LOT_SIZE')?.minQty),
        minNotional: num((f('NOTIONAL') ?? f('MIN_NOTIONAL'))?.minNotional) || 5,
      };
    }
    for (const s of this.o.symbols) if (!this.rules[s]) throw new Error(`A Binance não informou as regras de ${s}.`);

    if (!this.o.emergencyOnly) {
      const freeUsdt = num(account.balances?.find((b) => b.asset === 'USDT')?.free);
      const s = this.state;
      const untouched = s.closedCount === 0 && Object.keys(s.positions).length === 0 && s.realizedPnl === 0;
      if (s.initialBalance !== this.o.maxCapital) {
        throw new Error(
          `Esta carteira do robô começou com teto de ${s.initialBalance} USDT e agora o teto é ${this.o.maxCapital} USDT. ` +
            'Para usar o novo teto: feche as posições (npm run panic) e rode npm run reset.',
        );
      }
      if (untouched && freeUsdt < this.o.maxCapital) {
        throw new Error(`Saldo livre de USDT na Binance (${freeUsdt.toFixed(2)}) é menor que o teto MAX_CAPITAL_USDT (${this.o.maxCapital}). Diminua o teto ou deposite USDT.`);
      }
      if (!untouched && freeUsdt + 0.01 < s.cash) {
        this.log(`Aviso: o USDT livre na Binance (${freeUsdt.toFixed(2)}) está abaixo do caixa do robô (${s.cash.toFixed(2)}). Compras que não couberem no saldo livre serão recusadas.`);
      }
    }
    this.ready = true;
    this.status = 'UP';
  }

  private checkRestrictions(r: Restrictions) {
    if (r.enableWithdrawals) throw new Error('A chave permite SAQUES. Por segurança o robô não liga: apague essa chave e crie outra sem permissão de saque.');
    if (r.enableInternalTransfer) throw new Error('A chave permite transferências internas. Crie outra chave só com "Enable Reading" e "Enable Spot & Margin Trading".');
    if (r.ipRestrict === false) throw new Error('A chave não está restrita ao IP deste computador. Na Binance, marque "Restrict access to trusted IPs only" e coloque o seu IP.');
    if (r.enableSpotAndMarginTrading === false) throw new Error('A chave não tem "Enable Spot & Margin Trading" marcado.');
    if (r.enableFutures || r.enableMargin || r.permitsUniversalTransfer) {
      this.log('Aviso: a chave também permite futuros, margem ou transferência entre carteiras. O robô não usa isso; o mais seguro é desmarcar.');
    }
  }

  // ------------------------------------------------------------------ leitura

  position(agentId: string): Position | undefined {
    return this.state.positions[agentId];
  }

  openCount(): number {
    return Object.keys(this.state.positions).length;
  }

  equity(quotes: Record<string, Quote>): number {
    return equityOf(this.state, quotes);
  }

  unrealized(quotes: Record<string, Quote>): number {
    return unrealizedOf(this.state, quotes);
  }

  health(): ServiceStatus {
    return this.status;
  }

  private trouble(err: unknown, what: string) {
    this.status = 'DEGRADED';
    this.log(`Binance: ${what}: ${explain(err)}`);
  }

  private async freeBalance(asset: string): Promise<number> {
    const acct = await this.o.client.signed<{ balances?: { asset: string; free: string }[] }>('GET', '/api/v3/account', { omitZeroBalances: true });
    return num(acct.balances?.find((b) => b.asset === asset)?.free);
  }

  private query(symbol: string, by: { orderId: number } | { origClientOrderId: string }) {
    return this.o.client.signed<OrderView>('GET', '/api/v3/order', { symbol, ...by });
  }

  private async fillsOf(symbol: string, order: OrderView): Promise<Fill[]> {
    if (order.fills?.length) return order.fills;
    try {
      return await this.o.client.signed<Fill[]>('GET', '/api/v3/myTrades', { symbol, orderId: order.orderId });
    } catch (err) {
      this.trouble(err, `não consegui ler as taxas da ordem ${order.orderId}; estimando`);
      return [];
    }
  }

  /** Taxas de uma execução: parte cobrada na moeda negociada e parte em USDT (BNB convertido pelo preço). */
  private fees(fills: Fill[], base: string, quoteValue: number): { inBase: number; usdt: number } {
    if (!fills.length) return { inBase: 0, usdt: quoteValue * this.o.feeRate };
    let inBase = 0;
    let usdt = 0;
    for (const f of fills) {
      const c = num(f.commission);
      if (f.commissionAsset === base) inBase += c;
      else if (f.commissionAsset === 'USDT') usdt += c;
      else {
        const price = this.lastQuotes[`${f.commissionAsset}USDT`]?.bid;
        if (price) usdt += c * price;
        else {
          usdt += num(f.qty) * num(f.price) * this.o.feeRate;
          this.log(`Taxa paga em ${f.commissionAsset} sem preço conhecido; estimada em ${(this.o.feeRate * 100).toFixed(2)}%.`);
        }
      }
    }
    return { inBase, usdt };
  }

  private clientIdFor(agentId: string, now: number): string {
    const who = agentId.replace(/^ag-/, '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
    return `tap-${who}-${now.toString(36)}`;
  }

  // ------------------------------------------------------------------ compra

  async buy(r: BuyRequest): Promise<BuyResult> {
    if (!this.ready) return { ok: false, reason: 'Binance ainda não conferida' };
    if (this.state.positions[r.agentId]) return { ok: false, reason: 'agente já tem posição aberta' };
    if (this.state.pending?.[r.agentId]) return { ok: false, reason: 'ordem anterior ainda sendo conferida' };
    const rules = this.rules[r.symbol];
    if (!rules) return { ok: false, reason: `regras de ${r.symbol} desconhecidas` };

    const notional = Math.floor(r.notional * 100) / 100;
    if (notional > this.state.cash + 1e-9) return { ok: false, reason: `acima do teto de capital do robô (disponível ${this.state.cash.toFixed(2)} USDT)` };
    const stop = floorToStep(r.stopPrice, rules.tickSize);
    const expected = floorToStep((notional / r.quote.ask) * (1 - this.o.feeRate), rules.stepSize);
    const needed = rules.minNotional * 1.02;
    if (expected * stop < needed) {
      return { ok: false, reason: `valor por operação pequeno demais para registrar o stop na Binance (cerca de ${((needed / stop) * r.quote.ask * 1.01).toFixed(2)} USDT no mínimo)` };
    }

    let free: number;
    try {
      free = await this.freeBalance('USDT');
    } catch (err) {
      this.trouble(err, 'não consegui ler o saldo');
      return { ok: false, reason: explain(err) };
    }
    if (free < notional) return { ok: false, reason: `saldo livre de USDT na Binance (${free.toFixed(2)}) menor que a operação` };

    const clientId = this.clientIdFor(r.agentId, r.now);
    this.state.pending![r.agentId] = { clientId, symbol: r.symbol, side: 'BUY', stopPrice: stop, reason: null, at: r.now };
    this.persist?.();
    try {
      const order = await this.o.client.signed<OrderView>('POST', '/api/v3/order', {
        symbol: r.symbol,
        side: 'BUY',
        type: 'MARKET',
        quoteOrderQty: notional.toFixed(2),
        newClientOrderId: clientId,
        newOrderRespType: 'FULL',
      });
      delete this.state.pending![r.agentId];
      return await this.openFromOrder(r.agentId, r.symbol, order, stop, r.now);
    } catch (err) {
      if (isDefinitive(err)) {
        delete this.state.pending![r.agentId];
        this.persist?.();
        return { ok: false, reason: explain(err) };
      }
      this.trouble(err, `compra de ${r.symbol} sem resposta`);
      return { ok: false, reason: `sem resposta da Binance (${explain(err)}); a ordem será conferida no próximo ciclo` };
    }
  }

  private async openFromOrder(agentId: string, symbol: string, order: OrderView, stopPrice: number, now: number): Promise<BuyResult> {
    const rules = this.rules[symbol]!;
    const executed = num(order.executedQty);
    const spent = num(order.cummulativeQuoteQty);
    if (executed <= 0 || spent <= 0) {
      this.persist?.();
      return { ok: false, reason: `ordem ${order.status} sem execução` };
    }
    const fee = this.fees(await this.fillsOf(symbol, order), rules.base, spent);
    const avg = spent / executed;
    const qty = executed - fee.inBase;
    const cost = spent + fee.usdt;
    const position: Position = {
      agentId,
      symbol,
      qty,
      entryPrice: avg,
      entryFee: cost - qty * avg,
      stopPrice,
      openedAt: now,
      clientId: order.clientOrderId,
      stopOrderId: null,
      stopSeq: 0,
    };
    this.state.cash -= cost;
    this.state.positions[agentId] = position;
    this.persist?.();
    await this.placeStop(position);
    return { ok: true, position, cost, fee: fee.usdt + fee.inBase * avg, tradeId: `b-${order.orderId}` };
  }

  /**
   * Registra o stop na Binance. Se falhar, o robô vigia o preço até conseguir.
   * 'unknown': sem resposta (o stop pode ter chegado lá; é conferido antes de qualquer outra ação).
   */
  private async placeStop(p: Position): Promise<'ok' | 'refused' | 'unknown'> {
    const rules = this.rules[p.symbol]!;
    const qty = floorToStep(p.qty, rules.stepSize);
    const stop = floorToStep(p.stopPrice, rules.tickSize);
    p.stopSeq = (p.stopSeq ?? 0) + 1;
    try {
      const o = await this.o.client.signed<{ orderId: number }>('POST', '/api/v3/order', {
        symbol: p.symbol,
        side: 'SELL',
        type: 'STOP_LOSS',
        quantity: fmt(qty, rules.stepSize),
        stopPrice: fmt(stop, rules.tickSize),
        newClientOrderId: this.stopId(p),
        newOrderRespType: 'ACK',
      });
      p.stopOrderId = o.orderId;
      this.persist?.();
      return 'ok';
    } catch (err) {
      this.log(`ATENÇÃO: não consegui registrar o stop de ${p.symbol} na Binance (${explain(err)}). O robô vai vigiar o preço e vender se cair até ${stop}.`);
      this.persist?.();
      return isDefinitive(err) ? 'refused' : 'unknown';
    }
  }

  /** Procura na Binance o último stop enviado para esta posição (útil quando o envio ficou sem resposta). */
  private async adoptStop(p: Position): Promise<OrderView | null> {
    if (p.stopOrderId || !p.stopSeq) return null;
    try {
      const o = await this.query(p.symbol, { origClientOrderId: this.stopId(p) });
      if (ACTIVE.has(o.status)) {
        p.stopOrderId = o.orderId;
        this.persist?.();
      }
      return o;
    } catch (err) {
      if (codeOf(err) === -2013) return null;
      throw err;
    }
  }

  private stopId(p: Position): string {
    return `${p.clientId ?? 'tap'}-s${p.stopSeq ?? 0}`;
  }

  // ------------------------------------------------------------------ venda

  async sell(agentId: string, _quote: Quote | undefined, reason: CloseReason, now: number): Promise<ClosedTrade | null> {
    const p = this.state.positions[agentId];
    if (!p || !this.ready || this.state.pending?.[agentId]) return null;
    try {
      const last = await this.adoptStop(p);
      if (last?.status === 'FILLED') return await this.closeFromOrder(p, last, 'stop', now);
    } catch (err) {
      this.trouble(err, `não consegui conferir o stop de ${p.symbol}`);
      return null;
    }
    const stopOrderId = p.stopOrderId;
    if (stopOrderId) {
      try {
        await this.o.client.signed('DELETE', '/api/v3/order', { symbol: p.symbol, orderId: stopOrderId });
        p.stopOrderId = null;
        this.persist?.();
      } catch (err) {
        if (codeOf(err) !== -2011) {
          this.trouble(err, `não consegui cancelar o stop de ${p.symbol}`);
          return null;
        }
        // não cancelou: talvez o stop tenha acabado de ser executado
        try {
          const o = await this.query(p.symbol, { orderId: stopOrderId });
          if (o.status === 'FILLED') return await this.closeFromOrder(p, o, 'stop', now);
          if (ACTIVE.has(o.status)) return null;
          p.stopOrderId = null;
        } catch (e) {
          this.trouble(e, `não consegui conferir o stop de ${p.symbol}`);
          return null;
        }
      }
    }
    return this.marketSell(p, reason, now);
  }

  private async marketSell(p: Position, reason: CloseReason, now: number): Promise<ClosedTrade | null> {
    const rules = this.rules[p.symbol]!;
    let free: number;
    try {
      free = await this.freeBalance(rules.base);
    } catch (err) {
      this.trouble(err, `não consegui ler o saldo de ${rules.base}`);
      if (!p.stopOrderId) await this.placeStop(p);
      return null;
    }
    const dust = this.state.dust![p.symbol]?.qty ?? 0;
    const qty = floorToStep(Math.min(p.qty + dust, free), rules.stepSize);
    if (qty < rules.minQty || qty < p.qty * 0.5) return this.closeExternal(p, now);

    const clientId = `${p.clientId ?? 'tap'}-x${(now % 1_000_000).toString(36)}`;
    this.state.pending![p.agentId] = { clientId, symbol: p.symbol, side: 'SELL', stopPrice: p.stopPrice, reason, at: now };
    this.persist?.();
    try {
      const order = await this.o.client.signed<OrderView>('POST', '/api/v3/order', {
        symbol: p.symbol,
        side: 'SELL',
        type: 'MARKET',
        quantity: fmt(qty, rules.stepSize),
        newClientOrderId: clientId,
        newOrderRespType: 'FULL',
      });
      delete this.state.pending![p.agentId];
      return await this.closeFromOrder(p, order, reason, now);
    } catch (err) {
      if (isDefinitive(err)) {
        delete this.state.pending![p.agentId];
        this.trouble(err, `venda de ${p.symbol} recusada`);
        if (!p.stopOrderId) await this.placeStop(p);
        return null;
      }
      this.trouble(err, `venda de ${p.symbol} sem resposta; conferindo no próximo ciclo`);
      return null;
    }
  }

  /** Fecha a posição com o que a Binance executou de fato; a parte que não deu para vender vira sobra. */
  private async closeFromOrder(p: Position, order: OrderView, reason: CloseReason, now: number): Promise<ClosedTrade | null> {
    const rules = this.rules[p.symbol]!;
    const sold = num(order.executedQty);
    const proceeds = num(order.cummulativeQuoteQty);
    if (sold <= 0) return null;
    const exit = proceeds / sold;
    const fee = this.fees(await this.fillsOf(p.symbol, order), rules.base, proceeds);
    const feeUsdt = fee.usdt + fee.inBase * exit;
    const net = proceeds - feeUsdt;

    const positionCost = p.qty * p.entryPrice + p.entryFee;
    const d = (this.state.dust![p.symbol] ??= { qty: 0, cost: 0 });
    let costSold: number;
    if (sold >= p.qty) {
      const fromDust = Math.min(sold - p.qty, d.qty);
      const dustCost = d.qty > 0 ? (d.cost * fromDust) / d.qty : 0;
      costSold = positionCost + dustCost;
      d.qty -= fromDust;
      d.cost -= dustCost;
    } else {
      const left = p.qty - sold;
      const leftCost = (positionCost * left) / p.qty;
      costSold = positionCost - leftCost;
      d.qty += left;
      d.cost += leftCost;
    }
    if (d.qty <= 1e-12) delete this.state.dust![p.symbol];

    this.state.cash += net;
    delete this.state.positions[p.agentId];
    const trade: ClosedTrade = {
      id: `b-${order.orderId}`,
      agentId: p.agentId,
      symbol: p.symbol,
      qty: sold,
      entryPrice: p.entryPrice,
      exitPrice: Number(exit.toPrecision(10)),
      fees: p.entryFee + feeUsdt,
      pnl: net - costSold,
      openedAt: p.openedAt,
      closedAt: now,
      reason,
    };
    recordClose(this.state, trade);
    this.persist?.();
    return trade;
  }

  /** As moedas da posição não estão mais na conta (vendidas pelo app, por exemplo): fecha com valor estimado. */
  private closeExternal(p: Position, now: number): ClosedTrade {
    const bid = this.lastQuotes[p.symbol]?.bid ?? p.entryPrice;
    const net = p.qty * bid * (1 - this.o.feeRate);
    const trade: ClosedTrade = {
      id: `b-ext-${now}`,
      agentId: p.agentId,
      symbol: p.symbol,
      qty: p.qty,
      entryPrice: p.entryPrice,
      exitPrice: bid,
      fees: p.entryFee + p.qty * bid * this.o.feeRate,
      pnl: net - (p.qty * p.entryPrice + p.entryFee),
      openedAt: p.openedAt,
      closedAt: now,
      reason: 'external',
    };
    this.log(`A posição de ${p.symbol} não está mais na sua conta Binance (vendida fora do robô?). Fechada com valor ESTIMADO pelo preço atual.`);
    this.state.cash += net;
    delete this.state.positions[p.agentId];
    recordClose(this.state, trade);
    this.persist?.();
    return trade;
  }

  // ------------------------------------------------------------------ conferência

  async sync(quotes: Record<string, Quote>, now: number): Promise<ClosedTrade[]> {
    Object.assign(this.lastQuotes, quotes);
    if (!this.ready) return [];
    const out: ClosedTrade[] = [];
    let failed = false;

    for (const [agentId, pend] of Object.entries(this.state.pending ?? {})) {
      try {
        const o = await this.query(pend.symbol, { origClientOrderId: pend.clientId });
        if (ACTIVE.has(o.status)) continue;
        delete this.state.pending![agentId];
        const executed = num(o.executedQty) > 0;
        if (pend.side === 'BUY') {
          if (executed) {
            const r = await this.openFromOrder(agentId, pend.symbol, o, pend.stopPrice, now);
            this.log(r.ok ? `Compra de ${pend.symbol} sem resposta foi encontrada na Binance e recebeu o stop.` : `Compra de ${pend.symbol}: ${r.reason}`);
          }
        } else {
          const p = this.state.positions[agentId];
          if (p && executed) {
            const t = await this.closeFromOrder(p, o, pend.reason ?? 'signal', now);
            if (t) out.push(t);
          } else if (p && !p.stopOrderId) await this.placeStop(p);
        }
        this.persist?.();
      } catch (err) {
        if (codeOf(err) === -2013 && now - pend.at > PENDING_GRACE_MS) {
          delete this.state.pending![agentId];
          this.log(`Ordem ${pend.clientId} (${pend.side} ${pend.symbol}) não chegou à Binance; nada foi executado.`);
          const p = this.state.positions[agentId];
          if (p && !p.stopOrderId) await this.placeStop(p);
          this.persist?.();
        } else if (codeOf(err) !== -2013) {
          failed = true;
          this.trouble(err, `não consegui conferir a ordem ${pend.clientId}`);
        }
      }
    }

    for (const p of Object.values(this.state.positions)) {
      if (this.state.pending?.[p.agentId]) continue;
      try {
        if (p.stopOrderId) {
          const o = await this.query(p.symbol, { orderId: p.stopOrderId });
          if (o.status === 'FILLED' || (DONE.has(o.status) && num(o.executedQty) > 0)) {
            const t = await this.closeFromOrder(p, o, 'stop', now);
            if (t) out.push(t);
            continue;
          }
          if (!DONE.has(o.status)) continue;
          this.log(`O stop de ${p.symbol} foi cancelado fora do robô (status ${o.status}). Registrando outro.`);
          p.stopOrderId = null;
        }
        const t = await this.recover(p, quotes, now);
        if (t) out.push(t);
      } catch (err) {
        failed = true;
        this.trouble(err, `não consegui conferir a posição de ${p.symbol}`);
      }
    }
    if (!failed) this.status = 'UP';
    return out;
  }

  /** Posição sem stop na Binance: adota o stop se ele chegou lá, vende se o preço já passou, ou registra de novo. */
  private async recover(p: Position, quotes: Record<string, Quote>, now: number): Promise<ClosedTrade | null> {
    const last = await this.adoptStop(p);
    if (p.stopOrderId) return null;
    if (last?.status === 'FILLED') return this.closeFromOrder(p, last, 'stop', now);
    const q = quotes[p.symbol];
    if (q && q.bid <= p.stopPrice) return this.marketSell(p, 'stop', now);
    // só conclui que as moedas sumiram depois de uma recusa clara da Binance
    if ((await this.placeStop(p)) !== 'refused') return null;
    const rules = this.rules[p.symbol]!;
    const free = await this.freeBalance(rules.base);
    return free < p.qty * 0.5 ? this.closeExternal(p, now) : null;
  }

  // ------------------------------------------------------------------ emergência

  /** Cancela ordens abertas criadas pelo robô (identificador começa com "tap-"). Ordens suas ficam. */
  async cancelBotOrders(): Promise<number> {
    let n = 0;
    for (const symbol of this.o.symbols) {
      const open = await this.o.client.signed<{ orderId: number; clientOrderId: string }[]>('GET', '/api/v3/openOrders', { symbol });
      for (const o of open) {
        if (!o.clientOrderId.startsWith('tap-')) continue;
        await this.o.client.signed('DELETE', '/api/v3/order', { symbol, orderId: o.orderId });
        n += 1;
      }
    }
    for (const p of Object.values(this.state.positions)) p.stopOrderId = null;
    this.persist?.();
    return n;
  }
}
