import { createHmac } from 'node:crypto';

/**
 * Cliente REST assinado da Binance (HMAC-SHA256), usado só no computador do usuário.
 * A chave e o segredo nunca aparecem em mensagens de erro nem em logs.
 */

export interface FetchResponse {
  status: number;
  ok: boolean;
  text(): Promise<string>;
}
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; signal?: AbortSignal }) => Promise<FetchResponse>;

export type Params = Record<string, string | number | boolean | undefined>;

/**
 * Erro da Binance. `definitive` diz se temos certeza de que a ordem NÃO foi executada
 * (recusa com código). Sem resposta, tempo esgotado ou erro 5xx: não sabemos, e a ordem precisa ser conferida.
 */
export class BinanceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    readonly definitive: boolean,
  ) {
    super(message);
    this.name = 'BinanceError';
  }
}

export const codeOf = (err: unknown): number | null => (err instanceof BinanceError ? err.code : null);
export const isDefinitive = (err: unknown): boolean => err instanceof BinanceError && err.definitive;

export function sign(query: string, secret: string): string {
  return createHmac('sha256', secret).update(query).digest('hex');
}

/** Explicação em português para os erros mais comuns. */
export function explain(err: unknown): string {
  if (!(err instanceof BinanceError)) return err instanceof Error ? err.message : String(err);
  const m = err.message;
  if (err.status === 451) return 'a Binance não atende a partir deste local (país ou região restrita)';
  if (err.status === 429 || err.status === 418) return 'limite de requisições da Binance atingido; o robô vai esperar';
  switch (err.code) {
    case -2015:
      return 'chave recusada: chave errada, IP do computador não liberado na chave, ou chave sem permissão de operar à vista';
    case -2014:
      return 'formato da chave inválido (confira se copiou a chave inteira)';
    case -1022:
      return 'assinatura inválida: confira o segredo (Secret Key)';
    case -1021:
      return 'o relógio deste computador está fora de sincronia com a Binance; ajuste a hora automática do sistema';
    case -1013:
      return `valor ou quantidade fora das regras da Binance (${m})`;
    case -2010:
      if (/insufficient balance/i.test(m)) return 'saldo insuficiente na Binance';
      if (/immediately trigger/i.test(m)) return 'o preço já passou do stop';
      return `ordem recusada pela Binance (${m})`;
    case -2011:
      return 'ordem não encontrada para cancelar (pode já ter sido executada)';
    case -2013:
      return 'ordem não existe na Binance';
    default:
      return m;
  }
}

export interface BinanceClientOptions {
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  recvWindow?: number;
  now?: () => number;
}

export class BinanceClient {
  private offset = 0;
  private readonly fetcher: FetchLike;
  private readonly now: () => number;

  constructor(private readonly opts: BinanceClientOptions) {
    this.fetcher = opts.fetch ?? ((url, init) => fetch(url, init));
    this.now = opts.now ?? Date.now;
  }

  get baseUrl(): string {
    return this.opts.baseUrl;
  }

  private async send<T>(method: string, path: string, query: string, headers: Record<string, string>): Promise<T> {
    let res: FetchResponse;
    try {
      res = await this.fetcher(`${this.opts.baseUrl}${path}${query ? `?${query}` : ''}`, {
        method,
        headers,
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000),
      });
    } catch (err) {
      const why = err instanceof Error && err.name === 'TimeoutError' ? 'tempo esgotado' : 'sem conexão';
      throw new BinanceError(`Binance ${method} ${path}: ${why}`, 0, null, false);
    }
    const body = await res.text().catch(() => '');
    if (res.ok) return (body ? JSON.parse(body) : {}) as T;
    let code: number | null = null;
    let msg = body.slice(0, 200);
    try {
      const j = JSON.parse(body) as { code?: number; msg?: string };
      code = typeof j.code === 'number' ? j.code : null;
      msg = j.msg ?? msg;
    } catch {
      /* corpo não é JSON */
    }
    // 5xx: a Binance diz que o resultado é desconhecido (a ordem pode ter sido executada)
    const definitive = res.status >= 400 && res.status < 500;
    throw new BinanceError(msg || `HTTP ${res.status}`, res.status, code, definitive);
  }

  /** Acerta a diferença entre o relógio do computador e o da Binance. */
  async syncTime(): Promise<number> {
    const t0 = this.now();
    const { serverTime } = await this.send<{ serverTime: number }>('GET', '/api/v3/time', '', {});
    const t1 = this.now();
    this.offset = serverTime - Math.round((t0 + t1) / 2);
    return this.offset;
  }

  async public<T>(path: string, params: Params = {}): Promise<T> {
    return this.send<T>('GET', path, toQuery(params), {});
  }

  async signed<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Params = {}, retried = false): Promise<T> {
    const query = toQuery({ ...params, recvWindow: this.opts.recvWindow ?? 5000, timestamp: this.now() + this.offset });
    const signature = sign(query, this.opts.apiSecret);
    try {
      return await this.send<T>(method, path, `${query}&signature=${signature}`, { 'X-MBX-APIKEY': this.opts.apiKey });
    } catch (err) {
      // relógio fora: a ordem foi recusada (não executada), então é seguro acertar a hora e tentar de novo uma vez
      if (!retried && codeOf(err) === -1021) {
        await this.syncTime();
        return this.signed<T>(method, path, params, true);
      }
      throw err;
    }
  }
}

function toQuery(params: Params): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.append(k, String(v));
  return q.toString();
}
