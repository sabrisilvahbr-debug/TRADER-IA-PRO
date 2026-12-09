import { describe, expect, it } from 'vitest';
import type { Candle } from '../market/types';
import { backtest } from '../strategies/backtest';
import { emaSeries, rsiSeries } from '../strategies/indicators';
import { breakout, emaCross, rsiReversion } from '../strategies/strategies';

function candles(closes: number[], spread = 0.5): Candle[] {
  return closes.map((c, i) => ({
    openTime: i * 60_000,
    open: i ? closes[i - 1]! : c,
    high: Math.max(c, i ? closes[i - 1]! : c) + spread,
    low: Math.min(c, i ? closes[i - 1]! : c) - spread,
    close: c,
    volume: 1,
    closeTime: i * 60_000 + 59_999,
  }));
}

describe('indicators', () => {
  it('ema seeds with the simple average and follows the series', () => {
    const e = emaSeries([1, 2, 3, 4, 5, 6], 3);
    expect(Number.isNaN(e[1]!)).toBe(true);
    expect(e[2]).toBeCloseTo(2, 8);
    expect(e[3]).toBeCloseTo(3, 8);
  });

  it('rsi is 100 in a straight rise and near 0 in a straight fall', () => {
    expect(rsiSeries(Array.from({ length: 30 }, (_, i) => 100 + i), 14).at(-1)).toBeCloseTo(100, 6);
    expect(rsiSeries(Array.from({ length: 30 }, (_, i) => 100 - i), 14).at(-1)).toBeLessThan(1);
  });
});

describe('strategies', () => {
  it('ema cross buys on the candle where fast crosses above slow, and sells when below', () => {
    const s = emaCross(3, 6, '5m');
    const down = Array.from({ length: 20 }, (_, i) => 100 - i);
    const series = [...down, 85, 90, 96];
    let firstBuy = -1;
    for (let n = s.minCandles; n <= series.length; n++) {
      if (s.evaluate(candles(series.slice(0, n)), false).action === 'BUY') {
        firstBuy = n;
        break;
      }
    }
    expect(firstBuy).toBeGreaterThan(20);
    expect(s.evaluate(candles(down), true).action).toBe('SELL');
  });

  it('rsi reversion buys oversold and sells recovered', () => {
    const s = rsiReversion(14, 30, 55, '5m');
    expect(s.evaluate(candles(Array.from({ length: 30 }, (_, i) => 100 - i)), false).action).toBe('BUY');
    expect(s.evaluate(candles(Array.from({ length: 30 }, (_, i) => 100 + i)), true).action).toBe('SELL');
    expect(s.evaluate(candles(Array.from({ length: 30 }, (_, i) => 100 + i)), false).action).toBe('HOLD');
  });

  it('breakout buys a close above the recent high and exits below the recent low', () => {
    const s = breakout(5, 3, '5m');
    const flat = [100, 101, 100, 101, 100, 101];
    expect(s.evaluate(candles([...flat, 105], 0.1), false).action).toBe('BUY');
    expect(s.evaluate(candles([...flat, 95], 0.1), true).action).toBe('SELL');
    expect(s.evaluate(candles([...flat, 100.5], 0.1), false).action).toBe('HOLD');
  });
});

describe('prepare', () => {
  it('gives exactly the same signals as evaluating each prefix of the series', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    const walk: number[] = [];
    let p = 100;
    for (let i = 0; i < 400; i++) walk.push((p += rnd() * 2));
    const series = candles(walk, 0.4);
    for (const s of [emaCross(9, 21, '5m'), rsiReversion(14, 30, 55, '5m'), breakout(20, 10, '5m'), rsiReversion(7, 20, 60, '15m')]) {
      const at = s.prepare(series);
      for (let n = 1; n < series.length; n++) {
        for (const has of [false, true]) {
          expect(at(n, has), `${s.id} @${n}`).toEqual(s.evaluate(series.slice(0, n + 1), has));
        }
      }
    }
  });
});

describe('backtest', () => {
  it('runs 1000 candles fast enough for a Cloudflare request', () => {
    const series = candles(Array.from({ length: 1000 }, (_, i) => 100 + Math.sin(i / 7) * 5 + i * 0.01), 0.3);
    const t0 = performance.now();
    for (const s of [emaCross(20, 50, '5m'), rsiReversion(14, 25, 60, '5m'), breakout(55, 20, '5m')]) backtest(s, series, { feeRate: 0.001, stopLossPct: 0.02 });
    expect(performance.now() - t0).toBeLessThan(60);
  });

  it('makes money riding a steady uptrend with breakout entries', () => {
    const up = Array.from({ length: 200 }, (_, i) => 100 + i * 0.5 + Math.sin(i) * 0.3);
    const r = backtest(breakout(10, 5, '5m'), candles(up, 0.1), { feeRate: 0.001, stopLossPct: 0.02 });
    expect(r.trades).toBeGreaterThan(0);
    expect(r.netReturnPct).toBeGreaterThan(0);
  });

  it('charges fees on every round trip', () => {
    const chop = Array.from({ length: 300 }, (_, i) => 100 + (i % 2 ? 0.6 : -0.6));
    const free = backtest(rsiReversion(2, 40, 60, '5m'), candles(chop, 0.05), { feeRate: 0, stopLossPct: 0.02 });
    const paid = backtest(rsiReversion(2, 40, 60, '5m'), candles(chop, 0.05), { feeRate: 0.001, stopLossPct: 0.02 });
    expect(paid.trades).toBe(free.trades);
    expect(paid.trades).toBeGreaterThan(5);
    expect(paid.netReturnPct).toBeLessThan(free.netReturnPct);
  });

  it('exits at the stop when the candle trades through it', () => {
    const crash = [...Array.from({ length: 12 }, () => 100), 101, 80, 80, 80];
    const r = backtest(breakout(5, 3, '5m'), candles(crash, 0.1), { feeRate: 0, stopLossPct: 0.02 });
    expect(r.trades).toBe(1);
    expect(r.netReturnPct).toBeLessThan(-1.9);
    expect(r.netReturnPct).toBeGreaterThan(-25);
  });
});
