import { describe, expect, it } from 'vitest';
import type { OfficeMessage } from '../../../frontend/src/office3d/realtime/contract';
import { parseMessage } from '../../../frontend/src/office3d/realtime/guards';
import { SYMBOLS } from '../agents/roster';
import { TradingEngine } from '../agents/tradingEngine';
import { BinanceClient } from '../live/binanceClient';
import { BinanceVenue } from '../live/binanceVenue';
import { MemoryStore } from '../store';
import { freshBrokerState } from '../venue/types';
import { FakeBinance } from './fakeBinance';
import { cfg, FakeMarket, FIVE } from './fakeMarket';

function setup(mode: 'LIVE' | 'TESTNET' | 'PAPER') {
  const market = new FakeMarket();
  const fake = new FakeBinance();
  const messages: OfficeMessage[] = [];
  const logs: string[] = [];
  const sync = () => {
    fake.serverTime = market.now;
    for (const s of SYMBOLS) fake.setPrice(s, market.price(s, market.now));
  };
  sync();
  const venue =
    mode === 'PAPER'
      ? undefined
      : new BinanceVenue({
          mode,
          client: new BinanceClient({ baseUrl: 'https://fake.binance', apiKey: fake.apiKey, apiSecret: fake.secret, fetch: fake.fetch, now: () => market.now }),
          state: freshBrokerState(100),
          maxCapital: 100,
          symbols: SYMBOLS,
          feeRate: 0.001,
          log: (l) => logs.push(l),
        });
  const engine = new TradingEngine({ market, cfg, store: new MemoryStore(), venue, emit: (m) => messages.push(m), now: () => market.now, labDelayMs: 0, log: (l) => logs.push(l) });
  const step = async () => {
    market.now += FIVE;
    sync();
    await engine.tick();
  };
  const runUntil = async (done: () => boolean, max = 60) => {
    for (let i = 0; i < max && !done(); i++) await step();
  };
  return { market, fake, engine, messages, logs, step, runUntil };
}

const ofType = (msgs: OfficeMessage[], type: OfficeMessage['type']) => msgs.filter((m) => m.type === type);

describe('TradingEngine on Binance', () => {
  it('LIVE: buys on Binance with a stop there, books the stop, and labels every value REAL', async () => {
    const env = setup('LIVE');
    await env.engine.init();
    await env.runUntil(() => ofType(env.messages, 'trade.opened').length > 0);
    const opened = ofType(env.messages, 'trade.opened')[0];
    if (opened?.type !== 'trade.opened') throw new Error('não comprou');
    expect(opened.payload.finance?.currentBalance?.source).toBe('REAL');
    expect(env.fake.openOrders('ETHUSDT').map((o) => o.type)).toEqual(['STOP_LOSS']);

    await env.runUntil(() => ofType(env.messages, 'trade.closed').length > 0);
    const closed = ofType(env.messages, 'trade.closed')[0];
    if (closed?.type !== 'trade.closed') throw new Error('não fechou');
    expect(closed.payload.pnl?.source).toBe('REAL');
    expect(closed.payload.pnl?.value).toBeLessThan(0);
    expect(env.logs.some((l) => l.startsWith('[REAL] VENDA ETHUSDT') && l.includes('stop de proteção'))).toBe(true);

    const snap = env.engine.snapshot();
    if (snap.type !== 'snapshot') throw new Error();
    expect(snap.payload.mode).toBe('LIVE');
    expect(snap.payload.risk?.dailyLoss?.source).toBe('REAL');
    expect(snap.payload.services?.find((s) => s.id === 'paper')?.name).toBe('Binance · dinheiro real');
    for (const m of env.messages) expect(parseMessage(JSON.stringify(m), m.ts), m.type).not.toBeNull();
  });

  it('TESTNET: shows SIMULATION mode and SIMULATED values (never REAL)', async () => {
    const env = setup('TESTNET');
    await env.engine.init();
    await env.step();
    const snap = env.engine.snapshot();
    if (snap.type !== 'snapshot') throw new Error();
    expect(snap.payload.mode).toBe('SIMULATION');
    expect(snap.payload.finance?.equity?.source).toBe('SIMULATED');
  });

  it('does not start, and sends no order, when the key is unsafe', async () => {
    const env = setup('LIVE');
    env.fake.restrictions.enableWithdrawals = true;
    await expect(env.engine.init()).rejects.toThrow(/saque/i);
    expect(env.fake.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('emergency stop sells every open position on Binance and stops trading', async () => {
    const env = setup('LIVE');
    await env.engine.init();
    await env.runUntil(() => env.engine.venue.openCount() > 0);
    expect(env.engine.venue.openCount()).toBe(1);
    const res = await env.engine.emergencyStop('teste');
    expect(res).toEqual({ sold: 1, failed: [] });
    expect(env.engine.venue.openCount()).toBe(0);
    expect(env.fake.openOrders()).toHaveLength(0);
    const last = ofType(env.messages, 'system.status_changed').at(-1);
    expect(last?.type === 'system.status_changed' && last.payload.status).toBe('STOPPED');
    const count = env.messages.length;
    await env.step();
    expect(env.messages.length).toBe(count);
  });

  it('emergency stop also works in PAPER', async () => {
    const env = setup('PAPER');
    await env.engine.init();
    await env.runUntil(() => env.engine.venue.openCount() > 0);
    const res = await env.engine.emergencyStop('teste');
    expect(res.sold).toBe(1);
    expect(env.engine.isHalted).toBe(true);
  });
});
