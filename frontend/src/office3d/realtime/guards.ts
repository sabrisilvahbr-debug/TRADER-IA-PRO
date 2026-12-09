import {
  AGENT_STATES,
  DATA_SOURCES,
  DEPARTMENTS,
  FINANCE_KEYS,
  MESSAGE_TYPES,
  RISK_LEVELS,
  SERVICE_STATUSES,
  SYSTEM_STATUSES,
  TRADING_MODES,
  UNAVAILABLE,
  type AgentInfo,
  type AgentStats,
  type FinanceInfo,
  type LabInfo,
  type Metric,
  type MessageType,
  type OfficeMessage,
  type RiskInfo,
  type ServiceInfo,
} from './contract';

/**
 * Valida mensagens vindas do backend. Tudo que não segue o contrato é descartado
 * (retorna null) ou, no caso de métricas, rebaixado para UNAVAILABLE.
 */

const MAX_TEXT = 240;
const MAX_AGENTS = 64;
const MAX_SERVICES = 24;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function oneOf<T extends string>(list: readonly T[], v: unknown): T | undefined {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined;
}

function text(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t.slice(0, MAX_TEXT) : undefined;
}

function optText(v: unknown): string | null | undefined {
  if (v === null) return null;
  return text(v);
}

function finite(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function count(v: unknown): number | undefined {
  const n = finite(v);
  return n !== undefined && n >= 0 ? Math.floor(n) : undefined;
}

/** Métrica válida, ou UNAVAILABLE se veio algo mas fora do contrato, ou undefined se não veio. */
export function toMetric(v: unknown): Metric | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) return UNAVAILABLE;
  const source = oneOf(DATA_SOURCES, v.source);
  const value = v.value === null ? null : finite(v.value);
  if (!source || value === undefined) return UNAVAILABLE;
  if (source === 'UNAVAILABLE' || value === null) return UNAVAILABLE;
  return { value, source };
}

function toFinance(v: unknown): Partial<FinanceInfo> | undefined {
  if (!isObj(v)) return undefined;
  const out: Partial<FinanceInfo> = {};
  const currency = text(v.currency);
  if (currency && /^[A-Z]{3,5}$/.test(currency)) out.currency = currency;
  for (const key of FINANCE_KEYS) {
    const m = toMetric(v[key]);
    if (m) out[key] = m;
  }
  return out;
}

function toAgentStats(v: unknown): AgentStats | undefined {
  if (!isObj(v)) return undefined;
  const out: AgentStats = {};
  const n = count(v.tradesAnalyzed);
  if (n !== undefined) out.tradesAnalyzed = n;
  const pnl = toMetric(v.pnl);
  if (pnl) out.pnl = pnl;
  return out;
}

function toAgent(v: unknown): AgentInfo | undefined {
  if (!isObj(v)) return undefined;
  const id = text(v.id);
  const department = oneOf(DEPARTMENTS, v.department);
  const state = oneOf(AGENT_STATES, v.state);
  if (!id || !department || !state) return undefined;
  const agent: AgentInfo = {
    id,
    name: text(v.name) ?? id,
    role: text(v.role) ?? '',
    department,
    state,
  };
  const strategy = optText(v.strategy);
  if (strategy !== undefined) agent.strategy = strategy;
  const trades = count(v.tradesAnalyzed);
  if (trades !== undefined) agent.tradesAnalyzed = trades;
  const pnl = toMetric(v.pnl);
  if (pnl) agent.pnl = pnl;
  const lastEvent = optText(v.lastEvent);
  if (lastEvent !== undefined) agent.lastEvent = lastEvent;
  const reason = optText(v.suspendedReason);
  if (reason !== undefined) agent.suspendedReason = reason;
  return agent;
}

function toRisk(v: unknown): RiskInfo | undefined {
  if (!isObj(v)) return undefined;
  const level = oneOf(RISK_LEVELS, v.level);
  if (!level) return undefined;
  const risk: RiskInfo = { level };
  for (const key of ['dailyLoss', 'dailyLossLimit', 'drawdown', 'drawdownLimit'] as const) {
    const m = toMetric(v[key]);
    if (m) risk[key] = m;
  }
  const message = optText(v.message);
  if (message !== undefined) risk.message = message;
  return risk;
}

function toLab(v: unknown): LabInfo | undefined {
  if (!isObj(v)) return undefined;
  const running = count(v.running);
  if (running === undefined) return undefined;
  return { running, evaluatedTotal: count(v.evaluatedTotal) ?? null };
}

function toServices(v: unknown): ServiceInfo[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: ServiceInfo[] = [];
  for (const item of v.slice(0, MAX_SERVICES)) {
    if (!isObj(item)) continue;
    const id = text(item.id);
    const status = oneOf(SERVICE_STATUSES, item.status);
    if (!id || !status) continue;
    out.push({ id, name: text(item.name) ?? id, status });
  }
  return out;
}

