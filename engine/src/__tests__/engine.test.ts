import { describe, expect, it } from 'vitest';
import type { OfficeMessage } from '../../../frontend/src/office3d/realtime/contract';
import { parseMessage } from '../../../frontend/src/office3d/realtime/guards';
import { TradingEngine } from '../agents/tradingEngine';
import { DEFAULT_RISK, type EngineConfig } from '../config';
import { INTERVAL_MS, type Candle, type Interval, type MarketData, type Quote, type SymbolRules } from '../market/types';
import { MemoryStore } from '../store';

const T0 = Date.UTC(2026, 11, 9, 12, 0, 30);
const FIVE = 300_000;

/** Mercado de teste: ETH cai 3% a cada vela de 5 min; o resto fica parado. */
class FakeMarket implements MarketData {
  now = T0;
  fail = false;
  rulesCalls = 0;
  price(symbol: string, t: number): number {
    if (symbol === 'ETHUSDT') return 1500 * 0.97 ** Math.floor((t - T0) / FIVE);
    return { BTCUSDT: 50_000, SOLUSDT: 100, BNBUSDT: 600, XRPUSDT: 0.5 }[symbol] ?? 1;
  }
  async candles(symbol: string, interval: Interval, limit: number): Promise<Candle[]> {
    if (this.fail) throw new Error('rede fora');
    const step = INTERVAL_MS[interval];
    const current = Math.floor(this.now / step) * step;
    return Array.from({ length: limit }, (_, i) => {
      const openTime = current - (limit - 1 - i) * step;
      const close = this.price(symbol, Math.min(openTime + step - 1, this.now));
      const open = this.price(symbol, openTime - 1);
      return { openTime, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 1, closeTime: openTime + step - 1 };
    });
  }
  async quotes(symbols: string[]): Promise<Record<string, Quote>> {
    if (this.fail) throw new Error('rede fora');
    return Object.fromEntries(symbols.map((s) => [s, { bid: this.price(s, this.now) * 0.9999, ask: this.price(s, this.now) * 1.0001, at: this.now }]));
  }
  async rules(symbols: string[]): Promise<Record<string, SymbolRules>> {
    this.rulesCalls += 1;
    return Object.fromEntries(symbols.map((s) => [s, { stepSize: 0.0001, minQty: 0.0001, minNotional: 5 }]));
  }
}

const cfg: EngineConfig = {
  host: '127.0.0.1',
  port: 0,
  officePassword: null,
  initialBalance: 100,
  currency: 'USDT',
  feeRate: 0.001,
  tickMs: 1000,
  labIntervalMs: 1000,
  dataUrl: '',
  dataDir: '',
  staticDir: '',
  goalPctOfAllocation: 0.03,
  risk: DEFAULT_RISK,
};

function setup(store = new MemoryStore()) {
  const market = new FakeMarket();
  const messages: OfficeMessage[] = [];
  const engine = new TradingEngine({ market, cfg, store, emit: (m) => messages.push(m), now: () => market.now, labDelayMs: 0 });
  return { market, messages, engine, store };
}

const ofType = (msgs: OfficeMessage[], type: OfficeMessage['type']) => msgs.filter((m) => m.type === type);

async function runUntil(env: ReturnType<typeof setup>, done: () => boolean, maxTicks = 60) {
  for (let i = 0; i < maxTicks && !done(); i++) {
    env.market.now += FIVE;
    await env.engine.tick();
  }
}

