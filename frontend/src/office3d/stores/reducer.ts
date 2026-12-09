import {
  FINANCE_KEYS,
  GOAL_REACHED,
  UNAVAILABLE,
  type AgentInfo,
  type AgentState,
  type AgentStats,
  type FinanceInfo,
  type LabInfo,
  type Metric,
  type OfficeMessage,
  type RiskInfo,
  type ServiceInfo,
  type SystemStatus,
  type TradingMode,
} from '../realtime/contract';
import { STATE_LABEL } from '../labels';

/**
 * Lógica pura que transforma mensagens do backend no estado do escritório.
 * Não inventa valores: só copia o que veio, e marca o resto como UNAVAILABLE.
 */

export type ConnectionStatus = 'unconfigured' | 'connecting' | 'online' | 'offline';

export type ConsoleKind =
  | 'info'
  | 'analysis'
  | 'simulation'
  | 'approved'
  | 'trade_open'
  | 'trade_close'
  | 'risk'
  | 'suspended'
  | 'system'
  | 'goal'
  | 'connection';

export interface ConsoleEntry {
  id: number;
  ts: string;
  kind: ConsoleKind;
  text: string;
  agentId?: string;
  metric?: Metric;
}

export interface ActivityEntry {
  ts: string;
  kind: ConsoleKind;
  text: string;
  metric?: Metric;
}

export interface AgentView extends AgentInfo {
  history: ActivityEntry[];
  celebrateNonce: number;
}

export interface FinanceView extends Omit<FinanceInfo, 'currency'> {
  currency: string | null;
}

export interface BiduSignal {
  kind: 'bark' | 'celebrate';
  agentId: string | null;
  nonce: number;
  at: number;
}

export interface OfficeData {
  connection: ConnectionStatus;
  hasData: boolean;
  /** Dados exibidos são do último contato; a conexão caiu depois. */
  stale: boolean;
  lastMessageAt: number | null;
  mode: TradingMode | null;
  systemStatus: SystemStatus | null;
  agents: Record<string, AgentView>;
  agentOrder: string[];
  finance: FinanceView | null;
  risk: RiskInfo | null;
  lab: LabInfo | null;
  services: ServiceInfo[];
  console: ConsoleEntry[];
  nextConsoleId: number;
  bidu: BiduSignal | null;
  lastBarkAt: number | null;
}

export const MAX_CONSOLE = 60;
export const MAX_HISTORY = 20;
export const BARK_COOLDOWN_MS = 4000;

const nowIso = (now: number) => new Date(now).toISOString();

export function createInitialData(connection: ConnectionStatus, now = Date.now()): OfficeData {
  const base: OfficeData = {
    connection,
    hasData: false,
    stale: false,
    lastMessageAt: null,
    mode: null,
    systemStatus: null,
    agents: {},
    agentOrder: [],
    finance: null,
    risk: null,
    lab: null,
    services: [],
    console: [],
    nextConsoleId: 1,
    bidu: null,
    lastBarkAt: null,
  };
  if (connection === 'unconfigured') {
    return log(base, {
      ts: nowIso(now),
      kind: 'connection',
      text: 'Backend não configurado (defina VITE_OFFICE_WS_URL). Nenhum dado exibido.',
    });
  }
  return base;
}

function log(s: OfficeData, entry: Omit<ConsoleEntry, 'id'>): OfficeData {
  const next = [...s.console, { ...entry, id: s.nextConsoleId }];
  return {
    ...s,
    console: next.length > MAX_CONSOLE ? next.slice(next.length - MAX_CONSOLE) : next,
    nextConsoleId: s.nextConsoleId + 1,
  };
}

/** Registra no console e, se houver agente conhecido, no histórico dele. */
function record(s: OfficeData, entry: Omit<ConsoleEntry, 'id'>): OfficeData {
  let out = log(s, entry);
  const id = entry.agentId;
  const agent = id ? out.agents[id] : undefined;
  if (id && agent) {
    const item: ActivityEntry = { ts: entry.ts, kind: entry.kind, text: entry.text };
    if (entry.metric) item.metric = entry.metric;
    out = {
      ...out,
      agents: {
        ...out.agents,
        [id]: { ...agent, lastEvent: entry.text, history: [item, ...agent.history].slice(0, MAX_HISTORY) },
      },
    };
  }
  return out;
}

function patchAgent(s: OfficeData, id: string | null | undefined, patch: Partial<AgentView>): OfficeData {
  const agent = id ? s.agents[id] : undefined;
  if (!id || !agent) return s;
  return { ...s, agents: { ...s.agents, [id]: { ...agent, ...patch } } };
}

function nameOf(s: OfficeData, id: string | null | undefined): string | null {
  if (!id) return null;
  return s.agents[id]?.name ?? id;
}

