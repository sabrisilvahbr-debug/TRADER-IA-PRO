import type { Candle, Interval } from '../market/types';
import { emaSeries, rsiSeries } from './indicators';

/**
 * Estratégias simples e conhecidas, só compradas (mercado à vista, sem alavancagem).
 * Recebem apenas velas FECHADAS, para o sinal não mudar no meio da vela.
 *
 * `prepare` calcula os indicadores uma vez para a série inteira e devolve uma função
 * que responde o sinal em qualquer vela i, igual a chamar `evaluate` com as velas 0..i
 * (os indicadores só olham para trás). Assim o backtest cabe no limite de CPU da Cloudflare.
 */

export type Action = 'BUY' | 'SELL' | 'HOLD';

export interface Signal {
  action: Action;
  reason: string;
}

export type SignalAt = (i: number, hasPosition: boolean) => Signal;

export interface Strategy {
  id: string;
  label: string;
  interval: Interval;
  minCandles: number;
  prepare(candles: Candle[]): SignalAt;
  evaluate(candles: Candle[], hasPosition: boolean): Signal;
}

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const HOLD = (reason: string): Signal => ({ action: 'HOLD', reason });

function make(base: Omit<Strategy, 'evaluate'>): Strategy {
  return { ...base, evaluate: (candles, hasPosition) => base.prepare(candles)(candles.length - 1, hasPosition) };
}

/** Compra quando a média rápida cruza acima da lenta; sai quando fica abaixo. */
export function emaCross(fast: number, slow: number, interval: Interval): Strategy {
  return make({
    id: `ema-${fast}-${slow}-${interval}`,
    label: `Médias ${fast}/${slow} ${interval}`,
    interval,
    minCandles: slow + 2,
    prepare(candles) {
      const closes = candles.map((c) => c.close);
      const f = emaSeries(closes, fast);
      const s = emaSeries(closes, slow);
      return (n, hasPosition) => {
        if (n < 1 || Number.isNaN(s[n - 1]!)) return HOLD('dados insuficientes');
        const above = f[n]! > s[n]!;
        const crossedUp = above && f[n - 1]! <= s[n - 1]!;
        if (!hasPosition && crossedUp) return { action: 'BUY', reason: `média ${fast} cruzou acima da ${slow}` };
        if (hasPosition && !above) return { action: 'SELL', reason: `média ${fast} abaixo da ${slow}` };
        return HOLD(above ? 'tendência de alta' : 'tendência de baixa');
      };
    },
  });
}

/** Compra sobrevendido (RSI baixo) e vende quando recupera. */
export function rsiReversion(period: number, buyBelow: number, sellAbove: number, interval: Interval): Strategy {
  return make({
    id: `rsi-${period}-${buyBelow}-${sellAbove}-${interval}`,
    label: `RSI ${period} (${buyBelow}/${sellAbove}) ${interval}`,
    interval,
    minCandles: period + 2,
    prepare(candles) {
      const rsi = rsiSeries(
        candles.map((c) => c.close),
        period,
      );
      return (n, hasPosition) => {
        const r = rsi[n];
        if (r === undefined || Number.isNaN(r)) return HOLD('dados insuficientes');
        if (!hasPosition && r < buyBelow) return { action: 'BUY', reason: `RSI ${fmt(r)} abaixo de ${buyBelow}` };
        if (hasPosition && r > sellAbove) return { action: 'SELL', reason: `RSI ${fmt(r)} acima de ${sellAbove}` };
        return HOLD(`RSI ${fmt(r)}`);
      };
    },
  });
}

/** Rompimento: compra fechamento acima da máxima recente; sai abaixo da mínima recente. */
export function breakout(entryN: number, exitN: number, interval: Interval): Strategy {
  return make({
    id: `brk-${entryN}-${exitN}-${interval}`,
    label: `Rompimento ${entryN}/${exitN} ${interval}`,
    interval,
    minCandles: Math.max(entryN, exitN) + 1,
    prepare(candles) {
      return (n, hasPosition) => {
        if (n < Math.max(entryN, exitN)) return HOLD('dados insuficientes');
        const last = candles[n]!;
        let high = -Infinity;
        for (let k = n - entryN; k < n; k++) high = Math.max(high, candles[k]!.high);
        let low = Infinity;
        for (let k = n - exitN; k < n; k++) low = Math.min(low, candles[k]!.low);
        if (!hasPosition && last.close > high) return { action: 'BUY', reason: `rompeu a máxima de ${entryN} velas` };
        if (hasPosition && last.close < low) return { action: 'SELL', reason: `perdeu a mínima de ${exitN} velas` };
        return HOLD('dentro da faixa');
      };
    },
  });
}
