import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config';
import { lockHolder } from './live/guard';
import { readTradingSettings, STATE_FILE } from './live/tradingSettings';
import type { SavedState } from './storeTypes';

/**
 * Zera a carteira do modo atual (PAPER, TESTNET ou LIVE) para recomeçar do saldo inicial / teto.
 * Guarda uma cópia da anterior. Em TESTNET e LIVE, só com o robô desligado e sem posições abertas.
 */
const cfg = loadConfig();
const { mode } = readTradingSettings(process.env);
const file = path.join(cfg.dataDir, STATE_FILE[mode]);

if (!fs.existsSync(file)) {
  console.log(`Nenhuma carteira ${mode} salva. Nada a fazer.`);
} else {
  if (mode !== 'PAPER') {
    if (lockHolder(cfg.dataDir, mode)) {
      console.error('O robô está ligado. Feche-o antes de zerar a carteira.');
      process.exit(1);
    }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as SavedState;
    const open = Object.keys(saved.broker.positions ?? {}).length + Object.keys(saved.broker.pending ?? {}).length;
    if (open) {
      console.error(`Há ${open} posição(ões) ou ordem(ns) do robô ainda abertas. Rode npm run panic primeiro.`);
      process.exit(1);
    }
  }
  const backup = file.replace(/\.json$/, `-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.renameSync(file, backup);
  console.log(`Carteira ${mode} zerada. Cópia da anterior: ${backup}`);
}
