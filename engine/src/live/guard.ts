import fs from 'node:fs';
import path from 'node:path';
import type { VenueMode } from '../venue/types';

/**
 * Travas de processo no computador:
 * - só um robô por modo de cada vez (dois robôs na mesma conta comprariam em dobro);
 * - arquivo PARAR: criado pelo `npm run panic`; enquanto existir, o robô vende tudo e não liga de novo.
 */

export const haltFile = (dataDir: string) => path.join(dataDir, 'PARAR');
const lockFile = (dataDir: string, mode: VenueMode) => path.join(dataDir, `${mode.toLowerCase()}.lock`);

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Processo vivo que segura a trava deste modo, se houver. */
export function lockHolder(dataDir: string, mode: VenueMode): number | null {
  try {
    const pid = Number(fs.readFileSync(lockFile(dataDir, mode), 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 && pid !== process.pid && alive(pid) ? pid : null;
  } catch {
    return null;
  }
}

/** Pega a trava ou lança erro se outro robô do mesmo modo estiver rodando. Devolve a função que solta a trava. */
export function acquireLock(dataDir: string, mode: VenueMode): () => void {
  fs.mkdirSync(dataDir, { recursive: true });
  const holder = lockHolder(dataDir, mode);
  if (holder) throw new Error(`Já existe um robô ${mode} rodando neste computador (processo ${holder}). Feche o outro antes.`);
  const file = lockFile(dataDir, mode);
  fs.writeFileSync(file, String(process.pid));
  return () => {
    try {
      if (fs.readFileSync(file, 'utf8').trim() === String(process.pid)) fs.unlinkSync(file);
    } catch {
      /* já removida */
    }
  };
}
