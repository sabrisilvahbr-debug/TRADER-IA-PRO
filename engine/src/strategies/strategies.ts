import type { Candle, Interval } from '../market/types';
import { emaSeries, rsiSeries } from './indicators';

/**
 * Estratégias simples e conhecidas, só compradas (mercado à vista, sem alavancagem).
 * Recebem apenas velas FECHADAS, para o sinal não mudar no meio da vela.
 */

export type Action = 'BUY' | 'SELL' | 'HOLD';

export interface Signal {
  action: Action;
  reason: string;
}

export interface Strategy {
  id: string;
  label: string;
  interval: Interval;
  minCandles: number;
  evaluate(candles: Candle[], hasPosition: boolean): Signal;
}

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const HOLD = (reason: string): Signal => ({ action: 'HOLD', reason });

/** Compra quando a média rápida cruza acima da lenta; sai quando fica abaixo. */
export function emaCross(fast: number, slow: number, interval: Interval): Strategy {
  return {
    id: `ema-${fast}-${slow}-${interval}`,
    label: `Médias ${fast}/${slow} ${interval}`,
    interval,
    minCandles: slow + 2,
    evaluate(candles, hasPosition) {
      const closes = candles.map((c) => c.close);
      const f = emaSeries(closes, fast);
      const s = emaSeries(closes, slow);
      const n = closes.length - 1;
      if (n < 1 || Number.isNaN(s[n - 1]!)) return HOLD('dados insuficientes');
      const above = f[n]! > s[n]!;
      const crossedUp = above && f[n - 1]! <= s[n - 1]!;
      if (!hasPosition && crossedUp) return { action: 'BUY', reason: `média ${fast} cruzou acima da ${slow}` };
      if (hasPosition && !above) return { action: 'SELL', reason: `média ${fast} abaixo da ${slow}` };
      return HOLD(above ? 'tendência de alta' : 'tendência de baixa');
    },
  };
}

/** Compra sobrevendido (RSI baixo) e vende quando recupera. */
export function rsiReversion(period: number, buyBelow: number, sellAbove: number, interval: Interval): Strategy {
  return {
    id: `rsi-${period}-${buyBelow}-${sellAbove}-${interval}`,
    label: `RSI ${period} (${buyBelow}/${sellAbove}) ${interval}`,
    interval,
    minCandles: period + 2,
    evaluate(candles, hasPosition) {
      const rsi = rsiSeries(
        candles.map((c) => c.close),
        period,
      ).at(-1);
      if (rsi === undefined || Number.isNaN(rsi)) return HOLD('dados insuficientes');
      if (!hasPosition && rsi < buyBelow) return { action: 'BUY', reason: `RSI ${fmt(rsi)} abaixo de ${buyBelow}` };
      if (hasPosition && rsi > sellAbove) return { action: 'SELL', reason: `RSI ${fmt(rsi)} acima de ${sellAbove}` };
      return HOLD(`RSI ${fmt(rsi)}`);
    },
  };
}

/** Rompimento: compra fechamento acima da máxima recente; sai abaixo da mínima recente. */
export function breakout(entryN: number, exitN: number, interval: Interval): Strategy {
  return {
    id: `brk-${entryN}-${exitN}-${interval}`,
    label: `Rompimento ${entryN}/${exitN} ${interval}`,
    interval,
    minCandles: Math.max(entryN, exitN) + 1,
    evaluate(candles, hasPosition) {
      const n = candles.length - 1;
      if (n < Math.max(entryN, exitN)) return HOLD('dados insuficientes');
      const last = candles[n]!;
      const prev = candles.slice(0, n);
      const high = Math.max(...prev.slice(-entryN).map((c) => c.high));
      const low = Math.min(...prev.slice(-exitN).map((c) => c.low));
      if (!hasPosition && last.close > high) return { action: 'BUY', reason: `rompeu a máxima de ${entryN} velas` };
      if (hasPosition && last.close < low) return { action: 'SELL', reason: `perdeu a mínima de ${exitN} velas` };
      return HOLD('dentro da faixa');
    },
  };
}
