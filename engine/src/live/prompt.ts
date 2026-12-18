import readline from 'node:readline';

/**
 * Perguntas no terminal. Com `hidden`, o que você digita (ou cola) aparece como ****.
 * Funciona no Prompt de Comando, PowerShell, Terminal do Mac e Linux.
 */
export class Prompter {
  private lines: string[] = [];
  private waiting: ((line: string | null) => void) | null = null;
  private closed = false;
  private rl: readline.Interface | null = null;

  constructor(
    private readonly input: NodeJS.ReadStream = process.stdin,
    private readonly output: NodeJS.WriteStream = process.stdout,
  ) {
    // entrada que não é um terminal (testes, arquivo): lê linha a linha
    if (!input.isTTY) {
      this.rl = readline.createInterface({ input, terminal: false });
      this.rl.on('line', (l) => (this.waiting ? this.take(l) : this.lines.push(l)));
      this.rl.on('close', () => {
        this.closed = true;
        this.waiting?.(null);
      });
    }
  }

  private take(l: string) {
    const w = this.waiting;
    this.waiting = null;
    w?.(l);
  }

  async ask(question: string, opts: { hidden?: boolean } = {}): Promise<string> {
    this.output.write(question);
    if (this.rl) {
      const line = this.lines.shift() ?? (this.closed ? null : await new Promise<string | null>((r) => (this.waiting = r)));
      if (line === null) throw new Error('entrada encerrada');
      this.output.write(opts.hidden ? `${'*'.repeat(Math.min(line.length, 12))}\n` : `${line}\n`);
      return line.trim();
    }
    return this.raw(Boolean(opts.hidden));
  }

  private raw(hidden: boolean): Promise<string> {
    const { input, output } = this;
    return new Promise((resolve) => {
      let value = '';
      const finish = () => {
        input.off('data', onData);
        input.setRawMode(false);
        input.pause();
        output.write('\n');
        resolve(value.trim());
      };
      const onData = (chunk: Buffer | string) => {
        for (const ch of chunk.toString('utf8')) {
          if (ch === '\r' || ch === '\n') return finish();
          if (ch === '\u0003') {
            output.write('\nCancelado.\n');
            process.exit(130);
          }
          if (ch === '\u007f' || ch === '\b') {
            if (value) {
              value = value.slice(0, -1);
              output.write('\b \b');
            }
            continue;
          }
          if (ch < ' ') continue;
          value += ch;
          output.write(hidden ? '*' : ch);
        }
      };
      input.setRawMode(true);
      input.resume();
      input.on('data', onData);
    });
  }

  close() {
    this.rl?.close();
  }
}
