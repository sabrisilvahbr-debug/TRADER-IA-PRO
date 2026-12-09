import { describe, expect, it } from 'vitest';
import type { AgentInfo, OfficeMessage, SnapshotPayload } from '../realtime/contract';
import { applyMessage, BARK_COOLDOWN_MS, createInitialData, setConnection } from '../stores/reducer';

const T0 = 1_000_000;

function agent(id: string, over: Partial<AgentInfo> = {}): AgentInfo {
  return { id, name: `Agente ${id}`, role: 'Trader', department: 'TRADING', state: 'WORKING', ...over };
}

function snapshot(over: Partial<SnapshotPayload> = {}): OfficeMessage {
  return {
    type: 'snapshot',
    ts: '2026-12-09T12:00:00.000Z',
    payload: {
      mode: 'PAPER',
      system: { status: 'RUNNING' },
      agents: [agent('a1'), agent('a2', { department: 'RISK', role: 'Risco' })],
      finance: {
        currency: 'BRL',
        currentBalance: { value: 10_000, source: 'PAPER' },
        netPnl: { value: -50, source: 'PAPER' },
      },
      risk: { level: 'NORMAL' },
      lab: { running: 0, evaluatedTotal: 12 },
      services: [{ id: 'db', name: 'Banco', status: 'UP' }],
      ...over,
    },
  };
}

function online() {
  return applyMessage(setConnection(createInitialData('connecting'), 'online', T0), snapshot(), T0);
}

function msg<M extends OfficeMessage>(m: M): M {
  return m;
}

describe('snapshot', () => {
  it('populates agents, finance and system', () => {
    const s = online();
    expect(s.hasData).toBe(true);
    expect(s.agentOrder).toEqual(['a1', 'a2']);
    expect(s.agents.a2?.department).toBe('RISK');
    expect(s.mode).toBe('PAPER');
    expect(s.systemStatus).toBe('RUNNING');
    expect(s.finance?.currency).toBe('BRL');
    expect(s.finance?.currentBalance).toEqual({ value: 10_000, source: 'PAPER' });
    expect(s.lab).toEqual({ running: 0, evaluatedTotal: 12 });
  });

  it('marks every finance value the backend did not send as UNAVAILABLE', () => {
    const s = online();
    expect(s.finance?.equity).toEqual({ value: null, source: 'UNAVAILABLE' });
    expect(s.finance?.winRate).toEqual({ value: null, source: 'UNAVAILABLE' });
  });

  it('keeps agent history across a re-sent snapshot', () => {
    let s = online();
    s = applyMessage(s, msg({ type: 'agent.started_work', ts: 't', payload: { agentId: 'a1', task: 'análise BTC' } }), T0 + 1);
    s = applyMessage(s, snapshot(), T0 + 2);
    expect(s.agents.a1?.history.length).toBe(1);
  });

  it('drops agents that are missing from a new snapshot', () => {
    let s = online();
    s = applyMessage(s, snapshot({ agents: [agent('a1')] }), T0 + 1);
    expect(s.agentOrder).toEqual(['a1']);
    expect(s.agents.a2).toBeUndefined();
  });
});

