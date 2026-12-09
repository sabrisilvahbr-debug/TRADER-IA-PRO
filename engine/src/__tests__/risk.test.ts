import { describe, expect, it } from 'vitest';
import { DEFAULT_RISK } from '../config';
import { RiskEngine } from '../risk/riskEngine';

const DAY1 = Date.UTC(2026, 11, 9, 12);
const MIN = 60_000;

function engine(equity = 100) {
  return new RiskEngine(DEFAULT_RISK, 100, 0.36, RiskEngine.fresh(equity, DAY1));
}

describe('position sizing', () => {
  it('uses 12% of equity, capped by available cash', () => {
    expect(engine().sizeEntry({ equity: 100, cash: 100, openCount: 0, minNotional: 5 })).toEqual({ ok: true, notional: 12 });
    const r = engine().sizeEntry({ equity: 100, cash: 8, openCount: 0, minNotional: 5 });
    expect(r.ok && r.notional).toBeLessThanOrEqual(8);
  });

  it('refuses when the position limit is reached, when paused, or below the minimum', () => {
    expect(engine().sizeEntry({ equity: 100, cash: 100, openCount: 5, minNotional: 5 }).ok).toBe(false);
    expect(engine().sizeEntry({ equity: 30, cash: 30, openCount: 0, minNotional: 5 }).ok).toBe(false);
    const e = engine();
    e.evaluate(93, DAY1 + MIN);
    expect(e.sizeEntry({ equity: 93, cash: 93, openCount: 0, minNotional: 5 }).ok).toBe(false);
  });
});

describe('agent limits', () => {
  it('suspends an agent whose daily loss reaches 2.5% of capital, then resumes after the cooldown', () => {
    const e = engine();
    expect(e.onTradeClosed('a1', -1.5, DAY1)).toEqual([]);
    const ev = e.onTradeClosed('a1', -1.0, DAY1 + MIN);
    expect(ev).toEqual([{ kind: 'agent_suspended', agentId: 'a1', reason: expect.stringContaining('Perda do dia') }]);
    expect(e.isSuspended('a1', DAY1 + 2 * MIN)).toBe(true);
    expect(e.checkResumes(DAY1 + 30 * MIN)).toEqual([]);
    expect(e.checkResumes(DAY1 + MIN + DEFAULT_RISK.agentSuspendMinutes * MIN)).toEqual([{ kind: 'agent_resumed', agentId: 'a1' }]);
    expect(e.isSuspended('a1', DAY1 + 200 * MIN)).toBe(false);
  });

  it('signals the daily goal once', () => {
    const e = engine();
    expect(e.onTradeClosed('a1', 0.2, DAY1)).toEqual([]);
    expect(e.onTradeClosed('a1', 0.2, DAY1 + MIN)).toEqual([{ kind: 'goal', agentId: 'a1' }]);
    expect(e.onTradeClosed('a1', 0.5, DAY1 + 2 * MIN)).toEqual([]);
  });
});

describe('global limits', () => {
  it('goes to CAUTELA at 70% of the daily loss limit and pauses at 100%', () => {
    const e = engine();
    expect(e.evaluate(98, DAY1 + MIN)).toEqual([]);
    expect(e.evaluate(95.5, DAY1 + 2 * MIN)).toEqual([{ kind: 'level', level: 'CAUTELA' }]);
    const ev = e.evaluate(93.9, DAY1 + 3 * MIN);
    expect(ev).toContainEqual({ kind: 'paused', reason: expect.stringContaining('Perda diária') });
    expect(e.state.level).toBe('PAUSADO');
  });

  it('pauses when equity falls 15% from its peak', () => {
    const e = engine();
    e.evaluate(120, DAY1 + MIN);
    e.rollDay(DAY1 + 24 * 60 * MIN, 120);
    e.evaluate(119, DAY1 + 24 * 60 * MIN + MIN);
    // dia 2 começa em 120, mas o pico antigo continua valendo para o drawdown
    const ev = e.evaluate(101, DAY1 + 24 * 60 * MIN + 2 * MIN);
    expect(ev.some((x) => x.kind === 'paused')).toBe(true);
  });

  it('a new UTC day resets the daily loss and lifts the pause', () => {
    const e = engine();
    e.onTradeClosed('a1', -3, DAY1);
    e.evaluate(93, DAY1 + MIN);
    const ev = e.rollDay(DAY1 + 24 * 60 * MIN, 93);
    expect(ev).toContainEqual({ kind: 'unpaused' });
    expect(e.state.level).toBe('NORMAL');
    expect(e.state.agents.a1?.realized ?? 0).toBe(0);
  });
});
