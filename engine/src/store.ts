import fs from 'node:fs';
import path from 'node:path';
import type { BrokerState } from './paper/broker';
import type { RiskState } from './risk/riskEngine';

/** Estado salvo em disco para a carteira PAPER continuar depois de reiniciar. */
export interface SavedState {
  version: 1;
  createdAt: string;
  broker: BrokerState;
  risk: RiskState;
  agents: Record<string, { tradesAnalyzed: number; pnl: number; lastEvent: string | null }>;
  lab: { evaluatedTotal: number; index: number };
}

export interface Store {
  load(): SavedState | null;
  save(state: SavedState): void;
}

export class FileStore implements Store {
  private readonly file: string;

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'state.json');
  }

  load(): SavedState | null {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8')) as SavedState;
      return data.version === 1 ? data : null;
    } catch {
      return null;
    }
  }

  save(state: SavedState): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
    fs.renameSync(tmp, this.file);
  }
}

export class MemoryStore implements Store {
  data: SavedState | null = null;
  load() {
    return this.data;
  }
  save(state: SavedState) {
    this.data = structuredClone(state);
  }
}
