import type { Department } from './realtime/contract';

/**
 * Planta do escritório (metros). Eixo x: esquerda → direita; eixo z: fundo → frente.
 * A câmera isométrica olha da frente-direita, como na imagem de referência.
 */

export type Vec2 = readonly [number, number];

export type Pose = 'sit' | 'sofa' | 'stand';

export interface Anchor {
  id: string;
  pos: Vec2;
  /** Para onde o boneco olha (rad). 0 = +z (frente), π = −z (fundo). */
  yaw: number;
  pose: Pose;
  /** Pontos do lugar até o nó do corredor, sem incluir os extremos. */
  approach: Vec2[];
  node: string;
}

export interface Rect {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Desk {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface Seat {
  id: string;
  department: Department;
  desk: Desk;
  anchor: Anchor;
}

export const FLOOR = { minX: -9, maxX: 9, minZ: -6, maxZ: 5.5 } as const;
export const WALL_HEIGHT = 3;
export const DESK_HEIGHT = 0.75;
export const SEAT_HEIGHT = 0.46;

const BACK = Math.PI;

// ---------------------------------------------------------------- corredores

export const NAV_NODES: Record<string, Vec2> = {
  M_L: [-4.7, -0.85],
  M_C: [0, -0.85],
  M_R: [4.6, -0.85],
  F_L: [-4.7, 2.2],
  F_C: [0, 2.2],
  F_R: [4.6, 2.2],
  B_L: [-4.7, -2.2],
  BK_L: [-4.7, -4.1],
  BK_C: [0, -4.1],
  BK_R: [4.5, -4.1],
  LAB: [5.55, -1.6],
  LNG: [-6.4, 3.4],
  PET: [5.6, 3.3],
};

export const NAV_EDGES: [string, string][] = [
  ['M_L', 'M_C'],
  ['M_C', 'M_R'],
  ['F_L', 'F_C'],
  ['F_C', 'F_R'],
  ['M_L', 'F_L'],
  ['M_R', 'F_R'],
  ['M_L', 'B_L'],
  ['B_L', 'BK_L'],
  ['BK_L', 'BK_C'],
  ['BK_C', 'BK_R'],
  ['BK_R', 'M_R'],
  ['M_R', 'LAB'],
  ['F_L', 'LNG'],
  ['F_R', 'PET'],
];

// ---------------------------------------------------------------- mesas

const TRADING_X = [-2.8, 0, 2.8];
const ROW1_Z = -2.6;
const ROW2_Z = 0.4;
const LAB_X = [6.1, 7.2, 8.3];
const LAB_Z = -4.6;

function nearestNode(x: number, nodes: string[]): string {
  let best = nodes[0]!;
  for (const n of nodes) if (Math.abs(NAV_NODES[n]![0] - x) < Math.abs(NAV_NODES[best]![0] - x)) best = n;
  return best;
}

const tradingSeats: Seat[] = [
  ...TRADING_X.map((x, i): Seat => ({
    id: `trading-${i + 1}`,
    department: 'TRADING',
    desk: { x, z: ROW1_Z, w: 1.4, d: 0.8 },
    anchor: {
      id: `trading-${i + 1}`,
      pos: [x, ROW1_Z + 0.7],
      yaw: BACK,
      pose: 'sit',
      approach: [[x, -0.85]],
      node: nearestNode(x, ['M_L', 'M_C', 'M_R']),
    },
  })),
  ...TRADING_X.map((x, i): Seat => ({
    id: `trading-${i + 4}`,
    department: 'TRADING',
    desk: { x, z: ROW2_Z, w: 1.4, d: 0.8 },
    anchor: {
      id: `trading-${i + 4}`,
      pos: [x, ROW2_Z + 0.7],
      yaw: BACK,
      pose: 'sit',
      approach: [[x, 2.2]],
      node: nearestNode(x, ['F_L', 'F_C', 'F_R']),
    },
  })),
];

const labSeats: Seat[] = LAB_X.map((x, i) => ({
  id: `lab-${i + 1}`,
  department: 'STRATEGY',
  desk: { x, z: LAB_Z, w: 1.0, d: 0.8 },
  anchor: {
    id: `lab-${i + 1}`,
    pos: [x, LAB_Z + 0.7],
    yaw: BACK,
    pose: 'sit',
    approach: [
      [x, -3.0],
      [5.55, -3.0],
    ],
    node: 'LAB',
  },
}));

const riskSeat: Seat = {
  id: 'risk-1',
  department: 'RISK',
  desk: { x: -7.3, z: -4.9, w: 1.4, d: 0.8 },
  anchor: {
    id: 'risk-1',
    pos: [-7.3, -4.2],
    yaw: BACK,
    pose: 'sit',
    approach: [
      [-7.3, -3.4],
      [-6.2, -3.4],
      [-6.2, -2.2],
    ],
    node: 'B_L',
  },
};

export const SEATS: Seat[] = [...tradingSeats, ...labSeats, riskSeat];

/** Lugares em pé para quando um departamento tem mais agentes que mesas. */
export const STAND_SPOTS: { department: Department; anchor: Anchor }[] = [
  ...[-3.9, -3.1, 3.1, 3.9].map((x, i) => ({
    department: 'TRADING' as const,
    anchor: { id: `stand-trading-${i + 1}`, pos: [x, 3.3] as Vec2, yaw: BACK, pose: 'stand' as const, approach: [], node: x < 0 ? 'F_L' : 'F_R' },
  })),
  ...[7.0, 8.2].map((x, i) => ({
    department: 'STRATEGY' as const,
    anchor: { id: `stand-lab-${i + 1}`, pos: [x, -3.0] as Vec2, yaw: BACK, pose: 'stand' as const, approach: [[5.55, -3.0] as Vec2], node: 'LAB' },
  })),
  {
    department: 'RISK',
    anchor: {
      id: 'stand-risk-1',
      pos: [-8.3, -3.4],
      yaw: BACK,
      pose: 'stand',
      approach: [
        [-6.2, -3.4],
        [-6.2, -2.2],
      ],
      node: 'B_L',
    },
  },
];

// ---------------------------------------------------------------- descanso

export const SOFA = { x: -8.5, z: 3.5, length: 2.4, depth: 0.9 } as const;
const SOFA_SEATS_Z = [2.8, 3.5, 4.2];

export const REST_SPOTS: { anchor: Anchor }[] = [
  ...SOFA_SEATS_Z.map((z, i) => ({
    anchor: { id: `rest-${i + 1}`, pos: [-8.35, z] as Vec2, yaw: Math.PI / 2, pose: 'sofa' as const, approach: [[-7.3, z] as Vec2], node: 'LNG' },
  })),
  ...[-6.9, -6.1].map((x, i) => ({
    anchor: { id: `rest-${i + 4}`, pos: [x, 4.9] as Vec2, yaw: Math.PI / 2, pose: 'stand' as const, approach: [], node: 'LNG' },
  })),
];

// ---------------------------------------------------------------- vagas extras

const EXTRA_WORK = /^extra-work-(\d+)$/;
const EXTRA_REST = /^extra-rest-(\d+)$/;

export function extraWorkAnchor(n: number): Anchor {
  const col = n % 8;
  const row = Math.floor(n / 8) % 2;
  return { id: `extra-work-${n}`, pos: [-3.2 + col * 0.9, 4.7 + row * 0.5], yaw: BACK, pose: 'stand', approach: [], node: 'F_C' };
}

export function extraRestAnchor(n: number): Anchor {
  const col = n % 3;
  const row = Math.floor(n / 3) % 3;
  return { id: `extra-rest-${n}`, pos: [-7.4 + col * 0.6, 5.3 - row * 0.4], yaw: Math.PI / 2, pose: 'stand', approach: [], node: 'LNG' };
}

const ANCHORS: Record<string, Anchor> = Object.fromEntries(
  [...SEATS.map((s) => s.anchor), ...STAND_SPOTS.map((s) => s.anchor), ...REST_SPOTS.map((s) => s.anchor)].map((a) => [a.id, a]),
);

export function anchorById(id: string): Anchor | undefined {
  const known = ANCHORS[id];
  if (known) return known;
  const w = EXTRA_WORK.exec(id);
  if (w) return extraWorkAnchor(Number(w[1]));
  const r = EXTRA_REST.exec(id);
  if (r) return extraRestAnchor(Number(r[1]));
  return undefined;
}

// ---------------------------------------------------------------- salas e objetos

export const RISK_ROOM = { minX: -9, maxX: -5.6, minZ: -6, maxZ: -2.8, doorMinX: -6.7, doorMaxX: -5.6 } as const;
export const LAB_ROOM = { minX: 5.0, maxX: 9, minZ: -6, maxZ: -2.2, doorMinX: 5.0, doorMaxX: 6.0 } as const;
export const SERVER_ROOM = { minX: -9, maxX: -6.6, minZ: -2.2, maxZ: 1.0 } as const;
export const RACKS_Z = [-1.45, -0.6, 0.25];
export const RACK = { x: -8.5, w: 0.8, d: 0.75, h: 2.0 } as const;

export const PET = {
  bed: [7.4, 4.3] as Vec2,
  bowl: [6.2, 4.95] as Vec2,
  toy: [8.25, 3.05] as Vec2,
};

export const LOGO_MAT = { x: -0.6, z: 4.25, w: 2.6, d: 1.5 } as const;

export const PLANTS: Vec2[] = [
  [-4.2, -5.5],
  [4.2, -5.5],
  [8.6, 2.65],
  [-8.55, 5.05],
];

export const SCREENS = {
  central: { x: 0, y: 2.25, w: 6.2, h: 1.55 },
  risk: { x: -7.3, y: 1.95, w: 2.4, h: 1.05 },
  lab: { x: 7.2, y: 1.95, w: 2.9, h: 1.05 },
  server: { x: -6.52, y: 1.55, z: -0.6, w: 1.6, h: 0.9 },
} as const;

// ---------------------------------------------------------------- obstáculos (para testes)

function rectFromDesk(id: string, d: Desk): Rect {
  return { id, minX: d.x - d.w / 2, maxX: d.x + d.w / 2, minZ: d.z - d.d / 2, maxZ: d.z + d.d / 2 };
}

const T = 0.05;

export const OBSTACLES: Rect[] = [
  ...SEATS.map((s) => rectFromDesk(`desk:${s.id}`, s.desk)),
  { id: 'risk:right-glass', minX: RISK_ROOM.maxX - T, maxX: RISK_ROOM.maxX + T, minZ: RISK_ROOM.minZ, maxZ: RISK_ROOM.maxZ },
  { id: 'risk:front-glass', minX: RISK_ROOM.minX, maxX: RISK_ROOM.doorMinX, minZ: RISK_ROOM.maxZ - T, maxZ: RISK_ROOM.maxZ + T },
  { id: 'lab:left-glass', minX: LAB_ROOM.minX - T, maxX: LAB_ROOM.minX + T, minZ: LAB_ROOM.minZ, maxZ: LAB_ROOM.maxZ },
  { id: 'lab:front-glass', minX: LAB_ROOM.doorMaxX, maxX: LAB_ROOM.maxX, minZ: LAB_ROOM.maxZ - T, maxZ: LAB_ROOM.maxZ + T },
  { id: 'lab:right-glass', minX: LAB_ROOM.maxX - T, maxX: LAB_ROOM.maxX + T, minZ: LAB_ROOM.minZ, maxZ: LAB_ROOM.maxZ },
  { id: 'server:glass', minX: SERVER_ROOM.maxX - T, maxX: SERVER_ROOM.maxX + T, minZ: SERVER_ROOM.minZ, maxZ: SERVER_ROOM.maxZ },
  { id: 'server:racks', minX: RACK.x - RACK.d / 2, maxX: RACK.x + RACK.d / 2, minZ: RACKS_Z[0]! - RACK.w / 2, maxZ: RACKS_Z.at(-1)! + RACK.w / 2 },
  { id: 'sofa:back', minX: SOFA.x - SOFA.depth / 2, maxX: SOFA.x - SOFA.depth / 2 + 0.28, minZ: SOFA.z - SOFA.length / 2, maxZ: SOFA.z + SOFA.length / 2 },
  ...PLANTS.map(([x, z], i) => ({ id: `plant-${i}`, minX: x - 0.25, maxX: x + 0.25, minZ: z - 0.25, maxZ: z + 0.25 })),
];

// ---------------------------------------------------------------- BIDU

const bidu = (id: string, pos: Vec2, node: string, approach: Vec2[] = [], yaw = 0): Anchor => ({ id, pos, yaw, pose: 'stand', approach, node });

export const BIDU_BED = bidu('bidu-bed', PET.bed, 'PET', [[6.4, 4.0]], -Math.PI / 4);
export const BIDU_SPOTS: Anchor[] = [
  BIDU_BED,
  bidu('bidu-bowl', [6.2, 4.55], 'PET'),
  bidu('bidu-toy', [7.9, 3.15], 'PET', [[6.6, 3.15]]),
  bidu('bidu-front', [-0.6, 4.3], 'F_C'),
  bidu('bidu-lounge', [-6.6, 4.6], 'LNG'),
  bidu('bidu-back', [0, -4.1], 'BK_C'),
  bidu('bidu-servers', [-5.9, -0.4], 'M_L'),
  bidu('bidu-mid', [1.4, -0.85], 'M_C'),
  bidu('bidu-lab-door', [4.7, -1.9], 'LAB'),
];
