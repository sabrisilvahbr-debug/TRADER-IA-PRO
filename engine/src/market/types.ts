export type Interval = '1m' | '5m' | '15m' | '1h';

export interface Candle {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  closeTime: number;
}

export interface Quote {
  bid: number;
  ask: number;
  /** Quando o preço foi recebido (ms). */
  at: number;
}

export interface SymbolRules {
  stepSize: number;
  minQty: number;
  minNotional: number;
}

/** Fonte de dados de mercado (real ou de teste). */
export interface MarketData {
  candles(symbol: string, interval: Interval, limit: number): Promise<Candle[]>;
  quotes(symbols: string[]): Promise<Record<string, Quote>>;
  rules(symbols: string[]): Promise<Record<string, SymbolRules>>;
}

export const INTERVAL_MS: Record<Interval, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
};
