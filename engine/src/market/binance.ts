import type { Candle, Interval, MarketData, Quote, SymbolRules } from './types';

/**
 * Dados públicos de mercado da Binance (data-api.binance.vision).
 * Só leitura: não usa chave de API e não acessa conta nenhuma.
 */
export class BinancePublicData implements MarketData {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 8000,
  ) {}

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, { signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) throw new Error(`Binance ${res.status} em ${path}`);
    return (await res.json()) as T;
  }

  async candles(symbol: string, interval: Interval, limit: number): Promise<Candle[]> {
    const rows = await this.get<unknown[][]>(`/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`);
    return rows.map((r) => ({
      openTime: Number(r[0]),
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
      closeTime: Number(r[6]),
    }));
  }

  async quotes(symbols: string[]): Promise<Record<string, Quote>> {
    const list = encodeURIComponent(JSON.stringify(symbols));
    const rows = await this.get<{ symbol: string; bidPrice: string; askPrice: string }[]>(`/api/v3/ticker/bookTicker?symbols=${list}`);
    const at = Date.now();
    const out: Record<string, Quote> = {};
    for (const r of rows) {
      const bid = Number(r.bidPrice);
      const ask = Number(r.askPrice);
      if (bid > 0 && ask > 0) out[r.symbol] = { bid, ask, at };
    }
    return out;
  }

  async rules(symbols: string[]): Promise<Record<string, SymbolRules>> {
    const list = encodeURIComponent(JSON.stringify(symbols));
    const info = await this.get<{ symbols: { symbol: string; filters: Record<string, string>[] }[] }>(`/api/v3/exchangeInfo?symbols=${list}`);
    const out: Record<string, SymbolRules> = {};
    for (const s of info.symbols) {
      const lot = s.filters.find((f) => f.filterType === 'LOT_SIZE');
      const notional = s.filters.find((f) => f.filterType === 'NOTIONAL' || f.filterType === 'MIN_NOTIONAL');
      out[s.symbol] = {
        stepSize: Number(lot?.stepSize ?? 0.000001),
        minQty: Number(lot?.minQty ?? 0),
        minNotional: Number(notional?.minNotional ?? 5),
      };
    }
    return out;
  }
}