/** Remove chaves com valor undefined, para o objeto refletir só o que veio. */
function clean<T extends Obj>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

type Parsed = { [K in MessageType]: Extract<OfficeMessage, { type: K }>['payload'] };
type Parser<K extends MessageType> = (p: Obj) => Parsed[K] | undefined;

const parsers: { [K in MessageType]: Parser<K> } = {
  snapshot: (p) => {
    const mode = oneOf(TRADING_MODES, p.mode);
    const status = isObj(p.system) ? oneOf(SYSTEM_STATUSES, p.system.status) : undefined;
    if (!mode || !status || !Array.isArray(p.agents)) return undefined;
    const seen = new Set<string>();
    const agents: AgentInfo[] = [];
    for (const raw of p.agents.slice(0, MAX_AGENTS)) {
      const a = toAgent(raw);
      if (a && !seen.has(a.id)) {
        seen.add(a.id);
        agents.push(a);
      }
    }
    return clean({
      mode,
      system: { status },
      agents,
      finance: toFinance(p.finance),
      risk: toRisk(p.risk),
      lab: toLab(p.lab),
      services: toServices(p.services),
    });
  },
  'agent.status_changed': (p) => {
    const agentId = text(p.agentId);
    const state = oneOf(AGENT_STATES, p.state);
    if (!agentId || !state) return undefined;
    return clean({ agentId, state, reason: optText(p.reason), activity: optText(p.activity) });
  },
  'agent.started_work': (p) => {
    const agentId = text(p.agentId);
    if (!agentId) return undefined;
    return clean({ agentId, task: optText(p.task), strategy: optText(p.strategy) });
  },
  'agent.suspended': (p) => {
    const agentId = text(p.agentId);
    if (!agentId) return undefined;
    return { agentId, reason: text(p.reason) ?? 'Motivo não informado pelo backend' };
  },
  'agent.resumed': (p) => {
    const agentId = text(p.agentId);
    if (!agentId) return undefined;
    return clean({ agentId, state: oneOf(AGENT_STATES, p.state) });
  },
  'simulation.started': (p) => {
    const simulationId = text(p.simulationId);
    if (!simulationId) return undefined;
    return clean({ simulationId, agentId: optText(p.agentId), strategy: optText(p.strategy), running: count(p.running) });
  },
  'simulation.completed': (p) => {
    const simulationId = text(p.simulationId);
    if (!simulationId) return undefined;
    return clean({
      simulationId,
      agentId: optText(p.agentId),
      strategy: optText(p.strategy),
      approved: typeof p.approved === 'boolean' ? p.approved : undefined,
      running: count(p.running),
      evaluatedTotal: count(p.evaluatedTotal),
    });
  },
  'trade.opened': (p) => {
    const tradeId = text(p.tradeId);
    const symbol = text(p.symbol);
    const side = oneOf(['BUY', 'SELL'] as const, p.side);
    if (!tradeId || !symbol || !side) return undefined;
    return clean({
      tradeId,
      symbol,
      side,
      agentId: optText(p.agentId),
      finance: toFinance(p.finance),
      agentStats: toAgentStats(p.agentStats),
    });
  },
  'trade.closed': (p) => {
    const tradeId = text(p.tradeId);
    const symbol = text(p.symbol);
    if (!tradeId || !symbol) return undefined;
    return clean({
      tradeId,
      symbol,
      agentId: optText(p.agentId),
      pnl: toMetric(p.pnl),
      finance: toFinance(p.finance),
      agentStats: toAgentStats(p.agentStats),
    });
  },
  'risk.limit_reached': (p) => {
    const limit = text(p.limit);
    if (!limit) return undefined;
    return clean({ limit, reason: text(p.reason) ?? limit, agentId: optText(p.agentId), risk: toRisk(p.risk) });
  },
  'system.status_changed': (p) =>
    clean({
      status: oneOf(SYSTEM_STATUSES, p.status),
      mode: oneOf(TRADING_MODES, p.mode),
      risk: toRisk(p.risk),
      services: toServices(p.services),
    }),
};

/**
 * Converte uma mensagem crua (string JSON ou objeto) numa mensagem do contrato.
 * `receivedAt` (ISO) é usado quando o backend não manda `ts`.
 */
export function parseMessage(raw: unknown, receivedAt: string): OfficeMessage | null {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isObj(data) || !isObj(data.payload)) return null;
  const type = oneOf(MESSAGE_TYPES, data.type);
  if (!type) return null;
  const payload = (parsers[type] as Parser<typeof type>)(data.payload);
  if (!payload) return null;
  const ts = text(data.ts) ?? receivedAt;
  return { type, ts, payload } as OfficeMessage;
}
