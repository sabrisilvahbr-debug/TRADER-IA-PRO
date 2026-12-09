import { BoxInstances, type BoxItem } from './BoxInstances';
import { FLOOR, PLANTS, WALL_HEIGHT } from './layout';
import { MAT } from './materials';

const T = 0.2; // espessura das paredes
const BACK_Z = FLOOR.minZ - T / 2;
const LEFT_X = FLOOR.minX - T / 2;
const WIDTH = FLOOR.maxX - FLOOR.minX;
const DEPTH = FLOOR.maxZ - FLOOR.minZ;

const walls: BoxItem[] = [
  { p: [(FLOOR.minX + FLOOR.maxX) / 2 - T / 2, WALL_HEIGHT / 2, BACK_Z], s: [WIDTH + T, WALL_HEIGHT, T] },
  { p: [LEFT_X, WALL_HEIGHT / 2, (FLOOR.minZ + FLOOR.maxZ) / 2], s: [T, WALL_HEIGHT, DEPTH] },
];

const trims: BoxItem[] = [
  { p: [(FLOOR.minX + FLOOR.maxX) / 2 - T / 2, WALL_HEIGHT + 0.04, BACK_Z], s: [WIDTH + T + 0.02, 0.08, T + 0.04] },
  { p: [LEFT_X, WALL_HEIGHT + 0.04, (FLOOR.minZ + FLOOR.maxZ) / 2], s: [T + 0.04, 0.08, DEPTH + 0.02] },
  // rodapé
  { p: [(FLOOR.minX + FLOOR.maxX) / 2, 0.06, FLOOR.minZ + 0.015], s: [WIDTH, 0.12, 0.03] },
  { p: [FLOOR.minX + 0.015, 0.06, (FLOOR.minZ + FLOOR.maxZ) / 2], s: [0.03, 0.12, DEPTH] },
];

/** Faixas de luz curtas no alto das paredes, como na referência. */
const lights: BoxItem[] = [
  ...[-6.6, -2.4, 2.4, 6.6].map((x): BoxItem => ({ p: [x, WALL_HEIGHT - 0.28, FLOOR.minZ + 0.02], s: [1.3, 0.05, 0.03] })),
  ...[-4.4, -0.6, 3.5].map((z): BoxItem => ({ p: [FLOOR.minX + 0.02, WALL_HEIGHT - 0.28, z], s: [0.03, 0.05, 1.3] })),
];


const pots: BoxItem[] = PLANTS.map(([x, z]) => ({ p: [x, 0.2, z], s: [0.36, 0.4, 0.36] }));
const leaves: BoxItem[] = PLANTS.flatMap(([x, z], i) => [
  { p: [x, 0.62, z], s: [0.44, 0.42, 0.44], r: i * 0.4 },
  { p: [x + 0.08, 0.98, z - 0.05], s: [0.3, 0.3, 0.3], r: 0.6 + i },
]);
const leavesDark: BoxItem[] = PLANTS.map(([x, z], i) => ({ p: [x - 0.12, 0.84, z + 0.1], s: [0.26, 0.28, 0.26], r: 0.3 + i }));

export function Environment() {
  return (
    <group>
      <BoxInstances items={walls} material={MAT.wall} receiveShadow />
      <BoxInstances items={trims} material={MAT.wallTrim} />
      <BoxInstances items={lights} material={MAT.lightStrip} />
      <BoxInstances items={pots} material={MAT.potWhite} castShadow />
      <BoxInstances items={leaves} material={MAT.leaf} castShadow />
      <BoxInstances items={leavesDark} material={MAT.leafDark} castShadow />
    </group>
  );
}
