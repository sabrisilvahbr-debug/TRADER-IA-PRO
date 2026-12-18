import { sign, type FetchLike, type FetchResponse } from '../live/binanceClient';

/**
 * Binance de mentira para os testes: confere assinatura e chave, executa ordens a mercado,
 * guarda ordens de stop e as dispara quando o preço cai. Imita os códigos de erro reais.
 */

interface Order {
  symbol: string;
  orderId: number;
  clientOrderId: string;
  side: 'BUY' | 'SELL';
  type: string;
  status: string;
  origQty: number;
  executedQty: number;
  cummulativeQuoteQty: number;
  stopPrice: number;
}
interface Trade {
  symbol: string;
  orderId: number;
  price: number;
  qty: number;
  commission: number;
  commissionAsset: string;
}
type Failure = { match: (method: string, path: string, p: URLSearchParams) => boolean; kind: 'network' | 'network-after' | { status: number; code: number; msg: string } };

export const RULES: Record<string, { tick: number; step: number; base: string }> = {
  BTCUSDT: { tick: 0.01, step: 0.00001, base: 'BTC' },
  ETHUSDT: { tick: 0.01, step: 0.0001, base: 'ETH' },
  SOLUSDT: { tick: 0.01, step: 0.001, base: 'SOL' },
  BNBUSDT: { tick: 0.1, step: 0.001, base: 'BNB' },
  XRPUSDT: { tick: 0.0001, step: 0.1, base: 'XRP' },
};
const FEE = 0.001;
const r8 = (n: number) => Math.round(n * 1e8) / 1e8;
const isMultiple = (v: number, step: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;

export class FakeBinance {
  readonly apiKey = 'K'.repeat(64);
  readonly secret = 'S'.repeat(64);
  serverTime = Date.UTC(2026, 11, 10, 12, 0, 0);
  prices: Record<string, number> = { BTCUSDT: 50_000, ETHUSDT: 1500, SOLUSDT: 100, BNBUSDT: 600, XRPUSDT: 0.5 };
  balances: Record<string, { free: number; locked: number }> = { USDT: { free: 1000, locked: 0 } };
  restrictions = {
    ipRestrict: true,
    enableReading: true,
    enableWithdrawals: false,
    enableInternalTransfer: false,
    permitsUniversalTransfer: false,
    enableSpotAndMarginTrading: true,
    enableMargin: false,
    enableFutures: false,
  };
  canTrade = true;
  /** Em que moeda a taxa da compra é cobrada. */
  buyFeeAsset: 'base' | 'USDT' | 'BNB' = 'base';
  orders = new Map<number, Order>();
  trades: Trade[] = [];
  calls: { method: string; path: string; params: URLSearchParams }[] = [];
  failures: Failure[] = [];
  private nextId = 1000;

  /** A próxima chamada que bater com `match` falha do jeito pedido. */
  failNext(match: Failure['match'], kind: Failure['kind']) {
    this.failures.push({ match, kind });
  }

  bal(asset: string) {
    return (this.balances[asset] ??= { free: 0, locked: 0 });
  }

  openOrders(symbol?: string): Order[] {
    return [...this.orders.values()].filter((o) => o.status === 'NEW' && (!symbol || o.symbol === symbol));
  }

  /** Move o preço; stops de venda com preço de disparo alcançado viram venda a mercado. */
  setPrice(symbol: string, price: number) {
    this.prices[symbol] = price;
    for (const o of this.openOrders(symbol)) {
      if (o.type === 'STOP_LOSS' && price <= o.stopPrice) {
        const b = this.bal(RULES[symbol]!.base);
        b.locked = r8(b.locked - o.origQty);
        this.fillSell(o, o.origQty);
      }
    }
  }

  /** Ordem aberta criada pelo próprio usuário no app (o robô nunca pode mexer nela). */
  addUserOrder(symbol: string, clientOrderId: string) {
    const o: Order = { symbol, orderId: this.nextId++, clientOrderId, side: 'SELL', type: 'LIMIT', status: 'NEW', origQty: 1, executedQty: 0, cummulativeQuoteQty: 0, stopPrice: 0 };
    this.orders.set(o.orderId, o);
    return o;
  }

  private fillSell(o: Order, qty: number) {
    const price = this.prices[o.symbol]!;
    const proceeds = r8(qty * price);
    const fee = r8(proceeds * FEE);
    this.bal('USDT').free = r8(this.bal('USDT').free + proceeds - fee);
    o.status = 'FILLED';
    o.executedQty = qty;
    o.cummulativeQuoteQty = proceeds;
    this.trades.push({ symbol: o.symbol, orderId: o.orderId, price, qty, commission: fee, commissionAsset: 'USDT' });
  }

  private json(status: number, body: unknown): FetchResponse {
    const text = JSON.stringify(body);
    return { status, ok: status >= 200 && status < 300, text: async () => text };
  }

  private err(status: number, code: number, msg: string) {
    return this.json(status, { code, msg });
  }

  private view(o: Order) {
    return {
      symbol: o.symbol,
      orderId: o.orderId,
      clientOrderId: o.clientOrderId,
      status: o.status,
      type: o.type,
      side: o.side,
      origQty: String(o.origQty),
      executedQty: String(o.executedQty),
      cummulativeQuoteQty: String(o.cummulativeQuoteQty),
      stopPrice: String(o.stopPrice),
    };
  }

  fetch: FetchLike = async (url, init) => {
    const u = new URL(url);
    const path = u.pathname;
    const p = u.searchParams;
    const method = init.method;
    this.calls.push({ method, path, params: p });

    const fail = this.failures.find((f) => f.match(method, path, p));
    if (fail) this.failures.splice(this.failures.indexOf(fail), 1);
    if (fail?.kind === 'network') throw new TypeError('fetch failed');
    if (fail && typeof fail.kind === 'object') return this.err(fail.kind.status, fail.kind.code, fail.kind.msg);

    const res = this.route(method, path, p, init.headers, u.search.slice(1));
    if (fail?.kind === 'network-after') throw new TypeError('fetch failed');
    return res;
  };

  private route(method: string, path: string, p: URLSearchParams, headers: Record<string, string>, rawQuery: string): FetchResponse {
    if (path === '/api/v3/time') return this.json(200, { serverTime: this.serverTime });
    if (path === '/api/v3/exchangeInfo') {
      const wanted = JSON.parse(p.get('symbols') ?? '[]') as string[];
      return this.json(200, {
        symbols: wanted.map((s) => ({
          symbol: s,
          status: 'TRADING',
          baseAsset: RULES[s]!.base,
          quoteAsset: 'USDT',
          orderTypes: ['LIMIT', 'MARKET', 'STOP_LOSS', 'STOP_LOSS_LIMIT'],
          quoteOrderQtyMarketAllowed: true,
          filters: [
            { filterType: 'PRICE_FILTER', tickSize: RULES[s]!.tick.toFixed(8) },
            { filterType: 'LOT_SIZE', stepSize: RULES[s]!.step.toFixed(8), minQty: RULES[s]!.step.toFixed(8) },
            { filterType: 'NOTIONAL', minNotional: '5.00000000' },
          ],
        })),
      });
    }

    // daqui em diante: endpoints assinados
    if (headers['X-MBX-APIKEY'] !== this.apiKey) return this.err(401, -2015, 'Invalid API-key, IP, or permissions for action.');
    const i = rawQuery.lastIndexOf('&signature=');
    if (i < 0 || sign(rawQuery.slice(0, i), this.secret) !== rawQuery.slice(i + 11)) return this.err(400, -1022, 'Signature for this request is not valid.');
    if (!p.get('timestamp')) return this.err(400, -1102, "Mandatory parameter 'timestamp' was not sent.");

    if (path === '/sapi/v1/account/apiRestrictions') return this.json(200, this.restrictions);
    if (path === '/api/v3/account') {
      return this.json(200, {
        canTrade: this.canTrade,
        accountType: 'SPOT',
        balances: Object.entries(this.balances).map(([asset, b]) => ({ asset, free: String(b.free), locked: String(b.locked) })),
      });
    }
    if (path === '/api/v3/openOrders') return this.json(200, this.openOrders(p.get('symbol') ?? undefined).map((o) => this.view(o)));
    if (path === '/api/v3/myTrades') {
      const id = Number(p.get('orderId'));
      return this.json(200, this.trades.filter((t) => t.orderId === id).map((t) => ({ ...t, price: String(t.price), qty: String(t.qty), commission: String(t.commission) })));
    }
    if (path === '/api/v3/order' && method === 'GET') {
      const o = p.get('orderId') ? this.orders.get(Number(p.get('orderId'))) : [...this.orders.values()].find((x) => x.clientOrderId === p.get('origClientOrderId'));
      return o ? this.json(200, this.view(o)) : this.err(400, -2013, 'Order does not exist.');
    }
    if (path === '/api/v3/order' && method === 'DELETE') {
      const o = this.orders.get(Number(p.get('orderId')));
      if (!o || o.status !== 'NEW') return this.err(400, -2011, 'Unknown order sent.');
      o.status = 'CANCELED';
      const b = this.bal(RULES[o.symbol]!.base);
      b.locked = r8(b.locked - o.origQty);
      b.free = r8(b.free + o.origQty);
      return this.json(200, this.view(o));
    }
    if (path === '/api/v3/order' && method === 'POST') return this.newOrder(p);
    return this.err(404, -1000, `rota desconhecida ${method} ${path}`);
  }

  private newOrder(p: URLSearchParams): FetchResponse {
    const symbol = p.get('symbol')!;
    const rule = RULES[symbol]!;
    const price = this.prices[symbol]!;
    const side = p.get('side') as 'BUY' | 'SELL';
    const type = p.get('type')!;
    const clientOrderId = p.get('newClientOrderId') ?? `auto-${this.nextId}`;
    if (this.openOrders().some((o) => o.clientOrderId === clientOrderId)) return this.err(400, -2010, 'Duplicate order sent.');
    const o: Order = { symbol, orderId: this.nextId++, clientOrderId, side, type, status: 'NEW', origQty: 0, executedQty: 0, cummulativeQuoteQty: 0, stopPrice: 0 };
    const base = this.bal(rule.base);
    const usdt = this.bal('USDT');

    if (type === 'MARKET' && side === 'BUY') {
      const quote = Number(p.get('quoteOrderQty'));
      const qty = Math.floor(quote / price / rule.step + 1e-9) * rule.step;
      const cost = r8(qty * price);
      if (usdt.free < cost) return this.err(400, -2010, 'Account has insufficient balance for requested action.');
      usdt.free = r8(usdt.free - cost);
      let commission = r8(qty * FEE);
      let asset = rule.base;
      if (this.buyFeeAsset === 'base') base.free = r8(base.free + qty - commission);
      else {
        base.free = r8(base.free + qty);
        if (this.buyFeeAsset === 'USDT') {
          commission = r8(cost * FEE);
          asset = 'USDT';
          usdt.free = r8(usdt.free - commission);
        } else {
          commission = r8((cost * FEE) / this.prices.BNBUSDT!);
          asset = 'BNB';
          this.bal('BNB').free = r8(this.bal('BNB').free - commission);
        }
      }
      Object.assign(o, { status: 'FILLED', origQty: r8(qty), executedQty: r8(qty), cummulativeQuoteQty: cost });
      this.orders.set(o.orderId, o);
      this.trades.push({ symbol, orderId: o.orderId, price, qty: r8(qty), commission, commissionAsset: asset });
      return this.json(200, { ...this.view(o), fills: [{ price: String(price), qty: String(r8(qty)), commission: String(commission), commissionAsset: asset }] });
    }

    const qty = Number(p.get('quantity'));
    if (!isMultiple(qty, rule.step)) return this.err(400, -1013, 'Filter failure: LOT_SIZE');
    if (base.free < qty - 1e-12) return this.err(400, -2010, 'Account has insufficient balance for requested action.');

    if (type === 'MARKET' && side === 'SELL') {
      if (qty * price < 5) return this.err(400, -1013, 'Filter failure: NOTIONAL');
      base.free = r8(base.free - qty);
      o.origQty = qty;
      this.orders.set(o.orderId, o);
      this.fillSell(o, qty);
      const t = this.trades.at(-1)!;
      return this.json(200, { ...this.view(o), fills: [{ price: String(t.price), qty: String(t.qty), commission: String(t.commission), commissionAsset: t.commissionAsset }] });
    }

    if (type === 'STOP_LOSS' && side === 'SELL') {
      const stopPrice = Number(p.get('stopPrice'));
      if (!isMultiple(stopPrice, rule.tick)) return this.err(400, -1013, 'Filter failure: PRICE_FILTER');
      if (qty * stopPrice < 5) return this.err(400, -1013, 'Filter failure: NOTIONAL');
      if (stopPrice >= price) return this.err(400, -2010, 'Order would immediately trigger.');
      base.free = r8(base.free - qty);
      base.locked = r8(base.locked + qty);
      Object.assign(o, { origQty: qty, stopPrice });
      this.orders.set(o.orderId, o);
      return this.json(200, { symbol, orderId: o.orderId, clientOrderId, transactTime: this.serverTime });
    }
    return this.err(400, -1116, 'Invalid orderType.');
  }
}
