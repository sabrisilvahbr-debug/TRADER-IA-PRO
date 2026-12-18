import fs from 'node:fs';
import type { OfficeMessage } from '../../frontend/src/office3d/realtime/contract';
import { SYMBOLS } from './agents/roster';
import { TradingEngine } from './agents/tradingEngine';
import { loadConfig } from './config';
import { BinanceClient, explain } from './live/binanceClient';
import { BinanceVenue } from './live/binanceVenue';
import { acquireLock, haltFile } from './live/guard';
import { readTradingSettings, STATE_FILE } from './live/tradingSettings';
import { BinancePublicData } from './market/binance';
import { startOfficeServer } from './server/officeServer';
import { FileStore } from './store';
import { freshBrokerState, type Venue } from './venue/types';

/**
 * TRADE AI PRO — motor no seu computador.
 * PAPER (padrão): preços reais, ordens só no papel, nenhuma chave.
 * TESTNET / LIVE: ordens na Binance, só com as travas do engine/.env (ver docs/MODO-REAL.md).
 */

const time = () => new Date().toLocaleTimeString('pt-BR');
const log = (line: string) => console.log(`[${time()}] ${line}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const base = loadConfig();
  const trading = readTradingSettings(process.env);
  const cfg = trading.mode === 'PAPER' ? base : { ...base, dataUrl: trading.dataUrl };
  const store = new FileStore(cfg.dataDir, STATE_FILE[trading.mode]);
  const halt = haltFile(cfg.dataDir);

  let venue: Venue | undefined;
  let releaseLock = () => {};
  if (trading.mode !== 'PAPER') {
    if (fs.existsSync(halt)) {
      throw new Error(`Existe uma parada de emergência ativa (${halt}). Confira suas posições na Binance e apague esse arquivo para ligar o robô de novo.`);
    }
    releaseLock = acquireLock(cfg.dataDir, trading.mode);
    venue = new BinanceVenue({
      mode: trading.mode,
      client: new BinanceClient({ baseUrl: trading.restUrl, apiKey: trading.apiKey, apiSecret: trading.apiSecret }),
      state: store.load()?.broker ?? freshBrokerState(trading.maxCapital),
      maxCapital: trading.maxCapital,
      symbols: SYMBOLS,
      feeRate: cfg.feeRate,
      log,
    });
  }

  if (trading.mode === 'LIVE') {
    console.log('');
    console.log('  ================================================================');
    console.log('   ATENÇÃO: MODO REAL. O robô vai comprar e vender com o SEU dinheiro.');
    console.log(`   Teto de capital: ${trading.maxCapital} USDT · stop de ${(cfg.risk.stopLossPct * 100).toFixed(0)}% registrado na Binance`);
    console.log('   Você pode perder parte ou todo esse valor. Resultado passado não garante futuro.');
    console.log('   Para parar e vender tudo: npm run panic (em outro terminal)');
    console.log('  ================================================================');
    console.log('  Ligando em 10 segundos. Para desistir, aperte Ctrl+C agora.');
    await sleep(10_000);
  }

  let broadcast: (m: OfficeMessage) => void = () => {};
  const engine = new TradingEngine({ market: new BinancePublicData(cfg.dataUrl), cfg, store, venue, emit: (m) => broadcast(m), log });

  // confere chave, permissões, saldo e regras antes de abrir o escritório
  try {
    await engine.init();
  } catch (err) {
    releaseLock();
    throw new Error(explain(err));
  }

  const server = await startOfficeServer({
    host: cfg.host,
    port: cfg.port,
    staticDir: cfg.staticDir,
    password: cfg.officePassword,
    snapshot: () => engine.snapshot(),
  });
  broadcast = (m) => server.broadcast(m);

  const f = engine.finance();
  const title = { PAPER: 'modo PAPER (dinheiro simulado)', TESTNET: 'Binance TESTNET (dinheiro de teste)', LIVE: 'Binance · DINHEIRO REAL' }[trading.mode];
  console.log('');
  console.log(`  TRADE AI PRO — ${title}`);
  console.log(`  Escritório: ${server.url}${cfg.officePassword ? '  (protegido por senha)' : ''}`);
  console.log(`  Capital do robô: ${f.equity.value} USDT (início ${f.initialBalance.value} USDT)`);
  if (trading.mode === 'PAPER') console.log('  Preços reais da Binance. Nenhuma ordem real é enviada.');
  else console.log('  Ordens na Binance com stop registrado lá. Para vender tudo e parar: npm run panic');
  console.log('');

  await engine.tick();
  const tick = setInterval(() => void engine.tick().catch((e) => log(`erro no ciclo: ${String(e)}`)), cfg.tickMs);
  const lab = setInterval(() => void engine.runLab().catch((e) => log(`erro no laboratório: ${String(e)}`)), cfg.labIntervalMs);
  setTimeout(() => void engine.runLab().catch(() => {}), 5000);

  let stopping = false;
  const stop = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    clearInterval(tick);
    clearInterval(lab);
    clearInterval(watcher);
    store.save(engine.saved());
    await server.close();
    releaseLock();
    if (trading.mode !== 'PAPER' && engine.venue.openCount() > 0) {
      log(`Motor parado. ${engine.venue.openCount()} posição(ões) aberta(s) continuam protegidas pelos stops registrados na Binance.`);
      log('Para vender tudo: npm run panic');
    } else log('Motor parado. Carteira salva.');
    process.exit(code);
  };

  // parada de emergência pedida pelo npm run panic
  const watcher = setInterval(() => {
    if (trading.mode === 'PAPER' || stopping || engine.isHalted || !fs.existsSync(halt)) return;
    void (async () => {
      const res = await engine.emergencyStop('npm run panic');
      log(`Parada de emergência: ${res.sold} posição(ões) vendida(s).`);
      if (res.failed.length) log(`NÃO consegui vender: ${res.failed.join(', ')}. Venda pelo app da Binance.`);
      await stop(res.failed.length ? 1 : 0);
    })().catch((e) => log(`erro na parada de emergência: ${String(e)}`));
  }, 2000);

  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
}

main().catch((err) => {
  console.error(`\nNão foi possível iniciar o motor: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
