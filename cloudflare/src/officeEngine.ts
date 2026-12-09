import { DurableObject } from 'cloudflare:workers';
import type { OfficeMessage } from '../../frontend/src/office3d/realtime/contract';
import { TradingEngine } from '../../engine/src/agents/tradingEngine';
import { BinancePublicData } from '../../engine/src/market/binance';
import { DEFAULT_ENGINE, type EngineConfig } from '../../engine/src/settings';
import type { SavedState, Store } from '../../engine/src/storeTypes';
import type { Env } from './env';

/**
 * O motor PAPER dentro de um Durable Object.
 * - Um alarme a cada 15 s roda um ciclo (preços → estratégias → risco → corretora PAPER).
 * - O estado (carteira, risco, agentes) fica no armazenamento do objeto.
 * - O escritório se conecta por WebSocket com hibernação: sem custo enquanto ocioso.
 * Nenhuma ordem real é enviada.
 */

class DurableStore implements Store {
  constructor(private readonly storage: DurableObjectStorage) {}
  load(): SavedState | null {
    const s = this.storage.kv.get<SavedState>('state');
    return s && s.version === 1 ? s : null;
  }
  save(state: SavedState): void {
    this.storage.kv.put('state', state);
  }
}

function workerConfig(env: Env): EngineConfig {
  const initial = Number(env.PAPER_INITIAL_BALANCE);
  return {
    ...DEFAULT_ENGINE,
    initialBalance: Number.isFinite(initial) && initial > 0 ? initial : DEFAULT_ENGINE.initialBalance,
    host: 'cloudflare',
    port: 0,
    officePassword: null,
    dataDir: '',
    staticDir: '',
  };
}

export class OfficeEngine extends DurableObject<Env> {
  private readonly cfg: EngineConfig;
  private readonly store: DurableStore;
  private readonly engine: TradingEngine;
  private readonly ready: Promise<void>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.cfg = workerConfig(env);
    this.store = new DurableStore(ctx.storage);
    const firstStart = this.store.load() === null;
    this.engine = new TradingEngine({
      market: new BinancePublicData(this.cfg.dataUrl),
      cfg: this.cfg,
      store: this.store,
      emit: (m) => this.broadcast(m),
      log: (line) => console.log(line),
      labDelayMs: 1500,
    });
    // reconstruído do estado salvo a cada vez que acorda; só anuncia no primeiro início
    this.ready = this.engine.init({ announce: firstStart }).then(() => this.store.save(this.engine.saved()));
  }

  /** Chamado pelo Worker e pelo cron: agenda o próximo ciclo se não houver um. */
  async ensureRunning(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  async alarm(): Promise<void> {
    try {
      await this.ready;
      await this.engine.tick();
      const lastLab = this.ctx.storage.kv.get<number>('lastLabAt') ?? 0;
      if (Date.now() - lastLab >= this.cfg.labIntervalMs) {
        this.ctx.storage.kv.put('lastLabAt', Date.now());
        await this.engine.runLab();
      }
      this.store.save(this.engine.saved());
    } catch (err) {
      console.error('ciclo do motor falhou', err);
    } finally {
      await this.ctx.storage.setAlarm(Date.now() + this.cfg.tickMs);
    }
  }

  /** Conexão do escritório (já autenticada pelo Worker). */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket esperado', { status: 426 });
    await this.ready;
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify(this.engine.snapshot()));
    await this.ensureRunning();
    return new Response(null, { status: 101, webSocket: client });
  }

  /** O escritório é somente leitura: mensagens recebidas são ignoradas. */
  async webSocketMessage(): Promise<void> {}

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code, 'fim');
    } catch {
      /* já fechado */
    }
  }

  private broadcast(m: OfficeMessage) {
    const data = JSON.stringify(m);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        /* conexão caindo */
      }
    }
  }
}
