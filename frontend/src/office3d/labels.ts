import type { AgentState, DataSource, Department, RiskLevel, SystemStatus, TradingMode } from './realtime/contract';

export const STATE_LABEL: Record<AgentState, string> = {
  IDLE: 'Ocioso',
  ANALYZING: 'Analisando',
  SIMULATING: 'Simulando',
  WORKING: 'Trabalhando',
  EXECUTING: 'Executando',
  WAITING: 'Aguardando',
  RESTING: 'Descansando',
  SUSPENDED: 'Suspenso',
};

/** Cores de estado: azul para trabalho, laranja para atenção, vermelho para alerta. */
export const STATE_COLOR: Record<AgentState, string> = {
  IDLE: '#94a3b8',
  ANALYZING: '#60a5fa',
  SIMULATING: '#818cf8',
  WORKING: '#38bdf8',
  EXECUTING: '#22d3ee',
  WAITING: '#f59e0b',
  RESTING: '#a5b4c8',
  SUSPENDED: '#ef4444',
};

export const DEPARTMENT_LABEL: Record<Department, string> = {
  TRADING: 'Trading Floor',
  STRATEGY: 'Strategy Lab',
  RISK: 'Risk Control',
};

export const SYSTEM_LABEL: Record<SystemStatus, string> = {
  RUNNING: 'Em execução',
  PAUSED: 'Pausado',
  DEGRADED: 'Degradado',
  STOPPED: 'Parado',
};

export const MODE_LABEL: Record<TradingMode, string> = {
  SIMULATION: 'SIMULATION',
  PAPER: 'PAPER',
  LIVE: 'LIVE',
};

export const RISK_COLOR: Record<RiskLevel, string> = {
  NORMAL: '#22c55e',
  CAUTELA: '#f59e0b',
  PAUSADO: '#ef4444',
};

export const SOURCE_STYLE: Record<DataSource, { label: string; color: string }> = {
  REAL: { label: 'REAL', color: '#22c55e' },
  SIMULATED: { label: 'SIMULATED', color: '#a78bfa' },
  PAPER: { label: 'PAPER', color: '#38bdf8' },
  ESTIMATED: { label: 'ESTIMATED', color: '#f59e0b' },
  UNAVAILABLE: { label: 'UNAVAILABLE', color: '#64748b' },
};

export const PROFIT = '#22c55e';
export const LOSS = '#ef4444';
export const ATTENTION = '#f59e0b';