function bark(s: OfficeData, agentId: string | null | undefined, now: number): OfficeData {
  if (s.lastBarkAt !== null && now - s.lastBarkAt < BARK_COOLDOWN_MS) return s;
  return {
    ...s,
    lastBarkAt: now,
    bidu: { kind: 'bark', agentId: agentId ?? null, nonce: (s.bidu?.nonce ?? 0) + 1, at: now },
  };
}

function celebrate(s: OfficeData, agentId: string, now: number): OfficeData {
  return { ...s, bidu: { kind: 'celebrate', agentId, nonce: (s.bidu?.nonce ?? 0) + 1, at: now } };
}

export function mergeFinance(prev: FinanceView | null, partial: Partial<FinanceInfo> | undefined): FinanceView {
  const out = {} as FinanceView;
  out.currency = partial?.currency ?? prev?.currency ?? null;
  for (const key of FINANCE_KEYS) {
    out[key] = partial?.[key] ?? prev?.[key] ?? UNAVAILABLE;
  }
  return out;
}

function applyStats(s: OfficeData, id: string | null | undefined, stats: AgentStats | undefined): OfficeData {
  if (!stats) return s;
  const patch: Partial<AgentView> = {};
  if (stats.tradesAnalyzed !== undefined) patch.tradesAnalyzed = stats.tradesAnalyzed;
  if (stats.pnl !== undefined) patch.pnl = stats.pnl;
  return patchAgent(s, id, patch);
}

function withFinance(s: OfficeData, partial: Partial<FinanceInfo> | undefined): OfficeData {
  if (!partial) return s;
  return { ...s, finance: mergeFinance(s.finance, partial) };
}

const SYSTEM_TEXT: Record<SystemStatus, string> = {
  RUNNING: 'Sistema em execução',
  PAUSED: 'Sistema pausado',
  DEGRADED: 'Sistema degradado',
  STOPPED: 'Sistema parado',
};

function setState(s: OfficeData, id: string, state: AgentState): OfficeData {
  return patchAgent(s, id, { state });
}

