import type {
  AgentInfo,
  AgentState,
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
import { PaperBroker, type ClosedTrade } from '../paper/broker';
import { RiskEngine, type RiskEvent } from '../risk/riskEngine';
import type { SavedState, Store } from '../storeTypes';
import { backtest } from '../strategies/backtest';
import { approve, labCandidates, LAB_AGENTS, RISK_AGENT, SYMBOLS, TRADERS, type TraderDef } from './roster';

/**
 * Orquestra o escritório de verdade: preços reais → estratégias → motor de risco →
 * corretora PAPER → eventos para o escritório 3D. Nada aqui envia ordem real.
 */

export interface EngineDeps {
  market: MarketData;
  cfg: EngineConfig;
  store: Store;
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
const paper = (v: number | null): Metric => (v === null ? { value: null, source: 'UNAVAILABLE' } : { value: round2(v), source: 'PAPER' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class TradingEngine {
  readonly broker: PaperBroker;
  readonly risk: RiskEngine;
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
  private ticks = 0;
  private readonly now: () => number;
  private readonly log: (line: string) => void;

  constructor(private readonly deps: EngineDeps) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? (() => {});
    const saved = deps.store.load();
    const { cfg } = deps;
    this.broker = new PaperBroker(saved?.broker ?? PaperBroker.fresh(cfg.initialBalance), cfg.feeRate);
    const goal = cfg.goalPctOfAllocation * cfg.risk.positionFraction * this.broker.state.initialBalance;
    this.risk = new RiskEngine(cfg.risk, this.broker.state.initialBalance, goal, saved?.risk ?? RiskEngine.fresh(this.broker.state.cash, this.now()));
    if (saved) {
      this.lab = { running: 0, evaluatedTotal: saved.lab.evaluatedTotal, index: saved.lab.index };
      for (const [id, t] of Object.entries(saved.lastEvaluated ?? {})) this.lastEvaluated.set(id, t);
      this.rules = saved.rules ?? {};
      this.rulesAt = saved.rulesAt ?? 0;
      this.quotes = saved.quotes ?? {};
      if (saved.broker.initialBalance !== cfg.initialBalance) {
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

  private note(id: string, text: string) {
    const a = this.agents.get(id);
    if (a) a.lastEvent = text;
  }

  equity(): number {
    return this.broker.equity(this.quotes);
  }

  finance(): FinanceInfo {
    const s = this.broker.state;
    const equity = this.equity();
    return {
      currency: 'USDT',
      initialBalance: paper(s.initialBalance),
      currentBalance: paper(s.cash),
      equity: paper(equity),
      realizedPnl: paper(s.realizedPnl),
      unrealizedPnl: paper(this.broker.unrealized(this.quotes)),
      netPnl: paper(equity - s.initialBalance),
      openTrades: paper(this.broker.openCount()),
      closedTrades: paper(s.closedCount),
      winRate: paper(s.closedCount ? (s.wins / s.closedCount) * 100 : null),
    };
  }

  services(): ServiceInfo[] {
    return [
      { id: 'feed', name: 'Preços Binance (públicos)', status: this.feed },
      { id: 'risk', name: 'Motor de risco', status: this.risk.state.paused ? 'DEGRADED' : 'UP' },
      { id: 'paper', name: 'Corretora PAPER', status: 'UP' },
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
      pnl: a.pnl === null ? { value: null, source: 'UNAVAILABLE' } : paper(a.pnl),
      lastEvent: a.lastEvent,
      suspendedReason: this.risk.isSuspended(a.id, now) ? this.risk.suspensionReason(a.id) : null,
    }));
    return {
      type: 'snapshot',
      ts: new Date(now).toISOString(),
      payload: {
        mode: 'PAPER',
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
      broker: this.broker.state,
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
    if (this.busy) return;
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

    // suspensões vencidas
    this.handleRisk(this.risk.checkResumes(now), now);

    const iris = this.agents.get(RISK_AGENT.id)!;
    let irisReviews = 0;
    let irisEnforced = false;

    for (const t of TRADERS) {
      if (this.risk.isSuspended(t.id, now)) continue;
      const quote = this.quotes[t.symbol];
      if (!quote || now - quote.at > this.deps.cfg.risk.maxQuoteAgeMs || this.feed === 'DOWN') {
        this.setState(t.id, 'IDLE');
        continue;
      }
      const result = this.runTrader(t, quote, now);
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

  private runTrader(t: TraderDef, quote: Quote, now: number): { traded: boolean; reviewed: boolean; riskEvents: RiskEvent[] } {
    const out = { traded: false, reviewed: false, riskEvents: [] as RiskEvent[] };
    const a = this.agents.get(t.id)!;
    const pos = this.broker.position(t.id);

    // stop: sempre vale, mesmo com o sistema pausado
    if (pos && quote.bid <= pos.stopPrice) {
      const trade = this.broker.sell(t.id, quote, 'stop', now)!;
      out.traded = true;
      out.riskEvents = this.closed(t, trade, now);
      return out;
    }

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
      const trade = this.broker.sell(t.id, quote, 'signal', now)!;
      out.traded = true;
      out.riskEvents = this.closed(t, trade, now, signal.reason);
      return out;
    }
    if (signal.action === 'BUY' && !pos) {
      out.reviewed = true;
      const rules = this.rules[t.symbol] ?? FALLBACK_RULES;
      const size = this.risk.sizeEntry({ equity: this.equity(), cash: this.broker.state.cash, openCount: this.broker.openCount(), minNotional: rules.minNotional });
      if (!size.ok) {
        this.note(t.id, `Sinal de compra recusado pelo risco: ${size.reason}`);
        this.log(`${t.name}: compra ${t.symbol} recusada — ${size.reason}`);
        this.setState(t.id, 'WAITING');
        return out;
      }
      const res = this.broker.buy(t.id, t.symbol, quote, size.notional, rules, this.risk.stopPrice(quote.ask), now);
      if (!res.ok) {
        this.note(t.id, `Compra não executada: ${res.reason}`);
        this.setState(t.id, 'WAITING');
        return out;
      }
      out.traded = true;
      this.note(t.id, `Comprou ${t.symbol} a ${quote.ask} (${signal.reason})`);
      this.log(`COMPRA ${t.symbol} ${res.position.qty} @ ${quote.ask} = ${res.cost.toFixed(2)} USDT (${t.name}: ${signal.reason})`);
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
    const why = trade.reason === 'stop' ? 'stop de proteção' : (reason ?? 'sinal de saída');
    this.note(t.id, `Vendeu ${t.symbol} a ${trade.exitPrice} (${why}), resultado ${trade.pnl.toFixed(4)} USDT`);
    this.log(`VENDA ${t.symbol} ${trade.qty} @ ${trade.exitPrice} → ${trade.pnl >= 0 ? '+' : ''}${trade.pnl.toFixed(4)} USDT (${t.name}: ${why})`);
    this.setState(t.id, 'EXECUTING');
    this.send('trade.closed', {
      tradeId: trade.id,
      agentId: t.id,
      symbol: t.symbol,
      pnl: { value: Math.round(trade.pnl * 10000) / 10000, source: 'PAPER' },
      finance: this.finance(),
      agentStats: { pnl: paper(a.pnl), tradesAnalyzed: a.tradesAnalyzed },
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
          this.log(`${a.name} SUSPENSO — ${e.reason}`);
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
          this.log(`SISTEMA PAUSADO — ${e.reason}`);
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
