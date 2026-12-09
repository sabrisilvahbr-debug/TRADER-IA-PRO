import { BoxInstances, type BoxItem } from './BoxInstances';
import { DESK_HEIGHT, SEATS } from './layout';
import { MAT } from './materials';

/** Mesas e cadeiras de todos os departamentos, instanciadas. Mesas ficam de frente para −z. */

const tops: BoxItem[] = SEATS.map(({ desk }) => ({ p: [desk.x, DESK_HEIGHT - 0.025, desk.z], s: [desk.w, 0.05, desk.d] }));

const bodies: BoxItem[] = SEATS.flatMap(({ desk }) => [
  { p: [desk.x - desk.w / 2 + 0.03, (DESK_HEIGHT - 0.05) / 2, desk.z], s: [0.05, DESK_HEIGHT - 0.05, desk.d - 0.04] },
  { p: [desk.x + desk.w / 2 - 0.03, (DESK_HEIGHT - 0.05) / 2, desk.z], s: [0.05, DESK_HEIGHT - 0.05, desk.d - 0.04] },
  { p: [desk.x, 0.48, desk.z - desk.d / 2 + 0.03], s: [desk.w - 0.08, 0.4, 0.03] },
]);

const chairSeats: BoxItem[] = [];
const chairBases: BoxItem[] = [];
for (const { anchor } of SEATS) {
  const [x, z] = anchor.pos;
  const bx = -Math.sin(anchor.yaw) * 0.24;
  const bz = -Math.cos(anchor.yaw) * 0.24;
  chairSeats.push(
    { p: [x, 0.42, z], s: [0.48, 0.07, 0.46], r: anchor.yaw },
    { p: [x + bx, 0.72, z + bz], s: [0.46, 0.52, 0.07], r: anchor.yaw },
  );
  chairBases.push(
    { p: [x, 0.21, z], s: [0.06, 0.38, 0.06] },
    { p: [x, 0.03, z], s: [0.46, 0.04, 0.08], r: Math.PI / 4 },
    { p: [x, 0.03, z], s: [0.46, 0.04, 0.08], r: -Math.PI / 4 },
  );
}

export function Desks() {
  return (
    <group>
      <BoxInstances items={tops} material={MAT.deskTop} castShadow receiveShadow />
      <BoxInstances items={bodies} material={MAT.deskBody} castShadow />
      <BoxInstances items={chairSeats} material={MAT.chairSeat} castShadow />
      <BoxInstances items={chairBases} material={MAT.chairBase} />
    </group>
  );
}