export function applyMessage(prev: OfficeData, m: OfficeMessage, now: number): OfficeData {
  let s: OfficeData = { ...prev, lastMessageAt: now };
  const ts = m.ts;

  switch (m.type) {
    case 'snapshot': {
      const p = m.payload;
      const agents: Record<string, AgentView> = {};
      for (const a of p.agents) {
        const old = prev.agents[a.id];
        agents[a.id] = {
          ...a,
          history: old?.history ?? [],
          celebrateNonce: old?.celebrateNonce ?? 0,
        };
      }
      const announce = !prev.hasData || prev.stale;
      s = {
        ...s,
        hasData: true,
        stale: false,
        mode: p.mode,
        systemStatus: p.system.status,
        agents,
        agentOrder: p.agents.map((a) => a.id),
        finance: mergeFinance(null, p.finance),
        risk: p.risk ?? null,
        lab: p.lab ?? null,
        services: p.services ?? [],
      };
      return announce ? log(s, { ts, kind: 'connection', text: 'Dados sincronizados com o backend' }) : s;
    }

    case 'agent.status_changed': {
      const { agentId, state, reason } = m.payload;
      const agent = s.agents[agentId];
      const name = nameOf(s, agentId);
      if (reason === GOAL_REACHED) {
        if (agent) {
          s = patchAgent(s, agentId, { state, celebrateNonce: agent.celebrateNonce + 1 });
          s = celebrate(s, agentId, now);
        }
        return record(s, { ts, kind: 'goal', text: `${name} atingiu a meta`, agentId });
      }
      if (state === 'SUSPENDED') {
        s = patchAgent(s, agentId, { state, suspendedReason: reason ?? agent?.suspendedReason ?? null });
        if (agent) s = bark(s, agentId, now);
        return record(s, { ts, kind: 'suspended', text: `${name} suspenso${reason ? `: ${reason}` : ''}`, agentId });
      }
      s = setState(s, agentId, state);
      if (agent?.state === 'SUSPENDED') s = patchAgent(s, agentId, { suspendedReason: null });
      if (state === 'ANALYZING') return record(s, { ts, kind: 'analysis', text: `${name} iniciou análise`, agentId });
      return record(s, { ts, kind: 'info', text: `${name}: ${STATE_LABEL[state].toLowerCase()}`, agentId });
    }

    case 'agent.started_work': {
      const { agentId, task, strategy } = m.payload;
      if (strategy !== undefined) s = patchAgent(s, agentId, { strategy });
      const what = task ?? 'trabalho';
      const isAnalysis = /an[aá]lise/i.test(what);
      return record(s, {
        ts,
        kind: isAnalysis ? 'analysis' : 'info',
        text: `${nameOf(s, agentId)} iniciou ${what}`,
        agentId,
      });
    }

    case 'agent.suspended': {
      const { agentId, reason } = m.payload;
      const known = Boolean(s.agents[agentId]);
      s = patchAgent(s, agentId, { state: 'SUSPENDED', suspendedReason: reason });
      if (known) s = bark(s, agentId, now);
      return record(s, { ts, kind: 'suspended', text: `${nameOf(s, agentId)} suspenso: ${reason}`, agentId });
    }

    case 'agent.resumed': {
      const { agentId, state } = m.payload;
      s = patchAgent(s, agentId, { state: state ?? 'IDLE', suspendedReason: null });
      return record(s, { ts, kind: 'info', text: `${nameOf(s, agentId)} retomou o trabalho`, agentId });
    }

    case 'simulation.started': {
      const { agentId, strategy, running } = m.payload;
      const lab = s.lab ?? { running: 0, evaluatedTotal: null };
      s = { ...s, lab: { ...lab, running: running ?? lab.running + 1 } };
      const who = agentId ? ` por ${nameOf(s, agentId)}` : '';
      return record(s, {
        ts,
        kind: 'simulation',
        text: `Simulação iniciada${strategy ? ` — ${strategy}` : ''}${who}`,
        agentId: agentId ?? undefined,
      });
    }

    case 'simulation.completed': {
      const { agentId, strategy, approved, running, evaluatedTotal } = m.payload;
      const lab = s.lab ?? { running: 0, evaluatedTotal: null };
      s = {
        ...s,
        lab: {
          running: running ?? Math.max(0, lab.running - 1),
          evaluatedTotal: evaluatedTotal ?? lab.evaluatedTotal,
        },
      };
      const label = strategy ? `: ${strategy}` : '';
      const entry =
        approved === true
          ? { kind: 'approved' as const, text: `Estratégia aprovada${label}` }
          : approved === false
            ? { kind: 'info' as const, text: `Estratégia reprovada${label}` }
            : { kind: 'simulation' as const, text: `Simulação concluída${label}` };
      return record(s, { ts, ...entry, agentId: agentId ?? undefined });
    }

    case 'trade.opened': {
      const { agentId, symbol, side, finance, agentStats } = m.payload;
      s = withFinance(s, finance);
      s = applyStats(s, agentId, agentStats);
      const who = agentId ? ` — ${nameOf(s, agentId)}` : '';
      return record(s, {
        ts,
        kind: 'trade_open',
        text: `Operação aberta: ${symbol} ${side === 'BUY' ? 'compra' : 'venda'}${who}`,
        agentId: agentId ?? undefined,
      });
    }

    case 'trade.closed': {
      const { agentId, symbol, pnl, finance, agentStats } = m.payload;
      s = withFinance(s, finance);
      s = applyStats(s, agentId, agentStats);
      const who = agentId ? ` — ${nameOf(s, agentId)}` : '';
      return record(s, {
        ts,
        kind: 'trade_close',
        text: `Operação encerrada: ${symbol}${who}`,
        agentId: agentId ?? undefined,
        metric: pnl ?? UNAVAILABLE,
      });
    }

    case 'risk.limit_reached': {
      const { agentId, reason, risk } = m.payload;
      if (risk) s = { ...s, risk };
      s = bark(s, agentId, now);
      const who = agentId ? ` (${nameOf(s, agentId)})` : '';
      return record(s, { ts, kind: 'risk', text: `Limite de risco atingido${who}: ${reason}`, agentId: agentId ?? undefined });
    }

    case 'system.status_changed': {
      const { status, mode, risk, services } = m.payload;
      if (risk) s = { ...s, risk };
      if (services) s = { ...s, services };
      if (mode && mode !== s.mode) {
        s = { ...s, mode };
        s = log(s, { ts, kind: 'system', text: `Modo alterado para ${mode}` });
      }
      if (status && status !== prev.systemStatus) {
        s = { ...s, systemStatus: status };
        s = log(s, { ts, kind: status === 'RUNNING' ? 'system' : 'risk', text: SYSTEM_TEXT[status] });
      }
      return s;
    }
  }
}

export function setConnection(prev: OfficeData, connection: ConnectionStatus, now: number): OfficeData {
  if (prev.connection === connection) return prev;
  let s: OfficeData = { ...prev, connection };
  const ts = nowIso(now);
  if (connection === 'online') {
    s = log(s, { ts, kind: 'connection', text: 'Conectado ao backend' });
  } else if (connection === 'offline' && prev.connection === 'online') {
    s = { ...s, stale: s.hasData };
    s = log(s, {
      ts,
      kind: 'connection',
      text: s.hasData
        ? 'Conexão com o backend perdida. Exibindo os últimos dados recebidos, sem atualizações.'
        : 'Conexão com o backend perdida.',
    });
  } else if (connection === 'offline' && prev.connection === 'connecting' && !prev.console.some((c) => c.kind === 'connection')) {
    s = log(s, { ts, kind: 'connection', text: 'Backend indisponível. Tentando reconectar…' });
  }
  return s;
}