describe('TradingEngine', () => {
  it('every message it sends passes the office contract', async () => {
    const env = setup();
    await env.engine.init();
    await runUntil(env, () => ofType(env.messages, 'agent.suspended').length > 0);
    await env.engine.runLab();
    expect(env.messages.length).toBeGreaterThan(20);
    for (const m of env.messages) {
      expect(parseMessage(JSON.stringify(m), m.ts), m.type).not.toBeNull();
    }
    const snap = parseMessage(JSON.stringify(env.engine.snapshot()), new Date(T0).toISOString());
    if (snap?.type !== 'snapshot') throw new Error('snapshot inválido');
    expect(snap.payload.agents).toHaveLength(9);
    expect(snap.payload.mode).toBe('PAPER');
    expect(snap.payload.finance?.currency).toBe('USDT');
  });

  it('buys on a real signal, through the risk engine, and reports PAPER values', async () => {
    const env = setup();
    await env.engine.init();
    await runUntil(env, () => ofType(env.messages, 'trade.opened').length > 0);
    const opened = ofType(env.messages, 'trade.opened')[0]!;
    if (opened.type !== 'trade.opened') throw new Error();
    expect(opened.payload.agentId).toBe('ag-bruno');
    expect(opened.payload.finance?.currentBalance?.source).toBe('PAPER');
    expect(opened.payload.finance?.currentBalance?.value).toBeLessThan(100);
    expect(env.engine.broker.openCount()).toBe(1);
  });

  it('closes at the stop with a loss and books it on the agent', async () => {
    const env = setup();
    await env.engine.init();
    await runUntil(env, () => ofType(env.messages, 'trade.closed').length > 0);
    const closed = ofType(env.messages, 'trade.closed')[0]!;
    if (closed.type !== 'trade.closed') throw new Error();
    expect(closed.payload.pnl?.value).toBeLessThan(0);
    expect(closed.payload.agentStats?.pnl?.value).toBeLessThan(0);
  });

  it('suspends the agent at its daily loss limit, blocks it, then resumes after the cooldown', async () => {
    const env = setup();
    await env.engine.init();
    await runUntil(env, () => ofType(env.messages, 'agent.suspended').length > 0);
    expect(ofType(env.messages, 'risk.limit_reached').length).toBeGreaterThan(0);
    const opensBefore = ofType(env.messages, 'trade.opened').length;
    for (let i = 0; i < 6; i++) {
      env.market.now += FIVE;
      await env.engine.tick();
    }
    expect(ofType(env.messages, 'trade.opened').length).toBe(opensBefore);
    env.market.now += DEFAULT_RISK.agentSuspendMinutes * 60_000;
    await env.engine.tick();
    expect(ofType(env.messages, 'agent.resumed').length).toBe(1);
  });

  it('keeps equity = initial + realized + unrealized', async () => {
    const env = setup();
    await env.engine.init();
    await runUntil(env, () => ofType(env.messages, 'trade.closed').length >= 2);
    const f = env.engine.finance();
    expect(f.equity.value!).toBeCloseTo(100 + f.realizedPnl.value! + f.unrealizedPnl.value!, 1);
  });

  it('stops trading and shows DEGRADED when market data fails', async () => {
    const env = setup();
    await env.engine.init();
    await env.engine.tick();
    env.market.fail = true;
    env.market.now += FIVE;
    await env.engine.tick();
    env.market.now += FIVE;
    await env.engine.tick();
    const status = ofType(env.messages, 'system.status_changed').at(-1);
    expect(status?.type === 'system.status_changed' && status.payload.status).toBe('DEGRADED');
    const snap = env.engine.snapshot();
    if (snap.type !== 'snapshot') throw new Error();
    expect(snap.payload.agents.filter((a) => a.department === 'TRADING').every((a) => a.state === 'IDLE')).toBe(true);
  });

  it('restores the paper portfolio after a restart', async () => {
    const env = setup();
    await env.engine.init();
    await runUntil(env, () => ofType(env.messages, 'trade.closed').length > 0);
    await env.engine.tick();
    env.store.save(env.engine.saved());
    const again = setup(env.store);
    expect(again.engine.broker.state.cash).toBeCloseTo(env.engine.broker.state.cash, 8);
    expect(again.engine.broker.state.closedCount).toBe(env.engine.broker.state.closedCount);
  });

  it('rebuilding from saved state (Cloudflare wake-up) keeps rules, prices and does not re-announce', async () => {
    const env = setup();
    await env.engine.init();
    await env.engine.tick();
    env.store.save(env.engine.saved());
    const again = setup(env.store);
    again.market.now = env.market.now;
    await again.engine.init({ announce: false });
    expect(again.market.rulesCalls).toBe(0);
    expect(ofType(again.messages, 'agent.started_work')).toHaveLength(0);
    expect(again.engine.finance().equity.value).toBeCloseTo(env.engine.finance().equity.value!, 2);
  });

  it('the lab evaluates a strategy on history and counts it', async () => {
    const env = setup();
    await env.engine.runLab();
    await env.engine.runLab();
    const done = ofType(env.messages, 'simulation.completed');
    expect(done).toHaveLength(2);
    expect(done[1]!.type === 'simulation.completed' && done[1]!.payload.evaluatedTotal).toBe(2);
  });
});
