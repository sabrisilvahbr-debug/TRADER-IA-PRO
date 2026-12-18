import type { DataSource, RiskInfo, RiskLevel } from '../../../frontend/src/office3d/realtime/contract';
import type { RiskConfig } from '../settings';

/**
 * Motor de risco: a única parte que decide se uma operação pode acontecer.
 * Animações, o escritório e o BIDU nunca passam por aqui.
 */

export interface AgentRiskDay {
  realized: number;
  goalHit: boolean;
  suspendedUntil: number | null;
  reason: string | null;
}

export interface RiskState {
  dayKey: string;
  dayStartEquity: number;
  peakEquity: number;
  paused: boolean;
  pauseReason: string | null;
  level: RiskLevel;
  agents: Record<string, AgentRiskDay>;
}

export type RiskEvent =
  | { kind: 'agent_suspended'; agentId: string; reason: string }
  | { kind: 'agent_resumed'; agentId: string }
  | { kind: 'goal'; agentId: string }
  | { kind: 'level'; level: RiskLevel }
  | { kind: 'paused'; reason: string }
  | { kind: 'unpaused' };

export type SizeResult = { ok: true; notional: number } | { ok: false; reason: string };

const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);
const usdt = (n: number) => `${n.toFixed(2)} USDT`;

export class RiskEngine {
  constructor(
    private readonly cfg: RiskConfig,
    private readonly initialCapital: number,
    /** Meta diária de cada agente, em USDT. */
    readonly goalAmount: number,
    public state: RiskState,
    /** Origem dos valores mostrados no painel de risco (PAPER, SIMULATED na Testnet, REAL na conta de verdade). */
    private readonly source: DataSource = 'PAPER',
  ) {}

  static fresh(equity: number, now: number): RiskState {
    return { dayKey: dayKey(now), dayStartEquity: equity, peakEquity: equity, paused: false, pauseReason: null, level: 'NORMAL', agents: {} };
  }

  private agent(id: string): AgentRiskDay {
    return (this.state.agents[id] ??= { realized: 0, goalHit: false, suspendedUntil: null, reason: null });
  }

  get agentDailyLossLimit(): number {
    return this.cfg.agentDailyLossPct * this.initialCapital;
  }

  get dailyLossLimit(): number {
    return this.cfg.globalDailyLossPct * this.state.dayStartEquity;
  }

  /** Virada do dia (UTC): zera perdas e metas do dia e tira a pausa diária. */
  rollDay(now: number, equity: number): RiskEvent[] {
    const key = dayKey(now);
    if (key === this.state.dayKey) return [];
    const events: RiskEvent[] = [];
    this.state.dayKey = key;
    this.state.dayStartEquity = equity;
    for (const a of Object.values(this.state.agents)) {
      a.realized = 0;
      a.goalHit = false;
    }
    if (this.state.paused) {
      this.state.paused = false;
      this.state.pauseReason = null;
      events.push({ kind: 'unpaused' });
    }
    if (this.state.level !== 'NORMAL') this.state.level = 'NORMAL';
    return events;
  }

  isSuspended(agentId: string, now: number): boolean {
    const until = this.state.agents[agentId]?.suspendedUntil;
    return until != null && now < until;
  }

  suspensionReason(agentId: string): string | null {
    return this.state.agents[agentId]?.reason ?? null;
  }

  checkResumes(now: number): RiskEvent[] {
    const events: RiskEvent[] = [];
    for (const [agentId, a] of Object.entries(this.state.agents)) {
      if (a.suspendedUntil != null && now >= a.suspendedUntil) {
        a.suspendedUntil = null;
        a.reason = null;
        events.push({ kind: 'agent_resumed', agentId });
      }
    }
    return events;
  }

  sizeEntry(p: { equity: number; cash: number; openCount: number; minNotional: number }): SizeResult {
    if (this.state.paused) return { ok: false, reason: `sistema pausado pelo risco: ${this.state.pauseReason ?? ''}` };
    if (p.openCount >= this.cfg.maxOpenPositions) return { ok: false, reason: `limite de ${this.cfg.maxOpenPositions} posições abertas` };
    const notional = Math.min(p.equity * this.cfg.positionFraction, p.cash * 0.98);
    if (notional < p.minNotional * 1.02) return { ok: false, reason: `valor por operação (${usdt(notional)}) abaixo do mínimo da Binance` };
    return { ok: true, notional: Math.floor(notional * 100) / 100 };
  }

  stopPrice(entry: number): number {
    return entry * (1 - this.cfg.stopLossPct);
  }

  onTradeClosed(agentId: string, pnl: number, now: number): RiskEvent[] {
    const a = this.agent(agentId);
    a.realized += pnl;
    const events: RiskEvent[] = [];
    if (a.realized <= -this.agentDailyLossLimit && a.suspendedUntil == null) {
      a.suspendedUntil = now + this.cfg.agentSuspendMinutes * 60_000;
      a.reason = `Perda do dia ${usdt(-a.realized)} atingiu o limite de ${usdt(this.agentDailyLossLimit)} por agente. Pausa de ${this.cfg.agentSuspendMinutes} min.`;
      events.push({ kind: 'agent_suspended', agentId, reason: a.reason });
    }
    if (!a.goalHit && a.realized >= this.goalAmount) {
      a.goalHit = true;
      events.push({ kind: 'goal', agentId });
    }
    return events;
  }

  /** Avalia os limites globais com o patrimônio atual. */
  evaluate(equity: number, _now: number): RiskEvent[] {
    const events: RiskEvent[] = [];
    this.state.peakEquity = Math.max(this.state.peakEquity, equity);
    if (this.state.paused) return events;

    const dayLoss = Math.max(0, this.state.dayStartEquity - equity);
    const drawdown = (this.state.peakEquity - equity) / this.state.peakEquity;

    let pause: string | null = null;
    if (dayLoss >= this.dailyLossLimit) pause = `Perda diária de ${usdt(dayLoss)} atingiu o limite de ${usdt(this.dailyLossLimit)}`;
    else if (drawdown >= this.cfg.maxDrawdownPct) pause = `Queda de ${(drawdown * 100).toFixed(1)}% desde o pico do patrimônio`;

    if (pause) {
      this.state.paused = true;
      this.state.pauseReason = pause;
      this.state.level = 'PAUSADO';
      events.push({ kind: 'paused', reason: pause });
      return events;
    }
    const level: RiskLevel = dayLoss >= this.dailyLossLimit * this.cfg.cautionAt ? 'CAUTELA' : 'NORMAL';
    if (level !== this.state.level) {
      this.state.level = level;
      events.push({ kind: 'level', level });
    }
    return events;
  }

  info(equity: number): RiskInfo {
    const dayLoss = Math.max(0, this.state.dayStartEquity - equity);
    return {
      level: this.state.level,
      dailyLoss: { value: round(dayLoss), source: this.source },
      dailyLossLimit: { value: round(this.dailyLossLimit), source: this.source },
      drawdown: { value: round(Math.max(0, this.state.peakEquity - equity)), source: this.source },
      drawdownLimit: { value: round(this.state.peakEquity * this.cfg.maxDrawdownPct), source: this.source },
      message: this.state.paused
        ? `Novas entradas bloqueadas: ${this.state.pauseReason}. Libera na virada do dia (UTC).`
        : `Stop ${(this.cfg.stopLossPct * 100).toFixed(0)}% por operação · até ${this.cfg.maxOpenPositions} posições`,
    };
  }
}

const round = (n: number) => Math.round(n * 100) / 100;
