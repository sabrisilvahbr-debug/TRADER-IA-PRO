/** Edição do arquivo engine/.env sem perder comentários nem outras linhas. */

const LINE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/;

export function updateEnv(text: string, changes: Record<string, string>): string {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const done = new Set<string>();
  const out = lines.map((line) => {
    const key = LINE.exec(line)?.[1];
    if (key !== undefined && Object.hasOwn(changes, key)) {
      done.add(key);
      return `${key}=${changes[key]}`;
    }
    return line;
  });
  while (out.length && out.at(-1)!.trim() === '') out.pop();
  for (const [k, v] of Object.entries(changes)) if (!done.has(k)) out.push(`${k}=${v}`);
  return `${out.join('\n')}\n`;
}

/** Mostra só o começo e o fim da chave, para você reconhecer qual é sem expô-la. */
export function maskKey(key: string): string {
  return key.length <= 8 ? '****' : `${key.slice(0, 4)}…${key.slice(-4)}`;
}
