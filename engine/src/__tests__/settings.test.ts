import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { acquireLock, lockHolder } from '../live/guard';
import { LIVE_PHRASE, readTradingSettings } from '../live/tradingSettings';

const KEY = 'a'.repeat(64);
const SECRET = 'b'.repeat(64);
const live = { TRADING_MODE: 'LIVE', BINANCE_API_KEY: KEY, BINANCE_API_SECRET: SECRET, MAX_CAPITAL_USDT: '50', LIVE_CONFIRMATION: LIVE_PHRASE };

describe('trading settings', () => {
  it('defaults to PAPER, with no key needed', () => {
    expect(readTradingSettings({})).toEqual({ mode: 'PAPER' });
  });

  it('LIVE needs the exact confirmation phrase written by you', () => {
    expect(() => readTradingSettings({ ...live, LIVE_CONFIRMATION: undefined })).toThrow(LIVE_PHRASE);
    expect(() => readTradingSettings({ ...live, LIVE_CONFIRMATION: 'sim' })).toThrow(/LIVE_CONFIRMATION/);
    expect(readTradingSettings(live)).toMatchObject({ mode: 'LIVE', maxCapital: 50, restUrl: 'https://api.binance.com' });
  });

  it('LIVE needs a capital cap between 50 and 1000 USDT', () => {
    expect(() => readTradingSettings({ ...live, MAX_CAPITAL_USDT: undefined })).toThrow(/MAX_CAPITAL_USDT/);
    expect(() => readTradingSettings({ ...live, MAX_CAPITAL_USDT: '20' })).toThrow(/50/);
    expect(() => readTradingSettings({ ...live, MAX_CAPITAL_USDT: '5000' })).toThrow(/1000/);
    expect(readTradingSettings({ ...live, MAX_CAPITAL_USDT: '75,5' })).toMatchObject({ maxCapital: 75.5 });
  });

  it('LIVE refuses missing or malformed keys, without printing them', () => {
    expect(() => readTradingSettings({ ...live, BINANCE_API_SECRET: '' })).toThrow(/BINANCE_API_SECRET/);
    const bad = 'chave com espaço e-hífen';
    try {
      readTradingSettings({ ...live, BINANCE_API_KEY: bad });
      throw new Error('deveria recusar');
    } catch (err) {
      expect(String(err)).not.toContain(bad);
    }
  });

  it('TESTNET uses its own keys (real keys are never sent to the test network) and its own prices', () => {
    expect(() => readTradingSettings({ TRADING_MODE: 'testnet', BINANCE_API_KEY: KEY, BINANCE_API_SECRET: SECRET })).toThrow(/BINANCE_TESTNET_API_KEY/);
    const s = readTradingSettings({ TRADING_MODE: 'testnet', BINANCE_TESTNET_API_KEY: KEY, BINANCE_TESTNET_API_SECRET: SECRET });
    expect(s).toMatchObject({ mode: 'TESTNET', maxCapital: 100, restUrl: 'https://testnet.binance.vision', dataUrl: 'https://testnet.binance.vision' });
  });

  it('rejects unknown modes', () => {
    expect(() => readTradingSettings({ TRADING_MODE: 'REAL' })).toThrow(/PAPER, TESTNET ou LIVE/);
  });
});

describe('process lock', () => {
  it('lets only one robot per mode run, and frees the lock on exit', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tap-lock-'));
    const release = acquireLock(dir, 'LIVE');
    expect(fs.existsSync(path.join(dir, 'live.lock'))).toBe(true);
    release();
    expect(fs.existsSync(path.join(dir, 'live.lock'))).toBe(false);
    // trava deixada por um processo que já morreu não impede de ligar
    fs.writeFileSync(path.join(dir, 'live.lock'), '999999');
    expect(lockHolder(dir, 'LIVE')).toBeNull();
    expect(() => acquireLock(dir, 'LIVE')()).not.toThrow();
    // processo vivo (o pai deste teste) segura a trava
    fs.writeFileSync(path.join(dir, 'live.lock'), String(process.ppid));
    expect(() => acquireLock(dir, 'LIVE')).toThrow(/rodando/);
  });
});
