import type { Candle } from '../market/types';
import type { Strategy } from './strategies';

export interface BacktestResult {
  trades: number;
  wins: number;
  /** Retorno líquido em % sobre o capital, com taxas. */
  netReturnPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
}

/**
 * Teste em dados históricos com as mesmas regras do papel: sinal na vela fechada,
 * execução na abertura da próxima, stop pela mínima da vela, taxa nas duas pontas.
 */
export function backtest(strategy: Strategy, candles: Candle[], opts: { feeRate: number; stopLossPct: number }): BacktestResult {
  let capital = 1;
  let peak = 1;
  let maxDd = 0;
  let entry: number | null = null;
  let trades = 0;
  let wins = 0;
  let grossWin = 0;
  let grossLoss = 0;

  const close = (exitPrice: number) => {
    const ret = (exitPrice * (1 - opts.feeRate)) / (entry! * (1 + opts.feeRate)) - 1;
    const pnl = capital * ret;
    capital += pnl;
    trades += 1;
    if (pnl > 0) {
      wins += 1;
      grossWin += pnl;
    } else grossLoss -= pnl;
    entry = null;
    peak = Math.max(peak, capital);
    maxDd = Math.max(maxDd, (peak - capital) / peak);
  };

  const signalAt = strategy.prepare(candles);
  for (let i = strategy.minCandles - 1; i < candles.length - 1; i++) {
    const next = candles[i + 1]!;
    if (entry !== null) {
      const stop = entry * (1 - opts.stopLossPct);
      // stop durante a vela atual (já fechada)
      if (candles[i]!.low <= stop) {
        close(Math.min(candles[i]!.open, stop));
        continue;
      }
    }
    const signal = signalAt(i, entry !== null);
    if (signal.action === 'BUY' && entry === null) entry = next.open;
    else if (signal.action === 'SELL' && entry !== null) close(next.open);
  }
  if (entry !== null) close(candles.at(-1)!.close);

  return {
    trades,
    wins,
    netReturnPct: (capital - 1) * 100,
    profitFactor: grossLoss === 0 ? (grossWin > 0 ? 99 : 0) : grossWin / grossLoss,
    maxDrawdownPct: maxDd * 100,
  };
}
