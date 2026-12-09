import { describe, expect, it } from 'vitest';
import type { Department } from '../realtime/contract';
import { anchorById, SEATS } from '../layout';
import { assignRest, assignSeats } from '../stores/seatAssignment';

const a = (id: string, department: Department = 'TRADING') => ({ id, department });
const tradingSeats = SEATS.filter((s) => s.department === 'TRADING').length;

describe('assignSeats', () => {
  it('gives each agent a seat of its own department', () => {
    const map = assignSeats({}, [a('t1'), a('r1', 'RISK'), a('s1', 'STRATEGY')]);
    expect(SEATS.find((s) => s.id === map.t1)?.department).toBe('TRADING');
    expect(SEATS.find((s) => s.id === map.r1)?.department).toBe('RISK');
    expect(SEATS.find((s) => s.id === map.s1)?.department).toBe('STRATEGY');
  });

  it('keeps existing seats stable when agents are added', () => {
    const first = assignSeats({}, [a('t1'), a('t2')]);
    const second = assignSeats(first, [a('t0'), a('t1'), a('t2')]);
    expect(second.t1).toBe(first.t1);
    expect(second.t2).toBe(first.t2);
  });

  it('puts agents beyond the seat count on distinct standing spots', () => {
    const agents = Array.from({ length: tradingSeats + 6 }, (_, i) => a(`t${i}`));
    const map = assignSeats({}, agents);
    const ids = Object.values(map);
    expect(new Set(ids).size).toBe(agents.length);
    for (const id of ids) expect(anchorById(id)).toBeDefined();
  });

  it('frees the seat of an agent that left', () => {
    const first = assignSeats({}, [a('t1'), a('t2')]);
    const second = assignSeats(first, [a('t2'), a('t3')]);
    expect(second.t3).toBe(first.t1);
  });
});

describe('assignRest', () => {
  it('gives each resting agent a distinct spot and keeps it stable', () => {
    const first = assignRest({}, ['x', 'y']);
    expect(first.x).not.toBe(first.y);
    const second = assignRest(first, ['y', 'z']);
    expect(second.y).toBe(first.y);
    expect(second.z).toBe(first.x);
  });

  it('handles more resting agents than sofa seats', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `r${i}`);
    const map = assignRest({}, ids);
    expect(new Set(Object.values(map)).size).toBe(12);
    for (const id of Object.values(map)) expect(anchorById(id)).toBeDefined();
  });
});
