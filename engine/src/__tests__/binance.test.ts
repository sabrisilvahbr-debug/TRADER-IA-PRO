import { describe, expect, it } from 'vitest';
import { SYMBOLS } from '../agents/roster';
import { BinanceClient, BinanceError, explain, sign } from '../live/binanceClient';
import { BinanceVenue } from '../live/binanceVenue';
import type { Quote, SymbolRules } from '../market/types';
import { freshBrokerState } from '../venue/types';
import { FakeBinance, RULES } from './fakeBinance';

const RULES_BTC: SymbolRules = { stepSize: 0.00001, minQty: 0.00001, minNotional: 5 };

function setup(mode: 'LIVE' | 'TESTNET' = 'LIVE', cap = 50) {
  const fake = new FakeBinance();
  const logs: string[] = [];
  const client = new BinanceClient({ baseUrl: 'https://fake.binance', apiKey: fake.apiKey, apiSecret: fake.secret, fetch: fake.fetch, now: () => fake.serverTime });
  const venue = new BinanceVenue({ mode, client, state: freshBrokerState(cap), maxCapital: cap, symbols: SYMBOLS, feeRate: 0.001, log: (l) => logs.push(l) });
  const quote = (symbol: string): Quote => ({ bid: fake.prices[symbol]!, ask: fake.prices[symbol]!, at: fake.serverTime });
  const quotes = () => Object.fromEntries(SYMBOLS.map((s) => [s, quote(s)]));
  const buyBtc = (notional = 6, agentId = 'ag-ana') =>
    venue.buy({ agentId, symbol: 'BTCUSDT', quote: quote('BTCUSDT'), notional, rules: RULES_BTC, stopPrice: fake.prices.BTCUSDT! * 0.98, now: fake.serverTime });
  return { fake, venue, logs, quote, quotes, buyBtc };
}

const orderCalls = (fake: FakeBinance) => fake.calls.filter((c) => c.path === '/api/v3/order' && c.method === 'POST').map((c) => Object.fromEntries(c.params));

describe('Binance client', () => {
  it('signs exactly like the Binance documentation example', () => {
    const q = 'symbol=LTCBTC&side=BUY&type=LIMIT&timeInForce=GTC&quantity=1&price=0.1&recvWindow=5000&timestamp=1499827319559';
    expect(sign(q, 'NhqPtmdSJYdKjVHjA7PZj4Mge3R5YNiP1e3UZjInClVN65XAbvqqM6A7H5fATj0j')).toBe('c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71');
  });

  it('sends the key in the header, never in the URL, and the signature last', async () => {
    const { fake } = setup();
    const client = new BinanceClient({ baseUrl: 'https://fake.binance', apiKey: fake.apiKey, apiSecret: fake.secret, fetch: fake.fetch });
    await client.signed('GET', '/api/v3/account');
    const call = fake.calls.at(-1)!;
    expect([...call.params.keys()]).toEqual(['recvWindow', 'timestamp', 'signature']);
    expect(call.params.toString()).not.toContain(fake.apiKey);
    expect(call.params.toString()).not.toContain(fake.secret);
  });

  it('a timeout or 5xx is "unknown", a coded 4xx is a definitive refusal', async () => {
    const { fake } = setup();
    const client = new BinanceClient({ baseUrl: 'https://fake.binance', apiKey: fake.apiKey, apiSecret: fake.secret, fetch: fake.fetch });
    fake.failNext(() => true, 'network');
    const lost = await client.signed('GET', '/api/v3/account').catch((e: unknown) => e);
    expect(lost instanceof BinanceError && lost.definitive).toBe(false);
    fake.failNext(() => true, { status: 503, code: -1001, msg: 'Internal error' });
    const down = await client.signed('GET', '/api/v3/account').catch((e: unknown) => e);
    expect(down instanceof BinanceError && down.definitive).toBe(false);
    fake.failNext(() => true, { status: 400, code: -2010, msg: 'Account has insufficient balance for requested action.' });
    const refused = await client.signed('GET', '/api/v3/account').catch((e: unknown) => e);
    expect(refused instanceof BinanceError && refused.definitive).toBe(true);
    expect(explain(refused)).toBe('saldo insuficiente na Binance');
  });

  it('resyncs the clock and retries once when Binance says the timestamp is off', async () => {
    const { fake } = setup();
    const client = new BinanceClient({ baseUrl: 'https://fake.binance', apiKey: fake.apiKey, apiSecret: fake.secret, fetch: fake.fetch });
    fake.failNext((_m, path) => path === '/api/v3/account', { status: 400, code: -1021, msg: 'Timestamp for this request is outside of the recvWindow.' });
    await expect(client.signed('GET', '/api/v3/account')).resolves.toBeTruthy();
    expect(fake.calls.map((c) => c.path)).toEqual(['/api/v3/account', '/api/v3/time', '/api/v3/account']);
  });
});

