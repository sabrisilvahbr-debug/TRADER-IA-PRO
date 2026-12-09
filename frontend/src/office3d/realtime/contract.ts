/**
 * Contrato de dados entre o motor de trading e o escritório 3D.
 *
 * O escritório é somente leitura: ele recebe mensagens e nunca envia comandos.
 * Todo valor financeiro vem acompanhado da origem. Valor ausente é UNAVAILABLE.
 */

export const DATA_SOURCES = ['REAL', 'SIMULATED', 'PAPER', 'ESTIMATED', 'UNAVAILABLE'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/** Um número que veio do backend, com a origem declarada. */
export interface Metric {
  value: number | null;
  source: DataSource;
}

export const AGENT_STATES = [
  'IDLE',
  'ANALYZING',
  'SIMULATING',
  'WORKING',
  'EXECUTING',
  'WAITING',
  'RESTING',
  'SUSPENDED',
] as const;
export type AgentState = (typeof AGENT_STATES)[number];

export const DEPARTMENTS = ['TRADING', 'STRATEGY', 'RISK'] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const TRADING_MODES = ['SIMULATION', 'PAPER', 'LIVE'] as const;
export type TradingMode = (typeof TRADING_MODES)[number];

export const SYSTEM_STATUSES = ['RUNNING', 'PAUSED', 'DEGRADED', 'STOPPED'] as const;
export type SystemStatus = (typeof SYSTEM_STATUSES)[number];

export const RISK_LEVELS = ['NORMAL', 'CAUTELA', 'PAUSADO'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const SERVICE_STATUSES = ['UP', 'DEGRADED', 'DOWN'] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export interface AgentInfo {
  id: string;
  name: string;
  role: string;
  department: Department;
  state: AgentState;
  strategy?: string | null;
  tradesAnalyzed?: number | null;
  /** Resultado acumulado do agente. */
  pnl?: Metric;
  lastEvent?: string | null;
  suspendedReason?: string | null;
}

export interface FinanceInfo {
  currency: string;
  initialBalance: Metric;
  currentBalance: Metric;
  equity: Metric;
  realizedPnl: Metric;
  unrealizedPnl: Metric;
  netPnl: Metric;
  openTrades: Metric;
  closedTrades: Metric;
  /** Percentual de 0 a 100. */
  winRate: Metric;
}

export type FinanceKey = Exclude<keyof FinanceInfo, 'currency'>;

export interface RiskInfo {
  level: RiskLevel;
  dailyLoss?: Metric;
  dailyLossLimit?: Metric;
  drawdown?: Metric;
  drawdownLimit?: Metric;
  message?: string | null;
}

export interface LabInfo {
  running: number;
  evaluatedTotal: number | null;
}

export interface ServiceInfo {
  id: string;
  name: string;
  status: ServiceStatus;
}

export interface SnapshotPayload {
  mode: TradingMode;
  system: { status: SystemStatus };
  agents: AgentInfo[];
  finance?: Partial<FinanceInfo>;
  risk?: RiskInfo;
  lab?: LabInfo;
  services?: ServiceInfo[];
}

export interface AgentStatusChangedPayload {
  agentId: string;
  state: AgentState;
  /** "GOAL_REACHED" dispara a comemoração. */
  reason?: string | null;
  activity?: string | null;
}

export interface AgentStartedWorkPayload {
  agentId: string;
  task?: string | null;
  strategy?: string | null;
}

export interface AgentSuspendedPayload {
  agentId: string;
  reason: string;
}

export interface AgentResumedPayload {
  agentId: string;
  state?: AgentState;
}

export interface SimulationStartedPayload {
  simulationId: string;
  agentId?: string | null;
  strategy?: string | null;
  running?: number;
}

export interface SimulationCompletedPayload {
  simulationId: string;
  agentId?: string | null;
  strategy?: string | null;
  approved?: boolean | null;
  running?: number;
  evaluatedTotal?: number;
}

export interface AgentStats {
  tradesAnalyzed?: number | null;
  pnl?: Metric;
}

export interface TradeOpenedPayload {
  tradeId: string;
  agentId?: string | null;
  symbol: string;
  side: 'BUY' | 'SELL';
  finance?: Partial<FinanceInfo>;
  agentStats?: AgentStats;
}

export interface TradeClosedPayload {
  tradeId: string;
  agentId?: string | null;
  symbol: string;
  pnl?: Metric;
  finance?: Partial<FinanceInfo>;
  agentStats?: AgentStats;
}

export interface RiskLimitReachedPayload {
  agentId?: string | null;
  limit: string;
  reason: string;
  risk?: RiskInfo;
}

export interface SystemStatusChangedPayload {
  status?: SystemStatus;
  mode?: TradingMode;
  risk?: RiskInfo;
  services?: ServiceInfo[];
}

export interface PayloadByType {
  snapshot: SnapshotPayload;
  'agent.status_changed': AgentStatusChangedPayload;
  'agent.started_work': AgentStartedWorkPayload;
  'agent.suspended': AgentSuspendedPayload;
  'agent.resumed': AgentResumedPayload;
  'simulation.started': SimulationStartedPayload;
  'simulation.completed': SimulationCompletedPayload;
  'trade.opened': TradeOpenedPayload;
  'trade.closed': TradeClosedPayload;
  'risk.limit_reached': RiskLimitReachedPayload;
  'system.status_changed': SystemStatusChangedPayload;
}

export type MessageType = keyof PayloadByType;

export type OfficeMessage = {
  [K in MessageType]: { type: K; ts: string; payload: PayloadByType[K] };
}[MessageType];

export const MESSAGE_TYPES = [
  'snapshot',
  'agent.status_changed',
  'agent.started_work',
  'agent.suspended',
  'agent.resumed',
  'simulation.started',
  'simulation.completed',
  'trade.opened',
  'trade.closed',
  'risk.limit_reached',
  'system.status_changed',
] as const satisfies readonly MessageType[];

export const GOAL_REACHED = 'GOAL_REACHED';

export const FINANCE_KEYS: readonly FinanceKey[] = [
  'initialBalance',
  'currentBalance',
  'equity',
  'realizedPnl',
  'unrealizedPnl',
  'netPnl',
  'openTrades',
  'closedTrades',
  'winRate',
];

export const UNAVAILABLE: Metric = Object.freeze({ value: null, source: 'UNAVAILABLE' });
