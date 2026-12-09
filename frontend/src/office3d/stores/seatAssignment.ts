import type { Department } from '../realtime/contract';
import { REST_SPOTS, SEATS, STAND_SPOTS } from '../layout';

/** agentId → id do lugar (Anchor). */
export type SeatMap = Record<string, string>;

const WORK_SPOTS: Record<Department, string[]> = {
  TRADING: [],
  STRATEGY: [],
  RISK: [],
};
for (const s of SEATS) WORK_SPOTS[s.department].push(s.id);
for (const s of STAND_SPOTS) WORK_SPOTS[s.department].push(s.anchor.id);

const REST_IDS = REST_SPOTS.map((r) => r.anchor.id);

function allocate(prev: SeatMap, ids: string[], poolFor: (id: string) => string[], extraPrefix: string): SeatMap {
  const out: SeatMap = {};
  const taken = new Set<string>();
  // 1) quem já tinha um lugar válido fica nele
  for (const id of ids) {
    const spot = prev[id];
    if (spot && !taken.has(spot) && (poolFor(id).includes(spot) || spot.startsWith(extraPrefix))) {
      out[id] = spot;
      taken.add(spot);
    }
  }
  // 2) os demais pegam o primeiro lugar livre, ou uma vaga extra
  let extra = 0;
  for (const id of ids) {
    if (out[id]) continue;
    let spot = poolFor(id).find((s) => !taken.has(s));
    while (!spot) {
      const candidate = `${extraPrefix}${extra++}`;
      if (!taken.has(candidate)) spot = candidate;
    }
    out[id] = spot;
    taken.add(spot);
  }
  return out;
}

/** Atribui mesas de forma estável: quem já estava sentado continua no mesmo lugar. */
export function assignSeats(prev: SeatMap, agents: { id: string; department: Department }[]): SeatMap {
  const dept = new Map(agents.map((a) => [a.id, a.department]));
  return allocate(prev, agents.map((a) => a.id), (id) => WORK_SPOTS[dept.get(id)!], 'extra-work-');
}

/** Atribui lugares na sala de descanso para quem está RESTING ou SUSPENDED. */
export function assignRest(prev: SeatMap, ids: string[]): SeatMap {
  return allocate(prev, ids, () => REST_IDS, 'extra-rest-');
}