describe('BinanceVenue: safety checks at start', () => {
  it('refuses a LIVE key that allows withdrawals', async () => {
    const { fake, venue } = setup();
    fake.restrictions.enableWithdrawals = true;
    await expect(venue.init()).rejects.toThrow(/saque/i);
  });

  it('refuses a LIVE key that is not restricted to your IP', async () => {
    const { fake, venue } = setup();
    fake.restrictions.ipRestrict = false;
    await expect(venue.init()).rejects.toThrow(/IP/);
  });

  it('refuses a key without spot trading permission', async () => {
    const { fake, venue } = setup();
    fake.canTrade = false;
    await expect(venue.init()).rejects.toThrow(/operar/i);
  });

  it('refuses to start when free USDT is below the cap', async () => {
    const { fake, venue } = setup('LIVE', 50);
    fake.balances.USDT!.free = 30;
    await expect(venue.init()).rejects.toThrow(/50/);
  });

  it('TESTNET skips the wallet endpoint, which does not exist there', async () => {
    const { fake, venue } = setup('TESTNET');
    await venue.init();
    expect(fake.calls.some((c) => c.path.startsWith('/sapi'))).toBe(false);
    expect(venue.health()).toBe('UP');
  });

  it('refuses to reuse a wallet that started with a different cap', async () => {
    const fake = new FakeBinance();
    const client = new BinanceClient({ baseUrl: 'https://fake.binance', apiKey: fake.apiKey, apiSecret: fake.secret, fetch: fake.fetch });
    const used = { ...freshBrokerState(50), closedCount: 3, realizedPnl: -0.2, cash: 49.8 };
    const venue = new BinanceVenue({ mode: 'LIVE', client, state: used, maxCapital: 80, symbols: SYMBOLS, feeRate: 0.001 });
    await expect(venue.init()).rejects.toThrow(/reset/);
  });
});

