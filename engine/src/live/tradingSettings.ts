import type { VenueMode } from '../venue/types';

/**
 * Lê e valida o modo de operação. Recusa começar se faltar qualquer trava de segurança.
 * Função pura (recebe as variáveis de ambiente) para poder ser testada.
 */

export const LIVE_PHRASE = 'EU ENTENDO QUE POSSO PERDER DINHEIRO';
export const MIN_CAPITAL = 50;
export const MAX_CAPITAL = 1000;
export const REST_URL = { TESTNET: 'https://testnet.binance.vision', LIVE: 'https://api.binance.com' } as const;
export const STATE_FILE: Record<VenueMode, string> = { PAPER: 'state.json', TESTNET: 'testnet-state.json', LIVE: 'live-state.json' };

export type TradingSettings =
  | { mode: 'PAPER' }
  | { mode: 'TESTNET' | 'LIVE'; apiKey: string; apiSecret: string; maxCapital: number; restUrl: string; dataUrl: string };

type Env = Record<string, string | undefined>;

const KEY_FORMAT = /^[A-Za-z0-9]{20,128}$/;

function key(env: Env, name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`Falta ${name} no arquivo engine/.env.`);
  if (!KEY_FORMAT.test(v)) throw new Error(`${name} não parece uma chave da Binance (só letras e números, normalmente 64). Use uma chave do tipo "System generated" (HMAC).`);
  return v;
}

export function readTradingSettings(env: Env): TradingSettings {
  const mode = (env.TRADING_MODE ?? 'PAPER').trim().toUpperCase();
  if (mode === 'PAPER') return { mode: 'PAPER' };
  if (mode !== 'TESTNET' && mode !== 'LIVE') throw new Error(`TRADING_MODE=${mode} não existe. Use PAPER, TESTNET ou LIVE.`);

  const prefix = mode === 'TESTNET' ? 'BINANCE_TESTNET_' : 'BINANCE_';
  const apiKey = key(env, `${prefix}API_KEY`);
  const apiSecret = key(env, `${prefix}API_SECRET`);

  const rawCap = env.MAX_CAPITAL_USDT?.trim();
  if (!rawCap && mode === 'LIVE') throw new Error(`Defina MAX_CAPITAL_USDT (teto de dinheiro real que o robô pode usar, entre ${MIN_CAPITAL} e ${MAX_CAPITAL} USDT).`);
  const maxCapital = rawCap ? Number(rawCap.replace(',', '.')) : 100;
  if (!Number.isFinite(maxCapital)) throw new Error(`MAX_CAPITAL_USDT inválido: ${rawCap}`);
  if (maxCapital < MIN_CAPITAL) {
    throw new Error(`MAX_CAPITAL_USDT precisa ser pelo menos ${MIN_CAPITAL}: abaixo disso cada operação fica menor que o mínimo da Binance com o stop registrado.`);
  }
  if (maxCapital > MAX_CAPITAL) throw new Error(`MAX_CAPITAL_USDT acima de ${MAX_CAPITAL} não é aceito por este robô (proteção contra erro de digitação).`);

  if (mode === 'LIVE' && env.LIVE_CONFIRMATION?.trim() !== LIVE_PHRASE) {
    throw new Error(`Para operar com dinheiro real, escreva no engine/.env exatamente:\nLIVE_CONFIRMATION=${LIVE_PHRASE}`);
  }

  return {
    mode,
    apiKey,
    apiSecret,
    maxCapital,
    restUrl: REST_URL[mode],
    // Testnet tem o próprio livro de ofertas: os preços dela são outros
    dataUrl: mode === 'TESTNET' ? REST_URL.TESTNET : (env.BINANCE_DATA_URL ?? 'https://data-api.binance.vision'),
  };
}