describe('agent events', () => {
  it('agent.status_changed updates state and logs analysis start', () => {
    const s = applyMessage(online(), msg({ type: 'agent.status_changed', ts: 't', payload: { agentId: 'a1', state: 'ANALYZING' } }), T0 + 1);
    expect(s.agents.a1?.state).toBe('ANALYZING');
    expect(s.console.at(-1)?.kind).toBe('analysis');
    expect(s.console.at(-1)?.text).toContain('iniciou análise');
  });

  it('GOAL_REACHED bumps the celebration counter and signals BIDU to celebrate', () => {
    const s = applyMessage(
      online(),
      msg({ type: 'agent.status_changed', ts: 't', payload: { agentId: 'a1', state: 'WORKING', reason: 'GOAL_REACHED' } }),
      T0 + 1,
    );
    expect(s.agents.a1?.celebrateNonce).toBe(1);
    expect(s.bidu?.kind).toBe('celebrate');
    expect(s.console.at(-1)?.kind).toBe('goal');
  });

  it('agent.started_work records the task in history and last event', () => {
    const s = applyMessage(online(), msg({ type: 'agent.started_work', ts: 't', payload: { agentId: 'a1', task: 'análise BTC', strategy: 'Breakout' } }), T0 + 1);
    expect(s.agents.a1?.strategy).toBe('Breakout');
    expect(s.agents.a1?.lastEvent).toContain('análise BTC');
    expect(s.agents.a1?.history[0]?.text).toContain('análise BTC');
  });

  it('agent.suspended sets SUSPENDED, stores the reason and makes BIDU bark', () => {
    const s = applyMessage(online(), msg({ type: 'agent.suspended', ts: 't', payload: { agentId: 'a1', reason: 'Perda diária acima do limite' } }), T0 + 1);
    expect(s.agents.a1?.state).toBe('SUSPENDED');
    expect(s.agents.a1?.suspendedReason).toBe('Perda diária acima do limite');
    expect(s.bidu).toMatchObject({ kind: 'bark', agentId: 'a1' });
    expect(s.console.at(-1)?.kind).toBe('suspended');
  });

  it('agent.resumed clears the reason and restores the state', () => {
    let s = applyMessage(online(), msg({ type: 'agent.suspended', ts: 't', payload: { agentId: 'a1', reason: 'x' } }), T0 + 1);
    s = applyMessage(s, msg({ type: 'agent.resumed', ts: 't', payload: { agentId: 'a1', state: 'ANALYZING' } }), T0 + 2);
    expect(s.agents.a1?.state).toBe('ANALYZING');
    expect(s.agents.a1?.suspendedReason).toBeNull();
  });

  it('agent.resumed without a state goes back to IDLE', () => {
    let s = applyMessage(online(), msg({ type: 'agent.suspended', ts: 't', payload: { agentId: 'a1', reason: 'x' } }), T0 + 1);
    s = applyMessage(s, msg({ type: 'agent.resumed', ts: 't', payload: { agentId: 'a1' } }), T0 + 2);
    expect(s.agents.a1?.state).toBe('IDLE');
  });

  it('events for an unknown agent never create a ghost agent', () => {
    const before = online();
    const s = applyMessage(before, msg({ type: 'agent.status_changed', ts: 't', payload: { agentId: 'ghost', state: 'EXECUTING' } }), T0 + 1);
    expect(s.agents.ghost).toBeUndefined();
    expect(s.agentOrder).toEqual(before.agentOrder);
  });
});

describe('simulation events', () => {
  it('simulation.started increments running tests', () => {
    const s = applyMessage(online(), msg({ type: 'simulation.started', ts: 't', payload: { simulationId: 's1', strategy: 'Mean Reversion' } }), T0 + 1);
    expect(s.lab?.running).toBe(1);
    expect(s.console.at(-1)?.text).toContain('Simulação iniciada');
  });

  it('simulation.completed approved logs approval and uses the backend total', () => {
    let s = applyMessage(online(), msg({ type: 'simulation.started', ts: 't', payload: { simulationId: 's1' } }), T0 + 1);
    s = applyMessage(s, msg({ type: 'simulation.completed', ts: 't', payload: { simulationId: 's1', strategy: 'MR', approved: true, evaluatedTotal: 40 } }), T0 + 2);
    expect(s.lab).toEqual({ running: 0, evaluatedTotal: 40 });
    expect(s.console.at(-1)?.kind).toBe('approved');
  });

  it('never invents an evaluated total the backend did not send', () => {
    let s = applyMessage(online(), snapshot({ lab: { running: 1, evaluatedTotal: null } }), T0 + 1);
    s = applyMessage(s, msg({ type: 'simulation.completed', ts: 't', payload: { simulationId: 's1' } }), T0 + 2);
    expect(s.lab).toEqual({ running: 0, evaluatedTotal: null });
  });
});