describe('BinanceVenue: orders', () => {
  it('buys at market with the amount in USDT and registers the stop on Binance', async () => {
    const { fake, venue, buyBtc } = setup();
    await venue.init();
    const res = await buyBtc(6);
    if (!res.ok) throw new Error(res.reason);
    const [buy, stop] = orderCalls(fake);
    expect(buy).toMatchObject({ symbol: 'BTCUSDT', side: 'BUY', type: 'MARKET', quoteOrderQty: '6.00' });
    expect(stop).toMatchObject({ symbol: 'BTCUSDT', side: 'SELL', type: 'STOP_LOSS', stopPrice: '49000.00' });
    // taxa cobrada em BTC: a posição tem o que sobrou; o stop usa o lote inteiro abaixo disso
    expect(res.position.qty).toBeCloseTo(0.00011988, 10);
    expect(stop!.quantity).toBe('0.00011');
    expect(fake.openOrders('BTCUSDT')).toHaveLength(1);
    expect(fake.bal('BTC').locked).toBeCloseTo(0.00011, 8);
    expect(venue.state.cash).toBeCloseTo(50 - 6, 1);
    expect(venue.position('ag-ana')?.stopOrderId).toBeTypeOf('number');
  });

  it('never spends more than the cap, even when the account holds much more', async () => {
    const { fake, venue, buyBtc } = setup('LIVE', 50);
    fake.balances.USDT!.free = 10_000;
    await venue.init();
    const res = await buyBtc(60);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.reason).toMatch(/teto/);
    expect(orderCalls(fake)).toHaveLength(0);
  });

  it('refuses a trade too small to carry a stop on Binance', async () => {
    const { fake, venue, buyBtc } = setup();
    await venue.init();
    const res = await buyBtc(5.05);
    expect(res.ok).toBe(false);
    expect(orderCalls(fake)).toHaveLength(0);
  });

  it('books the stop executed by Binance with the real proceeds', async () => {
    const { fake, venue, buyBtc, quotes } = setup();
    await venue.init();
    await buyBtc(6);
    fake.setPrice('BTCUSDT', 48_900);
    const closed = await venue.sync(quotes(), fake.serverTime);
    expect(closed).toHaveLength(1);
    expect(closed[0]!.reason).toBe('stop');
    expect(closed[0]!.pnl).toBeLessThan(0);
    expect(closed[0]!.exitPrice).toBe(48_900);
    expect(venue.openCount()).toBe(0);
    // a sobra abaixo do lote mínimo continua sendo sua: não entra como prejuízo
    expect(closed[0]!.pnl).toBeGreaterThan(-0.2);
    expect(venue.state.dust?.BTCUSDT?.qty).toBeCloseTo(0.00000988, 10);
    const q = quotes();
    expect(venue.equity(q)).toBeCloseTo(50 + venue.state.realizedPnl + venue.unrealized(q), 8);
  });

  it('sells the leftover coins together with the next exit of the same coin', async () => {
    const { fake, venue, buyBtc, quote, quotes } = setup();
    await venue.init();
    await buyBtc(6);
    fake.setPrice('BTCUSDT', 48_900);
    await venue.sync(quotes(), fake.serverTime);
    fake.setPrice('BTCUSDT', 50_000);
    await buyBtc(6);
    const trade = await venue.sell('ag-ana', quote('BTCUSDT'), 'signal', fake.serverTime);
    expect(trade?.qty).toBe(0.00012);
    expect(venue.state.dust?.BTCUSDT?.qty).toBeLessThan(0.00001);
  });

  it('sells on a signal: cancels the stop first, then sells at market', async () => {
    const { fake, venue, buyBtc, quote } = setup();
    await venue.init();
    await buyBtc(6);
    fake.setPrice('BTCUSDT', 51_000);
    const trade = await venue.sell('ag-ana', quote('BTCUSDT'), 'signal', fake.serverTime);
    expect(trade?.pnl).toBeGreaterThan(0);
    const seq = fake.calls.filter((c) => c.path === '/api/v3/order' && c.method !== 'GET').map((c) => `${c.method} ${c.params.get('type') ?? ''}`);
    expect(seq).toEqual(['POST MARKET', 'POST STOP_LOSS', 'DELETE ', 'POST MARKET']);
    expect(fake.openOrders()).toHaveLength(0);
    expect(fake.bal('BTC').free + fake.bal('BTC').locked).toBeLessThan(0.00001);
  });

  it('only ever sells what the robot bought, never your own coins', async () => {
    const { fake, venue, buyBtc, quote } = setup();
    fake.balances.BTC = { free: 1, locked: 0 };
    await venue.init();
    await buyBtc(6);
    await venue.sell('ag-ana', quote('BTCUSDT'), 'signal', fake.serverTime);
    expect(fake.bal('BTC').free).toBeGreaterThanOrEqual(1);
  });

  it('if the stop cannot be registered, it watches the price and sells at the stop', async () => {
    const { fake, venue, buyBtc, quotes, logs } = setup();
    await venue.init();
    const isStop = (_m: string, path: string, p: URLSearchParams) => path === '/api/v3/order' && p.get('type') === 'STOP_LOSS';
    fake.failNext(isStop, { status: 400, code: -1013, msg: 'Filter failure: PERCENT_PRICE_BY_SIDE' });
    fake.failNext(isStop, { status: 400, code: -1013, msg: 'Filter failure: PERCENT_PRICE_BY_SIDE' });
    const res = await buyBtc(6);
    expect(res.ok).toBe(true);
    expect(venue.position('ag-ana')?.stopOrderId ?? null).toBeNull();
    expect(logs.join('\n')).toMatch(/stop/i);
    fake.prices.BTCUSDT = 48_800; // sem stop na Binance, nada dispara sozinho
    const closed = await venue.sync(quotes(), fake.serverTime);
    expect(closed.map((t) => t.reason)).toEqual(['stop']);
    expect(venue.openCount()).toBe(0);
  });

  it('a stop that failed once is registered again on the next check', async () => {
    const { fake, venue, buyBtc, quotes } = setup();
    await venue.init();
    fake.failNext((_m, path, p) => path === '/api/v3/order' && p.get('type') === 'STOP_LOSS', { status: 400, code: -1013, msg: 'Filter failure' });
    await buyBtc(6);
    await venue.sync(quotes(), fake.serverTime);
    expect(venue.position('ag-ana')?.stopOrderId).toBeTypeOf('number');
    expect(fake.openOrders('BTCUSDT')).toHaveLength(1);
  });

  it('a stop whose answer got lost is found before selling (books stay right)', async () => {
    const { fake, venue, buyBtc, quote } = setup();
    await venue.init();
    fake.failNext((_m, path, p) => path === '/api/v3/order' && p.get('type') === 'STOP_LOSS', 'network-after');
    await buyBtc(6);
    expect(venue.position('ag-ana')?.stopOrderId ?? null).toBeNull();
    expect(fake.openOrders('BTCUSDT')).toHaveLength(1); // o stop chegou à Binance
    fake.setPrice('BTCUSDT', 51_000);
    const trade = await venue.sell('ag-ana', quote('BTCUSDT'), 'signal', fake.serverTime);
    expect(trade?.reason).toBe('signal');
    expect(trade?.qty).toBe(0.00011);
    expect(fake.openOrders()).toHaveLength(0);
  });

  it('a buy whose answer got lost is found on the next check and gets its stop', async () => {
    const { fake, venue, buyBtc, quotes } = setup();
    await venue.init();
    fake.failNext((m, path, p) => m === 'POST' && path === '/api/v3/order' && p.get('side') === 'BUY', 'network-after');
    const res = await buyBtc(6);
    expect(res.ok).toBe(false);
    expect(Object.keys(venue.state.pending ?? {})).toEqual(['ag-ana']);
    await venue.sync(quotes(), fake.serverTime);
    expect(venue.state.pending?.['ag-ana']).toBeUndefined();
    expect(venue.position('ag-ana')?.qty).toBeCloseTo(0.00011988, 10);
    expect(fake.openOrders('BTCUSDT')).toHaveLength(1);
  });

  it('a buy that never reached Binance is dropped after a while, without buying', async () => {
    const { fake, venue, buyBtc, quotes } = setup();
    await venue.init();
    fake.failNext((m, path) => m === 'POST' && path === '/api/v3/order', 'network');
    await buyBtc(6);
    fake.serverTime += 45_000;
    await venue.sync(quotes(), fake.serverTime);
    expect(venue.state.pending?.['ag-ana']).toBeUndefined();
    expect(venue.openCount()).toBe(0);
    expect(venue.state.cash).toBe(50);
  });

  it('a refused order leaves nothing pending', async () => {
    const { fake, venue, buyBtc } = setup();
    await venue.init();
    fake.failNext((m, path) => m === 'POST' && path === '/api/v3/order', { status: 400, code: -2010, msg: 'Account has insufficient balance for requested action.' });
    const res = await buyBtc(6);
    expect(!res.ok && res.reason).toBe('saldo insuficiente na Binance');
    expect(venue.state.pending?.['ag-ana']).toBeUndefined();
  });

  it('notices a stop canceled in the Binance app and registers a new one', async () => {
    const { fake, venue, buyBtc, quotes } = setup();
    await venue.init();
    await buyBtc(6);
    const stop = fake.openOrders('BTCUSDT')[0]!;
    stop.status = 'CANCELED';
    fake.bal('BTC').locked = 0;
    fake.bal('BTC').free = 0.00011988;
    await venue.sync(quotes(), fake.serverTime);
    expect(fake.openOrders('BTCUSDT')).toHaveLength(1);
    expect(venue.position('ag-ana')?.stopOrderId).not.toBe(stop.orderId);
  });

  it('cancels only the robot orders, never yours', async () => {
    const { fake, venue, buyBtc } = setup();
    await venue.init();
    await buyBtc(6);
    fake.addUserOrder('BTCUSDT', 'web_minha_ordem');
    const n = await venue.cancelBotOrders();
    expect(n).toBe(1);
    expect(fake.openOrders('BTCUSDT').map((o) => o.clientOrderId)).toEqual(['web_minha_ordem']);
  });

  it('counts fees paid in USDT or BNB as cost', async () => {
    const { fake, venue, buyBtc, quotes } = setup();
    fake.buyFeeAsset = 'BNB';
    fake.balances.BNB = { free: 1, locked: 0 };
    await venue.init();
    await venue.sync(quotes(), fake.serverTime); // aprende o preço do BNB
    const res = await buyBtc(6);
    if (!res.ok) throw new Error(res.reason);
    expect(res.position.qty).toBe(0.00012);
    expect(res.cost).toBeGreaterThan(6 * 0.99);
    expect(res.fee).toBeGreaterThan(0);
  });
});

describe('fake exchange sanity', () => {
  it('uses the real tick and lot sizes', () => {
    expect(RULES.BTCUSDT).toMatchObject({ tick: 0.01, step: 0.00001 });
  });
});
