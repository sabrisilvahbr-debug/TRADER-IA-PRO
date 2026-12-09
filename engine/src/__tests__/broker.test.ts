import { describe, expect, it } from 'vitest';
import { PaperBroker } from '../paper/broker';

const RULES = { stepSize: 0.001, minQty: 0.001, minNotional: 5 };
const q = (bid: number, ask: number) => ({ bid, ask, at: 0 });

function broker(initial = 100) {
  return new PaperBroker(PaperBroker.fresh(initial), 0.001);
}

describe('PaperBroker', () => {
  it('buys at the ask, rounds quantity down to the lot step and charges the fee', () => {
    const b = broker();
    const r = b.buy('a1', 'BTCUSDT', q(49_999, 50_000), 12, { stepSize: 0.00001, minQty: 0.00001, minNotional: 5 }, 49_000, 1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.position.qty).toBeCloseTo(0.00024, 10);
    expect(r.cost).toBeCloseTo(12, 8);
    expect(r.fee).toBeCloseTo(0.012, 8);
    expect(b.state.cash).toBeCloseTo(100 - 12 - 0.012, 8);
  });

  it('rejects orders below the minimum notional', () => {
    const r = broker().buy('a1', 'X', q(99, 100), 4, RULES, 98, 1);
    expect(r).toMatchObject({ ok: false });
  });

  it('rejects orders without enough cash', () => {
    const r = broker(10).buy('a1', 'X', q(99, 100), 20, RULES, 98, 1);
    expect(r).toMatchObject({ ok: false });
  });

  it('allows only one open position per agent', () => {
    const b = broker();
    b.buy('a1', 'X', q(99, 100), 10, RULES, 98, 1);
    expect(b.buy('a1', 'X', q(99, 100), 10, RULES, 98, 2)).toMatchObject({ ok: false });
  });

  it('sells at the bid and books pnl net of both fees', () => {
    const b = broker();
    b.buy('a1', 'X', q(99, 100), 10, RULES, 98, 1);
    const t = b.sell('a1', q(110, 111), 'signal', 2);
    expect(t?.pnl).toBeCloseTo(11 - 0.011 - (10 + 0.01), 8);
    expect(b.state.cash).toBeCloseTo(100.979, 8);
    expect(b.state.closedCount).toBe(1);
    expect(b.state.wins).toBe(1);
    expect(b.state.positions.a1).toBeUndefined();
  });

  it('keeps equity = initial + realized + unrealized', () => {
    const b = broker();
    b.buy('a1', 'X', q(99, 100), 10, RULES, 98, 1);
    b.sell('a1', q(95, 96), 'stop', 2);
    b.buy('a2', 'Y', q(9.9, 10), 20, RULES, 9.8, 3);
    const quotes = { Y: q(10.5, 10.6) };
    expect(b.equity(quotes)).toBeCloseTo(100 + b.state.realizedPnl + b.unrealized(quotes), 8);
  });

  it('returns null when selling without a position', () => {
    expect(broker().sell('nobody', q(1, 1), 'signal', 1)).toBeNull();
  });
});
