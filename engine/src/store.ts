import fs from 'node:fs';
import path from 'node:path';
import type { SavedState, Store } from './storeTypes';

export type { SavedState, Store } from './storeTypes';

export class FileStore implements Store {
  private readonly file: string;

  constructor(dir: string, fileName = 'state.json') {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, fileName);
  }

  get path(): string {
    return this.file;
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
