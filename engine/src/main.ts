import type { OfficeMessage } from '../../frontend/src/office3d/realtime/contract';
import { TradingEngine } from './agents/tradingEngine';
import { loadConfig } from './config';
import { BinancePublicData } from './market/binance';
import { startOfficeServer } from './server/officeServer';
import { FileStore } from './store';

/**
 * TRADE AI PRO — motor em modo PAPER.
 * Preços reais da Binance (dados públicos), ordens só no papel, nenhuma chave de API.
 */

const time = () => new Date().toLocaleTimeString('pt-BR');
const log = (line: string) => console.log(`[${time()}] ${line}`);

async function main() {
  const cfg = loadConfig();
  const store = new FileStore(cfg.dataDir);
  let broadcast: (m: OfficeMessage) => void = () => {};

  const engine = new TradingEngine({
    market: new BinancePublicData(cfg.dataUrl),
    cfg,
    store,
    emit: (m) => broadcast(m),
    log,
  });

  const server = await startOfficeServer({
    host: cfg.host,
    port: cfg.port,
    staticDir: cfg.staticDir,
    password: cfg.officePassword,
    snapshot: () => engine.snapshot(),
  });
  broadcast = (m) => server.broadcast(m);

  const f = engine.finance();
  console.log('');
  console.log('  TRADE AI PRO — motor em modo PAPER (dinheiro simulado)');
  console.log(`  Escritório: ${server.url}${cfg.officePassword ? '  (protegido por senha)' : ''}`);
  console.log(`  Carteira:   ${f.equity.value} USDT (início ${f.initialBalance.value} USDT)`);
  console.log('  Preços reais da Binance. Nenhuma ordem real é enviada.');
  console.log('');

  await engine.init();
  await engine.tick();
  const tick = setInterval(() => void engine.tick().catch((e) => log(`erro no ciclo: ${String(e)}`)), cfg.tickMs);
  const lab = setInterval(() => void engine.runLab().catch((e) => log(`erro no laboratório: ${String(e)}`)), cfg.labIntervalMs);
  setTimeout(() => void engine.runLab().catch(() => {}), 5000);

  const stop = async () => {
    clearInterval(tick);
    clearInterval(lab);
    store.save(engine.saved());
    await server.close();
    log('Motor parado. Carteira salva.');
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
}

main().catch((err) => {
  console.error(`Não foi possível iniciar o motor: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