describe('trade events', () => {
  it('trade.opened merges finance and agent stats', () => {
    const s = applyMessage(
      online(),
      msg({
        type: 'trade.opened',
        ts: 't',
        payload: {
          tradeId: 't1',
          agentId: 'a1',
          symbol: 'BTCUSDT',
          side: 'BUY',
          finance: { openTrades: { value: 1, source: 'PAPER' } },
          agentStats: { tradesAnalyzed: 7 },
        },
      }),
      T0 + 1,
    );
    expect(s.finance?.openTrades).toEqual({ value: 1, source: 'PAPER' });
    expect(s.finance?.currentBalance).toEqual({ value: 10_000, source: 'PAPER' });
    expect(s.agents.a1?.tradesAnalyzed).toBe(7);
    expect(s.console.at(-1)?.kind).toBe('trade_open');
  });

  it('trade.closed carries the result metric to the console and agent', () => {
    const pnl = { value: 120, source: 'PAPER' as const };
    const s = applyMessage(
      online(),
      msg({ type: 'trade.closed', ts: 't', payload: { tradeId: 't1', agentId: 'a1', symbol: 'BTCUSDT', pnl, agentStats: { pnl: { value: 300, source: 'PAPER' } } } }),
      T0 + 1,
    );
    expect(s.console.at(-1)?.metric).toEqual(pnl);
    expect(s.agents.a1?.pnl).toEqual({ value: 300, source: 'PAPER' });
  });
});

describe('risk and system', () => {
  it('risk.limit_reached updates the risk level and barks', () => {
    const s = applyMessage(
      online(),
      msg({ type: 'risk.limit_reached', ts: 't', payload: { agentId: 'a1', limit: 'daily_loss', reason: 'Perda diária', risk: { level: 'CAUTELA' } } }),
      T0 + 1,
    );
    expect(s.risk?.level).toBe('CAUTELA');
    expect(s.bidu?.kind).toBe('bark');
    expect(s.console.at(-1)?.kind).toBe('risk');
  });

  it('BIDU barks at most once per cooldown window', () => {
    let s = applyMessage(online(), msg({ type: 'risk.limit_reached', ts: 't', payload: { agentId: 'a1', limit: 'l', reason: 'r' } }), T0 + 1);
    const first = s.bidu?.nonce;
    s = applyMessage(s, msg({ type: 'agent.suspended', ts: 't', payload: { agentId: 'a1', reason: 'r' } }), T0 + 500);
    expect(s.bidu?.nonce).toBe(first);
    s = applyMessage(s, msg({ type: 'agent.suspended', ts: 't', payload: { agentId: 'a2', reason: 'r' } }), T0 + 1 + BARK_COOLDOWN_MS);
    expect(s.bidu?.nonce).not.toBe(first);
  });

  it('system.status_changed PAUSED logs "Sistema pausado"', () => {
    const s = applyMessage(online(), msg({ type: 'system.status_changed', ts: 't', payload: { status: 'PAUSED' } }), T0 + 1);
    expect(s.systemStatus).toBe('PAUSED');
    expect(s.console.at(-1)?.text).toBe('Sistema pausado');
  });

  it('system.status_changed can switch the mode and services', () => {
    const s = applyMessage(
      online(),
      msg({ type: 'system.status_changed', ts: 't', payload: { mode: 'SIMULATION', services: [{ id: 'db', name: 'Banco', status: 'DOWN' }] } }),
      T0 + 1,
    );
    expect(s.mode).toBe('SIMULATION');
    expect(s.services[0]?.status).toBe('DOWN');
  });
});

describe('connection', () => {
  it('starts unconfigured without data and says so in the console', () => {
    const s = createInitialData('unconfigured');
    expect(s.hasData).toBe(false);
    expect(s.finance).toBeNull();
    expect(s.console.at(-1)?.text).toContain('VITE_OFFICE_WS_URL');
  });

  it('going offline keeps the last values but marks them stale, without changing them', () => {
    const before = online();
    const s = setConnection(before, 'offline', T0 + 5);
    expect(s.connection).toBe('offline');
    expect(s.stale).toBe(true);
    expect(s.finance).toEqual(before.finance);
    expect(s.agents).toEqual(before.agents);
    expect(s.console.at(-1)?.kind).toBe('connection');
  });

  it('a snapshot after reconnecting clears the stale flag', () => {
    let s = setConnection(online(), 'offline', T0 + 5);
    s = setConnection(s, 'online', T0 + 6);
    s = applyMessage(s, snapshot(), T0 + 7);
    expect(s.stale).toBe(false);
  });

  it('keeps at most 60 console entries', () => {
    let s = online();
    for (let i = 0; i < 80; i++) {
      s = applyMessage(s, msg({ type: 'agent.status_changed', ts: 't', payload: { agentId: 'a1', state: i % 2 ? 'WORKING' : 'WAITING' } }), T0 + i);
    }
    expect(s.console.length).toBe(60);
  });
});
