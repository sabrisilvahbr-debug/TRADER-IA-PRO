import { describe, expect, it } from 'vitest';
import { BIDU_SPOTS, NAV_NODES, OBSTACLES, REST_SPOTS, SEATS, STAND_SPOTS, type Anchor, type Rect } from '../layout';
import { buildRoute, findNodePath } from '../nav';

/** Liang–Barsky: o segmento a→b cruza o retângulo? */
function segmentHitsRect(a: readonly [number, number], b: readonly [number, number], r: Rect): boolean {
  const [x0, z0] = a;
  const dx = b[0] - x0;
  const dz = b[1] - z0;
  let t0 = 0;
  let t1 = 1;
  const checks: [number, number][] = [
    [-dx, x0 - r.minX],
    [dx, r.maxX - x0],
    [-dz, z0 - r.minZ],
    [dz, r.maxZ - z0],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}

const workAnchors: Anchor[] = [...SEATS.map((s) => s.anchor), ...STAND_SPOTS.map((s) => s.anchor)];
const restAnchors: Anchor[] = REST_SPOTS.map((s) => s.anchor);

describe('navigation graph', () => {
  it('connects every pair of nodes', () => {
    const ids = Object.keys(NAV_NODES);
    for (const a of ids) for (const b of ids) expect(findNodePath(a, b).length, `${a}→${b}`).toBeGreaterThan(0);
  });
});

describe('routes', () => {
  it('start at the origin and end at the destination', () => {
    const route = buildRoute(SEATS[0]!.anchor, REST_SPOTS[0]!.anchor);
    expect(route[0]).toEqual(SEATS[0]!.anchor.pos);
    expect(route.at(-1)).toEqual(REST_SPOTS[0]!.anchor.pos);
  });

  it('never walk an agent through furniture or glass, desk to rest and back', () => {
    for (const from of workAnchors) {
      for (const to of restAnchors) {
        for (const route of [buildRoute(from, to), buildRoute(to, from)]) {
          for (let i = 1; i < route.length; i++) {
            for (const ob of OBSTACLES) {
              expect(segmentHitsRect(route[i - 1]!, route[i]!, ob), `${from.id}→${to.id} hits ${ob.id}`).toBe(false);
            }
          }
        }
      }
    }
  });

  it('never walk BIDU through furniture or glass', () => {
    for (const from of BIDU_SPOTS) {
      for (const to of BIDU_SPOTS) {
        const route = buildRoute(from, to);
        for (let i = 1; i < route.length; i++) {
          for (const ob of OBSTACLES) {
            expect(segmentHitsRect(route[i - 1]!, route[i]!, ob), `${from.id}→${to.id} hits ${ob.id}`).toBe(false);
          }
        }
      }
    }
  });
});
