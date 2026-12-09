import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config';

/** Apaga a carteira PAPER salva para recomeçar do saldo inicial. */
const cfg = loadConfig();
const file = path.join(cfg.dataDir, 'state.json');
if (fs.existsSync(file)) {
  const backup = path.join(cfg.dataDir, `state-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.renameSync(file, backup);
  console.log(`Carteira PAPER zerada. Cópia da anterior: ${backup}`);
} else {
  console.log('Nenhuma carteira salva. Nada a fazer.');
}
