import { NAV_EDGES, NAV_NODES, type Anchor, type Vec2 } from './layout';

const adjacency: Record<string, string[]> = {};
for (const [a, b] of NAV_EDGES) {
  (adjacency[a] ??= []).push(b);
  (adjacency[b] ??= []).push(a);
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Menor caminho (Dijkstra, distância real) entre dois nós do corredor. Inclui os dois extremos. */
export function findNodePath(from: string, to: string): string[] {
  if (!NAV_NODES[from] || !NAV_NODES[to]) return [];
  if (from === to) return [from];
  const best: Record<string, number> = { [from]: 0 };
  const prev: Record<string, string> = {};
  const open = new Set([from]);
  while (open.size) {
    let current = '';
    let currentCost = Infinity;
    for (const n of open) if (best[n]! < currentCost) [current, currentCost] = [n, best[n]!];
    open.delete(current);
    if (current === to) break;
    for (const next of adjacency[current] ?? []) {
      const cost = currentCost + dist(NAV_NODES[current]!, NAV_NODES[next]!);
      if (cost < (best[next] ?? Infinity)) {
        best[next] = cost;
        prev[next] = current;
        open.add(next);
      }
    }
  }
  if (best[to] === undefined) return [];
  const path = [to];
  while (path[0] !== from) path.unshift(prev[path[0]!]!);
  return path;
}

/** Rota completa de um lugar a outro: sai pelo acesso, segue os corredores e entra no destino. */
export function buildRoute(from: Anchor, to: Anchor): Vec2[] {
  const points: Vec2[] = [from.pos, ...from.approach];
  for (const id of findNodePath(from.node, to.node)) points.push(NAV_NODES[id]!);
  points.push(...[...to.approach].reverse(), to.pos);
  return points.filter((p, i) => i === 0 || dist(p, points[i - 1]!) > 1e-3);
}

export function routeLength(route: Vec2[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i++) total += dist(route[i - 1]!, route[i]!);
  return total;
}
