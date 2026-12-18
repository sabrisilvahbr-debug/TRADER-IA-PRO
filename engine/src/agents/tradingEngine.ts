import type {
  AgentInfo,
  AgentState,
  DataSource,
  Department,
  FinanceInfo,
  Metric,
  MessageType,
  OfficeMessage,
  PayloadByType,
  ServiceInfo,
  ServiceStatus,
  SystemStatus,
} from '../../../frontend/src/office3d/realtime/contract';
import type { EngineConfig } from '../settings';
import type { Candle, MarketData, Quote, SymbolRules } from '../market/types';
import { PaperBroker, PaperVenue } from '../paper/broker';
import { RiskEngine, type RiskEvent } from '../risk/riskEngine';
import type { SavedState, Store } from '../storeTypes';
import { backtest } from '../strategies/backtest';
import { MODE_OF, SOURCE_OF, type ClosedTrade, type Venue } from '../venue/types';
import { approve, labCandidates, LAB_AGENTS, RISK_AGENT, SYMBOLS, TRADERS, type TraderDef } from './roster';

/**
 * Orquestra o escritório de verdade: preços reais → estratégias → motor de risco →
 * corretora (PAPER por padrão; Binance só quando o computador do usuário liga esse modo)
 * → eventos para o escritório 3D. O escritório só recebe; nunca manda ordem.
 */

export interface EngineDeps {
  market: MarketData;
  cfg: EngineConfig;
  store: Store;
  /** Onde as ordens são executadas. Sem isto, é a corretora PAPER. */
  venue?: Venue;
  emit: (m: OfficeMessage) => void;
  now?: () => number;
  log?: (line: string) => void;
  /** Pausa entre início e fim de cada simulação do laboratório (só para ficar visível no escritório). */
  labDelayMs?: number;
}

interface Runtime {
  id: string;
  name: string;
  role: string;
  department: Department;
  state: AgentState;
  strategy: string | null;
  tradesAnalyzed: number;
  /** Resultado acumulado (só traders). */
  pnl: number | null;
  lastEvent: string | null;
}

const FALLBACK_RULES: SymbolRules = { stepSize: 0.00001, minQty: 0.00001, minNotional: 5 };
const round2 = (n: number) => Math.round(n * 100) / 100;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const WHY: Record<ClosedTrade['reason'], string> = {
  stop: 'stop de proteção',
  signal: 'sinal de saída',
  emergency: 'parada de emergência',
  external: 'posição vendida fora do robô',
};

export class TradingEngine {
  readonly venue: Venue;
  readonly risk: RiskEngine;
  private readonly source: DataSource;
  private readonly tag: string;
  private readonly agents = new Map<string, Runtime>();
  private readonly candles = new Map<string, Candle[]>();
  private readonly lastEvaluated = new Map<string, number>();
  private readonly labCache = new Map<string, { at: number; candles: Candle[] }>();
  private readonly candidates = labCandidates();
  private quotes: Record<string, Quote> = {};
  private rules: Record<string, SymbolRules> = {};
  private rulesAt = 0;
  private feed: ServiceStatus = 'UP';
  private feedFailures = 0;
  private system: SystemStatus = 'RUNNING';
  private lab = { running: 0, evaluatedTotal: 0, index: 0 };
  private busy = false;
  private halted = false;
  private ticks = 0;
  private readonly now: () => number;
  private readonly log: (line: string) => void;

  constructor(private readonly deps: EngineDeps) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? (() => {});
    const saved = deps.store.load();
    const { cfg } = deps;
    this.venue = deps.venue ?? new PaperVenue(saved?.broker ?? PaperBroker.fresh(cfg.initialBalance), cfg.feeRate);
    this.venue.persist = () => this.deps.store.save(this.saved());
    this.source = SOURCE_OF[this.venue.mode];
    this.tag = this.venue.mode === 'LIVE' ? '[REAL] ' : this.venue.mode === 'TESTNET' ? '[TESTNET] ' : '';
    const initial = this.venue.state.initialBalance;
    const goal = cfg.goalPctOfAllocation * cfg.risk.positionFraction * initial;
    this.risk = new RiskEngine(cfg.risk, initial, goal, saved?.risk ?? RiskEngine.fresh(this.venue.state.cash, this.now()), this.source);
    if (saved) {
      this.lab = { running: 0, evaluatedTotal: saved.lab.evaluatedTotal, index: saved.lab.index };
      for (const [id, t] of Object.entries(saved.lastEvaluated ?? {})) this.lastEvaluated.set(id, t);
      this.rules = saved.rules ?? {};
      this.rulesAt = saved.rulesAt ?? 0;
      this.quotes = saved.quotes ?? {};
      if (this.venue.mode === 'PAPER' && saved.broker.initialBalance !== cfg.initialBalance) {
        this.log(`Carteira salva começou com ${saved.broker.initialBalance} USDT (config pede ${cfg.initialBalance}). Para recomeçar: npm run reset`);
      }
    }

