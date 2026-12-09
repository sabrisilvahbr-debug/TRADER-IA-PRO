import type { Interval } from '../market/types';
import { breakout, emaCross, rsiReversion, type Strategy } from '../strategies/strategies';

/** Quem trabalha no escritório. Cada trader tem um par e uma estratégia fixa. */

export interface TraderDef {
  id: string;
  name: string;
  role: string;
  symbol: string;
  strategy: Strategy;
}

export const TRADERS: TraderDef[] = [
  { id: 'ag-ana', name: 'Ana Souza', role: 'Trader · BTC', symbol: 'BTCUSDT', strategy: emaCross(9, 21, '5m') },
  { id: 'ag-bruno', name: 'Bruno Lima', role: 'Trader · ETH', symbol: 'ETHUSDT', strategy: rsiReversion(14, 30, 55, '5m') },
  { id: 'ag-carla', name: 'Carla Dias', role: 'Trader · SOL', symbol: 'SOLUSDT', strategy: breakout(20, 10, '5m') },
  { id: 'ag-diego', name: 'Diego Alves', role: 'Trader · BNB', symbol: 'BNBUSDT', strategy: emaCross(9, 21, '15m') },
  { id: 'ag-elisa', name: 'Elisa Rocha', role: 'Trader · XRP', symbol: 'XRPUSDT', strategy: rsiReversion(14, 30, 55, '5m') },
  { id: 'ag-fabio', name: 'Fábio Nunes', role: 'Trader · BTC', symbol: 'BTCUSDT', strategy: breakout(20, 10, '15m') },
];

export const LAB_AGENTS = [
  { id: 'ag-gabi', name: 'Gabi Torres', role: 'Pesquisadora de estratégias' },
  { id: 'ag-hugo', name: 'Hugo Martins', role: 'Engenheiro de backtest' },
] as const;

export const RISK_AGENT = { id: 'ag-iris', name: 'Íris Costa', role: 'Gestora de risco' } as const;

export const SYMBOLS = [...new Set(TRADERS.map((t) => t.symbol))];

/** Combinações que o Strategy Lab testa em dados históricos, uma por vez. */
export function labCandidates(): { strategy: Strategy; symbol: string }[] {
  const intervals: Interval[] = ['5m', '15m'];
  const out: { strategy: Strategy; symbol: string }[] = [];
  for (const interval of intervals) {
    const strategies = [
      emaCross(9, 21, interval),
      emaCross(12, 26, interval),
      emaCross(20, 50, interval),
      rsiReversion(14, 30, 55, interval),
      rsiReversion(14, 25, 60, interval),
      rsiReversion(7, 20, 60, interval),
      breakout(20, 10, interval),
      breakout(30, 15, interval),
      breakout(55, 20, interval),
    ];
    for (const symbol of SYMBOLS) for (const strategy of strategies) out.push({ strategy, symbol });
  }
  // intercala pares e estratégias para o painel não repetir o mesmo par em sequência
  return out.sort((a, b) => hash(a.strategy.id + a.symbol) - hash(b.strategy.id + b.symbol));
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/** Critério do laboratório para aprovar uma estratégia (com taxas). */
export function approve(r: { trades: number; profitFactor: number; netReturnPct: number; maxDrawdownPct: number }): boolean {
  return r.trades >= 8 && r.profitFactor >= 1.3 && r.netReturnPct > 0 && r.maxDrawdownPct < 10;
}
