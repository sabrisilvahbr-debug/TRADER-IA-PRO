import { describe, expect, it } from 'vitest';
import { parseMessage } from '../realtime/guards';

const NOW = '2026-12-09T15:00:00.000Z';

describe('parseMessage', () => {
  it('accepts a valid JSON string', () => {
    const m = parseMessage(JSON.stringify({ type: 'agent.suspended', ts: NOW, payload: { agentId: 'a1', reason: 'limite' } }), NOW);
    expect(m).toEqual({ type: 'agent.suspended', ts: NOW, payload: { agentId: 'a1', reason: 'limite' } });
  });

  it.each([
    ['not json', '{oops'],
    ['null', 'null'],
    ['array', '[]'],
    ['unknown type', JSON.stringify({ type: 'trade.exploded', payload: {} })],
    ['missing payload', JSON.stringify({ type: 'agent.resumed' })],
    ['status without agentId', JSON.stringify({ type: 'agent.status_changed', payload: { state: 'IDLE' } })],
    ['invalid state', JSON.stringify({ type: 'agent.status_changed', payload: { agentId: 'a', state: 'DANCING' } })],
    ['snapshot without agents', JSON.stringify({ type: 'snapshot', payload: { mode: 'PAPER', system: { status: 'RUNNING' } } })],
    ['trade without symbol', JSON.stringify({ type: 'trade.opened', payload: { tradeId: 't', side: 'BUY' } })],
  ])('rejects %s', (_label, raw) => {
    expect(parseMessage(raw, NOW)).toBeNull();
  });

  it('uses the receive time when ts is missing', () => {
    const m = parseMessage({ type: 'agent.resumed', payload: { agentId: 'a1' } }, NOW);
    expect(m?.ts).toBe(NOW);
  });

  it('drops invalid agents from a snapshot but keeps the valid ones', () => {
    const m = parseMessage(
      {
        type: 'snapshot',
        ts: NOW,
        payload: {
          mode: 'SIMULATION',
          system: { status: 'RUNNING' },
          agents: [
            { id: 'a1', name: 'Ana', role: 'Trader', department: 'TRADING', state: 'IDLE' },
            { id: 'a2', name: 'Bob', role: 'Trader', department: 'MARKETING', state: 'IDLE' },
            { name: 'sem id', department: 'TRADING', state: 'IDLE' },
          ],
        },
      },
      NOW,
    );
    expect(m?.type).toBe('snapshot');
    if (m?.type !== 'snapshot') return;
    expect(m.payload.agents.map((a) => a.id)).toEqual(['a1']);
  });

  it('turns a malformed metric into UNAVAILABLE instead of trusting it', () => {
    const m = parseMessage(
      {
        type: 'trade.closed',
        ts: NOW,
        payload: { tradeId: 't', symbol: 'BTC', pnl: { value: 'muito', source: 'REAL' } },
      },
      NOW,
    );
    if (m?.type !== 'trade.closed') throw new Error('expected trade.closed');
    expect(m.payload.pnl).toEqual({ value: null, source: 'UNAVAILABLE' });
  });

  it('rejects a metric with an unknown source', () => {
    const m = parseMessage(
      { type: 'trade.closed', ts: NOW, payload: { tradeId: 't', symbol: 'BTC', pnl: { value: 10, source: 'TRUST_ME' } } },
      NOW,
    );
    if (m?.type !== 'trade.closed') throw new Error('expected trade.closed');
    expect(m.payload.pnl).toEqual({ value: null, source: 'UNAVAILABLE' });
  });

  it('truncates very long strings', () => {
    const m = parseMessage({ type: 'agent.suspended', ts: NOW, payload: { agentId: 'a1', reason: 'x'.repeat(5000) } }, NOW);
    if (m?.type !== 'agent.suspended') throw new Error('expected agent.suspended');
    expect(m.payload.reason.length).toBeLessThanOrEqual(240);
  });
});