    for (const t of TRADERS) {
      const s = saved?.agents[t.id];
      this.agents.set(t.id, {
        id: t.id,
        name: t.name,
        role: t.role,
        department: 'TRADING',
        state: 'ANALYZING',
        strategy: `${t.strategy.label} · ${t.symbol}`,
        tradesAnalyzed: s?.tradesAnalyzed ?? 0,
        pnl: s?.pnl ?? 0,
        lastEvent: s?.lastEvent ?? null,
      });
    }
    for (const a of LAB_AGENTS) {
      const s = saved?.agents[a.id];
      this.agents.set(a.id, { ...a, department: 'STRATEGY', state: 'SIMULATING', strategy: 'Backtests com dados históricos reais', tradesAnalyzed: s?.tradesAnalyzed ?? 0, pnl: null, lastEvent: s?.lastEvent ?? null });
    }
    const iris = saved?.agents[RISK_AGENT.id];
    this.agents.set(RISK_AGENT.id, { ...RISK_AGENT, department: 'RISK', state: 'ANALYZING', strategy: 'Limites diários e stop por operação', tradesAnalyzed: iris?.tradesAnalyzed ?? 0, pnl: null, lastEvent: iris?.lastEvent ?? null });

    // quem estava suspenso continua suspenso
    for (const t of TRADERS) if (this.risk.isSuspended(t.id, this.now())) this.agents.get(t.id)!.state = 'SUSPENDED';
    if (this.risk.state.paused) this.system = 'PAUSED';
  }

  // ------------------------------------------------------------------ mensagens

  private send<K extends MessageType>(type: K, payload: PayloadByType[K]) {
    this.deps.emit({ type, ts: new Date(this.now()).toISOString(), payload } as OfficeMessage);
  }

  private setState(id: string, state: AgentState) {
    const a = this.agents.get(id);
    if (!a || a.state === state) return;
    a.state = state;
    this.send('agent.status_changed', { agentId: id, state });
  }

  private metric(v: number | null): Metric {
    return v === null ? { value: null, source: 'UNAVAILABLE' } : { value: round2(v), source: this.source };
  }

  private note(id: string, text: string) {
    const a = this.agents.get(id);
    if (a) a.lastEvent = text;
  }

  equity(): number {
    return this.venue.equity(this.quotes);
  }

  finance(): FinanceInfo {
    const s = this.venue.state;
    const equity = this.equity();
    const m = (v: number | null) => this.metric(v);
    return {
      currency: 'USDT',
      initialBalance: m(s.initialBalance),
      currentBalance: m(s.cash),
      equity: m(equity),
      realizedPnl: m(s.realizedPnl),
      unrealizedPnl: m(this.venue.unrealized(this.quotes)),
      netPnl: m(equity - s.initialBalance),
      openTrades: m(this.venue.openCount()),
      closedTrades: m(s.closedCount),
      winRate: m(s.closedCount ? (s.wins / s.closedCount) * 100 : null),
    };
  }

  services(): ServiceInfo[] {
    return [
      { id: 'feed', name: 'Preços Binance (públicos)', status: this.feed },
      { id: 'risk', name: 'Motor de risco', status: this.risk.state.paused ? 'DEGRADED' : 'UP' },
      { id: 'paper', name: this.venue.label, status: this.halted ? 'DOWN' : this.venue.health() },
      { id: 'lab', name: 'Strategy Lab', status: 'UP' },
    ];
  }

  snapshot(): OfficeMessage {
    const now = this.now();
    const agents: AgentInfo[] = [...this.agents.values()].map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      department: a.department,
      state: a.state,
      strategy: a.strategy,
      tradesAnalyzed: a.tradesAnalyzed,
      pnl: this.metric(a.pnl),
      lastEvent: a.lastEvent,
      suspendedReason: this.risk.isSuspended(a.id, now) ? this.risk.suspensionReason(a.id) : null,
    }));
    return {
      type: 'snapshot',
      ts: new Date(now).toISOString(),
      payload: {
        mode: MODE_OF[this.venue.mode],
        system: { status: this.system },
        agents,
        finance: this.finance(),
        risk: this.risk.info(this.equity()),
        lab: { running: this.lab.running, evaluatedTotal: this.lab.evaluatedTotal },
        services: this.services(),
      },
    };
  }

  saved(): SavedState {
    const agents: SavedState['agents'] = {};
    for (const a of this.agents.values()) agents[a.id] = { tradesAnalyzed: a.tradesAnalyzed, pnl: a.pnl ?? 0, lastEvent: a.lastEvent };
    return {
      version: 1,
      createdAt: this.deps.store.load()?.createdAt ?? new Date(this.now()).toISOString(),
      broker: this.venue.state,
      risk: this.risk.state,
      agents,
      lab: { evaluatedTotal: this.lab.evaluatedTotal, index: this.lab.index },
      lastEvaluated: Object.fromEntries(this.lastEvaluated),
      rules: this.rules,
      rulesAt: this.rulesAt,
      quotes: this.quotes,
    };
  }

  // ------------------------------------------------------------------ ciclo

  /**
   * Prepara o motor. `announce` avisa o escritório que os traders começaram
   * (desligado quando o motor só está sendo reconstruído a partir do estado salvo).
   */
  async init(opts: { announce?: boolean } = {}): Promise<void> {
    // na Binance: confere a chave, o saldo e as regras antes de qualquer coisa (lança erro se algo não estiver seguro)
    await this.venue.init();
    const fresh = Object.keys(this.rules).length >= SYMBOLS.length && this.now() - this.rulesAt < 24 * 3600_000;
    if (!fresh) {
      try {
        this.rules = await this.deps.market.rules(SYMBOLS);
        this.rulesAt = this.now();
      } catch (err) {
        this.log(`Não consegui ler as regras de lote da Binance (${String(err)}). Usando mínimos conservadores.`);
      }
    }
    if (opts.announce === false) return;
    for (const t of TRADERS) {
      this.send('agent.started_work', { agentId: t.id, task: `análise ${t.symbol} ${t.strategy.interval}`, strategy: `${t.strategy.label} · ${t.symbol}` });
    }
  }

  /** Um passo do motor. Seguro chamar em intervalos: não roda dois ao mesmo tempo. */
  async tick(): Promise<void> {
    if (this.busy || this.halted) return;
    this.busy = true;
    try {
      await this.step();
    } finally {
      this.busy = false;
    }
  }

  private async step() {
    const now = this.now();
    this.ticks += 1;
    let changed = false;

    this.handleRisk(this.risk.rollDay(now, this.equity()), now);

    // preços
    try {
      this.quotes = { ...this.quotes, ...(await this.deps.market.quotes(SYMBOLS)) };
      await this.refreshCandles(now);
      this.feedFailures = 0;
      this.feed = 'UP';
    } catch (err) {
      this.feedFailures += 1;
      if (this.feedFailures >= 2) this.feed = 'DOWN';
      this.log(`Falha ao buscar preços (${this.feedFailures}x): ${String(err)}`);
    }

    // stops e ordens pendentes (na Binance o stop fica registrado lá; aqui só conferimos)
    const maxAge = this.deps.cfg.risk.maxQuoteAgeMs;
    const fresh = this.feed === 'DOWN' ? {} : Object.fromEntries(Object.entries(this.quotes).filter(([, q]) => now - q.at <= maxAge));
    try {
      for (const trade of await this.venue.sync(fresh, now)) {
        const t = TRADERS.find((x) => x.id === trade.agentId);
        if (t) this.closed(t, trade, now);
        changed = true;
      }
    } catch (err) {
      this.log(`${this.tag}Falha ao conferir stops: ${String(err)}`);
    }

    // suspensões vencidas
    this.handleRisk(this.risk.checkResumes(now), now);

    const iris = this.agents.get(RISK_AGENT.id)!;
    let irisReviews = 0;
    let irisEnforced = false;

    for (const t of TRADERS) {
      if (this.risk.isSuspended(t.id, now)) continue;
      const quote = fresh[t.symbol];
      if (!quote) {
        this.setState(t.id, 'IDLE');
        continue;
      }
      let result: Awaited<ReturnType<TradingEngine['runTrader']>>;
      try {
        result = await this.runTrader(t, quote, now);
      } catch (err) {
        this.log(`${this.tag}${t.name}: erro ao operar ${t.symbol}: ${String(err)}`);
        this.setState(t.id, 'WAITING');
        continue;
      }
      changed ||= result.traded;
      if (result.reviewed) irisReviews += 1;
      if (result.riskEvents.some((e) => e.kind === 'agent_suspended')) irisEnforced = true;
    }

    // limites globais
    const globalEvents = this.risk.evaluate(this.equity(), now);
    if (globalEvents.length) irisEnforced = true;
    this.handleRisk(globalEvents, now);

    const status: SystemStatus = this.risk.state.paused ? 'PAUSED' : this.feed === 'DOWN' ? 'DEGRADED' : 'RUNNING';
    if (status !== this.system) {
      this.system = status;
      this.send('system.status_changed', { status, risk: this.risk.info(this.equity()), services: this.services() });
    }

    iris.tradesAnalyzed += irisReviews;
    this.setState(RISK_AGENT.id, irisEnforced ? 'EXECUTING' : this.risk.state.paused ? 'WAITING' : 'ANALYZING');

    this.deps.emit(this.snapshot());
    if (changed || this.ticks % 4 === 0) this.deps.store.save(this.saved());
  }

  private async refreshCandles(now: number) {
    const pairs = new Map<string, TraderDef>();
    for (const t of TRADERS) pairs.set(`${t.symbol}|${t.strategy.interval}`, t);
    const stale = [...pairs].filter(([key]) => {
      const cached = this.candles.get(key);
      return !cached || cached.at(-1)!.closeTime < now;
    });
    // em paralelo: na Cloudflare o tempo de espera conta como duração
    const fresh = await Promise.all(stale.map(([, t]) => this.deps.market.candles(t.symbol, t.strategy.interval, 150)));
    stale.forEach(([key], i) => this.candles.set(key, fresh[i]!));
  }

  private async runTrader(t: TraderDef, quote: Quote, now: number): Promise<{ traded: boolean; reviewed: boolean; riskEvents: RiskEvent[] }> {
    const out = { traded: false, reviewed: false, riskEvents: [] as RiskEvent[] };
    const a = this.agents.get(t.id)!;
    const pos = this.venue.position(t.id);

    const closed = (this.candles.get(`${t.symbol}|${t.strategy.interval}`) ?? []).filter((c) => c.closeTime < now);
    const last = closed.at(-1);
    if (!last || closed.length < t.strategy.minCandles) {
      this.setState(t.id, pos ? 'WORKING' : 'ANALYZING');
      return out;
    }
    if (this.lastEvaluated.get(t.id) === last.openTime) {
      // mesma vela: só sai de EXECUTING/IDLE; WAITING (recusa do risco) fica até a próxima vela
      if (a.state !== 'WAITING') this.setState(t.id, pos ? 'WORKING' : 'ANALYZING');
      return out;
    }
    this.lastEvaluated.set(t.id, last.openTime);
    a.tradesAnalyzed += 1;

    const signal = t.strategy.evaluate(closed, Boolean(pos));
    if (signal.action === 'SELL' && pos) {
      const trade = await this.venue.sell(t.id, quote, 'signal', now);
      if (!trade) {
        this.note(t.id, `Venda de ${t.symbol} não concluída; o stop continua protegendo a posição`);
        this.setState(t.id, 'WAITING');
        return out;
      }
      out.traded = true;
      out.riskEvents = this.closed(t, trade, now, trade.reason === 'signal' ? signal.reason : undefined);
      return out;
    }
    if (signal.action === 'BUY' && !pos) {
      out.reviewed = true;
      const rules = this.rules[t.symbol] ?? FALLBACK_RULES;
      const size = this.risk.sizeEntry({ equity: this.equity(), cash: this.venue.state.cash, openCount: this.venue.openCount(), minNotional: rules.minNotional });
      if (!size.ok) {
        this.note(t.id, `Sinal de compra recusado pelo risco: ${size.reason}`);
        this.log(`${this.tag}${t.name}: compra ${t.symbol} recusada — ${size.reason}`);
        this.setState(t.id, 'WAITING');
        return out;
      }
      const res = await this.venue.buy({ agentId: t.id, symbol: t.symbol, quote, notional: size.notional, rules, stopPrice: this.risk.stopPrice(quote.ask), now });
      if (!res.ok) {
        this.note(t.id, `Compra não executada: ${res.reason}`);
        this.log(`${this.tag}${t.name}: compra ${t.symbol} não executada — ${res.reason}`);
        this.setState(t.id, 'WAITING');
        return out;
      }
      out.traded = true;
      const price = res.position.entryPrice;
      this.note(t.id, `Comprou ${t.symbol} a ${price} (${signal.reason})`);
      this.log(`${this.tag}COMPRA ${t.symbol} ${res.position.qty} @ ${price} = ${res.cost.toFixed(2)} USDT, stop ${res.position.stopPrice} (${t.name}: ${signal.reason})`);
      this.setState(t.id, 'EXECUTING');
      this.send('trade.opened', { tradeId: res.tradeId, agentId: t.id, symbol: t.symbol, side: 'BUY', finance: this.finance(), agentStats: { tradesAnalyzed: a.tradesAnalyzed } });
      return out;
    }
    this.setState(t.id, pos ? 'WORKING' : 'ANALYZING');
    return out;
  }

  private closed(t: TraderDef, trade: ClosedTrade, now: number, reason?: string): RiskEvent[] {
    const a = this.agents.get(t.id)!;
    a.pnl = (a.pnl ?? 0) + trade.pnl;
    const why = reason ?? WHY[trade.reason];
    this.note(t.id, `Vendeu ${t.symbol} a ${trade.exitPrice} (${why}), resultado ${trade.pnl.toFixed(4)} USDT`);
    this.log(`${this.tag}VENDA ${t.symbol} ${trade.qty} @ ${trade.exitPrice} → ${trade.pnl >= 0 ? '+' : ''}${trade.pnl.toFixed(4)} USDT (${t.name}: ${why})`);
    this.setState(t.id, 'EXECUTING');
    this.send('trade.closed', {
      tradeId: trade.id,
      agentId: t.id,
      symbol: t.symbol,
      pnl: { value: Math.round(trade.pnl * 10000) / 10000, source: this.source },
      finance: this.finance(),
      agentStats: { pnl: this.metric(a.pnl), tradesAnalyzed: a.tradesAnalyzed },
    });
    const events = this.risk.onTradeClosed(t.id, trade.pnl, now);
    this.handleRisk(events, now);
    return events;
  }

  private handleRisk(events: RiskEvent[], now: number) {
    for (const e of events) {
      switch (e.kind) {
        case 'agent_suspended': {
          const a = this.agents.get(e.agentId)!;
          this.send('risk.limit_reached', { agentId: e.agentId, limit: 'agent_daily_loss', reason: e.reason, risk: this.risk.info(this.equity()) });
          a.state = 'SUSPENDED';
          this.note(e.agentId, `Suspenso: ${e.reason}`);
          this.send('agent.suspended', { agentId: e.agentId, reason: e.reason });
          this.log(`${this.tag}${a.name} SUSPENSO — ${e.reason}`);
          break;
        }
        case 'agent_resumed': {
          const a = this.agents.get(e.agentId);
          if (!a) break;
          a.state = 'ANALYZING';
          this.note(e.agentId, 'Voltou ao trabalho após a pausa de risco');
          this.send('agent.resumed', { agentId: e.agentId, state: 'ANALYZING' });
          break;
        }
        case 'goal': {
          const a = this.agents.get(e.agentId)!;
          this.note(e.agentId, `Atingiu a meta do dia (${this.risk.goalAmount.toFixed(2)} USDT)`);
          this.send('agent.status_changed', { agentId: e.agentId, state: a.state, reason: 'GOAL_REACHED' });
          break;
        }
        case 'paused':
          this.send('risk.limit_reached', { limit: 'global', reason: e.reason, risk: this.risk.info(this.equity()) });
          this.note(RISK_AGENT.id, `Pausou novas entradas: ${e.reason}`);
          this.log(`${this.tag}SISTEMA PAUSADO — ${e.reason}`);
          break;
        case 'level':
          this.send('system.status_changed', { risk: this.risk.info(this.equity()) });
          break;
        case 'unpaused':
          this.note(RISK_AGENT.id, `Novo dia (${new Date(now).toISOString().slice(0, 10)}): entradas liberadas`);
          break;
      }
    }
  }

  // ------------------------------------------------------------------ parada de emergência

  get isHalted(): boolean {
    return this.halted;
  }

  /**
   * Vende todas as posições do robô e para o motor (sem novas operações até reiniciar).
   * Espera o ciclo em andamento terminar para não enviar ordens ao mesmo tempo.
   */
  async emergencyStop(why: string): Promise<{ sold: number; failed: string[] }> {
    this.halted = true;
    for (let i = 0; i < 600 && this.busy; i++) await sleep(100);
    this.busy = true;
    const result = { sold: 0, failed: [] as string[] };
    try {
      const now = this.now();
      this.log(`${this.tag}PARADA DE EMERGÊNCIA — ${why}`);
      for (const t of TRADERS) {
        if (!this.venue.position(t.id)) continue;
        try {
          const trade = await this.venue.sell(t.id, this.quotes[t.symbol], 'emergency', now);
          if (trade) {
            this.closed(t, trade, now);
            result.sold += 1;
          } else result.failed.push(t.symbol);
        } catch (err) {
          this.log(`${this.tag}${t.name}: não consegui vender ${t.symbol}: ${String(err)}`);
          result.failed.push(t.symbol);
        }
      }
      for (const t of TRADERS) this.setState(t.id, 'IDLE');
      this.system = 'STOPPED';
      this.note(RISK_AGENT.id, `Parada de emergência: ${why}`);
      this.send('system.status_changed', { status: 'STOPPED', risk: this.risk.info(this.equity()), services: this.services() });
      this.deps.emit(this.snapshot());
      this.deps.store.save(this.saved());
    } finally {
      this.busy = false;
    }
    return result;
  }

  // ------------------------------------------------------------------ Strategy Lab

  private async labCandles(symbol: string, interval: TraderDef['strategy']['interval']): Promise<Candle[]> {
    const key = `${symbol}|${interval}`;
    const cached = this.labCache.get(key);
    if (cached && this.now() - cached.at < 30 * 60_000) return cached.candles;
    const now = this.now();
    const candles = (await this.deps.market.candles(symbol, interval, 1000)).filter((c) => c.closeTime < now);
    this.labCache.set(key, { at: now, candles });
    return candles;
  }

  /** Uma simulação do laboratório (alternando os dois agentes). */
  async runLab(): Promise<void> {
    if (this.lab.running) return;
    const agent = LAB_AGENTS[this.lab.index % LAB_AGENTS.length]!;
    const cand = this.candidates[this.lab.index % this.candidates.length]!;
    const simulationId = `sim-${this.lab.index + 1}`;
    const name = `${cand.strategy.label} · ${cand.symbol}`;
    let candles: Candle[];
    try {
      candles = await this.labCandles(cand.symbol, cand.strategy.interval);
    } catch (err) {
      this.log(`Strategy Lab sem dados históricos: ${String(err)}`);
      return;
    }
    this.lab.index += 1;
    this.lab.running = 1;
    this.send('simulation.started', { simulationId, agentId: agent.id, strategy: name, running: 1 });
    await sleep(this.deps.labDelayMs ?? 4000);
    const r = backtest(cand.strategy, candles, { feeRate: this.deps.cfg.feeRate, stopLossPct: this.deps.cfg.risk.stopLossPct });
    const ok = approve(r);
    this.lab.running = 0;
    this.lab.evaluatedTotal += 1;
    const runtime = this.agents.get(agent.id)!;
    runtime.tradesAnalyzed += 1;
    const pf = r.profitFactor >= 99 ? '∞' : r.profitFactor.toFixed(2).replace('.', ',');
    const summary = `${name} (PF ${pf} · ${r.trades} ops · ${r.netReturnPct >= 0 ? '+' : ''}${r.netReturnPct.toFixed(1).replace('.', ',')}% em ${candles.length} velas)`;
    this.note(agent.id, `${ok ? 'Aprovou' : 'Reprovou'} ${summary}`);
    this.send('simulation.completed', { simulationId, agentId: agent.id, strategy: summary, approved: ok, running: 0, evaluatedTotal: this.lab.evaluatedTotal });
  }
}
