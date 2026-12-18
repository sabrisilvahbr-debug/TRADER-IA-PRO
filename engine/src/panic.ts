import fs from 'node:fs';
import { SYMBOLS } from './agents/roster';
import { loadConfig } from './config';
import { BinanceClient, explain } from './live/binanceClient';
import { BinanceVenue } from './live/binanceVenue';
import { haltFile, lockHolder } from './live/guard';
import { readTradingSettings, STATE_FILE } from './live/tradingSettings';
import { BinancePublicData } from './market/binance';
import { FileStore } from './store';
import { freshBrokerState } from './venue/types';

/**
 * npm run panic — PARE TUDO.
 * 1. Cria o arquivo PARAR: o robô (se estiver ligado) vende todas as posições dele e desliga.
 * 2. Se o robô não estiver ligado, vende daqui mesmo e cancela as ordens abertas do robô.
 * Suas outras moedas e ordens não são tocadas. O robô não liga de novo enquanto o arquivo PARAR existir.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (line: string) => console.log(`  ${line}`);

async function main() {
  const cfg = loadConfig();
  const trading = readTradingSettings(process.env);
  if (trading.mode === 'PAPER') {
    console.log('Modo PAPER: não há dinheiro real nem ordens na Binance. Nada a vender.');
    return;
  }
  const halt = haltFile(cfg.dataDir);
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  fs.writeFileSync(halt, `Parada de emergência pedida em ${new Date().toISOString()}\nApague este arquivo para ligar o robô de novo.\n`);
  console.log(`\nPARADA DE EMERGÊNCIA (${trading.mode}).`);

  const store = new FileStore(cfg.dataDir, STATE_FILE[trading.mode]);
  const holder = lockHolder(cfg.dataDir, trading.mode);
  if (holder) {
    log(`O robô está ligado (processo ${holder}). Ele vai vender tudo e desligar em alguns segundos...`);
    for (let i = 0; i < 90 && lockHolder(cfg.dataDir, trading.mode); i++) await sleep(1000);
    if (lockHolder(cfg.dataDir, trading.mode)) {
      log('O robô não respondeu em 90 segundos. Feche a janela dele (Ctrl+C) e rode npm run panic de novo,');
      log('ou venda pelo app da Binance (Ordens abertas → cancelar os stops de BTC/ETH/SOL/BNB/XRP contra USDT, depois vender).');
      process.exitCode = 1;
      return;
    }
    const left = Object.keys(store.load()?.broker.positions ?? {});
    log(left.length ? `Ainda abertas: ${left.join(', ')}. Rode npm run panic de novo.` : 'Robô desligado e sem posições abertas.');
    return;
  }

  const saved = store.load();
  const venue = new BinanceVenue({
    mode: trading.mode,
    client: new BinanceClient({ baseUrl: trading.restUrl, apiKey: trading.apiKey, apiSecret: trading.apiSecret }),
    state: saved?.broker ?? freshBrokerState(trading.maxCapital),
    maxCapital: trading.maxCapital,
    symbols: SYMBOLS,
    feeRate: cfg.feeRate,
    log,
    emergencyOnly: true,
  });
  if (saved) venue.persist = () => store.save({ ...saved, broker: venue.state });

  await venue.init();
  const quotes = await new BinancePublicData(trading.dataUrl).quotes(SYMBOLS).catch(() => ({}));
  const now = Date.now();
  for (const t of await venue.sync(quotes, now)) log(`${t.symbol}: o stop já tinha sido executado (${t.pnl.toFixed(4)} USDT).`);

  let failed = 0;
  for (const p of Object.values(venue.state.positions)) {
    const t = await venue.sell(p.agentId, undefined, 'emergency', now);
    if (t) log(`Vendido ${t.qty} ${t.symbol} a ${t.exitPrice} → ${t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(4)} USDT`);
    else {
      failed += 1;
      log(`NÃO consegui vender ${p.symbol}. Venda pelo app da Binance.`);
    }
  }
  const canceled = await venue.cancelBotOrders();
  log(`${canceled} ordem(ns) do robô cancelada(s). Suas outras ordens e moedas não foram tocadas.`);
  if (Object.keys(venue.state.dust ?? {}).length) log('Pequenas sobras abaixo do lote mínimo da Binance ficaram na conta (podem ser convertidas em BNB pelo app).');
  log(`O robô não liga de novo enquanto existir ${halt}.`);
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`\nFalha na parada de emergência: ${explain(err)}`);
  console.error('Venda pelo app da Binance: Ordens abertas → cancelar os stops de BTC/ETH/SOL/BNB/XRP contra USDT, depois vender as moedas.\n');
  process.exit(1);
});
