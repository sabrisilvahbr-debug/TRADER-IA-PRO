import { DEFAULT_RISK, type EngineConfig } from '../settings';
import { INTERVAL_MS, type Candle, type Interval, type MarketData, type Quote, type SymbolRules } from '../market/types';

export const T0 = Date.UTC(2026, 11, 9, 12, 0, 30);
export const FIVE = 300_000;

/** Mercado de teste: ETH cai 3% a cada vela de 5 min; o resto fica parado. */
export class FakeMarket implements MarketData {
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

export const cfg: EngineConfig = {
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

