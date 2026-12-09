import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BoxInstances, type BoxItem } from './BoxInstances';
import { LAB_ROOM, PET, RACK, RACKS_Z, RISK_ROOM, SERVER_ROOM, SOFA } from './layout';
import { BOX, CYL8, MAT, PLANE } from './materials';
import { drawSign } from './screens/canvasScreens';
import { staticCanvasTexture } from './screens/useCanvasTexture';
import { useOfficeStore } from './stores/officeStore';

const GLASS_H = 2.5;
const GT = 0.04;

type Seg = { from: [number, number]; to: [number, number] };

/** Painel de vidro entre dois pontos do piso, com barra superior. */
function glass(segs: Seg[]): { panes: BoxItem[]; bars: BoxItem[]; posts: BoxItem[] } {
  const panes: BoxItem[] = [];
  const bars: BoxItem[] = [];
  const posts: BoxItem[] = [];
  for (const { from, to } of segs) {
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    const len = Math.hypot(dx, dz);
    const cx = (from[0] + to[0]) / 2;
    const cz = (from[1] + to[1]) / 2;
    const r = Math.atan2(-dz, dx);
    panes.push({ p: [cx, GLASS_H / 2, cz], s: [len, GLASS_H, GT], r });
    bars.push({ p: [cx, GLASS_H + 0.03, cz], s: [len + 0.06, 0.06, 0.08], r });
    bars.push({ p: [cx, 0.03, cz], s: [len, 0.06, 0.08], r });
    posts.push({ p: [from[0], GLASS_H / 2, from[1]], s: [0.07, GLASS_H, 0.07] }, { p: [to[0], GLASS_H / 2, to[1]], s: [0.07, GLASS_H, 0.07] });
  }
  return { panes, bars, posts };
}

const risk = glass([
  { from: [RISK_ROOM.maxX, RISK_ROOM.minZ], to: [RISK_ROOM.maxX, RISK_ROOM.maxZ] },
  { from: [RISK_ROOM.minX, RISK_ROOM.maxZ], to: [RISK_ROOM.doorMinX, RISK_ROOM.maxZ] },
]);
const riskLintel: BoxItem = { p: [(RISK_ROOM.doorMinX + RISK_ROOM.doorMaxX) / 2, GLASS_H - 0.1, RISK_ROOM.maxZ], s: [RISK_ROOM.doorMaxX - RISK_ROOM.doorMinX, 0.2, 0.08] };

const lab = glass([
  { from: [LAB_ROOM.minX, LAB_ROOM.minZ], to: [LAB_ROOM.minX, LAB_ROOM.maxZ] },
  { from: [LAB_ROOM.doorMaxX, LAB_ROOM.maxZ], to: [LAB_ROOM.maxX, LAB_ROOM.maxZ] },
  { from: [LAB_ROOM.maxX, LAB_ROOM.maxZ], to: [LAB_ROOM.maxX, LAB_ROOM.minZ] },
]);
const labLintel: BoxItem = { p: [(LAB_ROOM.doorMinX + LAB_ROOM.doorMaxX) / 2, GLASS_H - 0.1, LAB_ROOM.maxZ], s: [LAB_ROOM.doorMaxX - LAB_ROOM.doorMinX, 0.2, 0.08] };

const server = glass([{ from: [SERVER_ROOM.maxX, SERVER_ROOM.minZ], to: [SERVER_ROOM.maxX, SERVER_ROOM.maxZ] }]);

const accentRed: BoxItem[] = [
  { p: [RISK_ROOM.maxX, GLASS_H + 0.08, (RISK_ROOM.minZ + RISK_ROOM.maxZ) / 2], s: [0.03, 0.03, RISK_ROOM.maxZ - RISK_ROOM.minZ] },
  { p: [(RISK_ROOM.minX + RISK_ROOM.maxX) / 2, GLASS_H + 0.08, RISK_ROOM.maxZ], s: [RISK_ROOM.maxX - RISK_ROOM.minX, 0.03, 0.03] },
];
const accentBlue: BoxItem[] = [
  { p: [(LAB_ROOM.minX + LAB_ROOM.maxX) / 2, GLASS_H + 0.08, LAB_ROOM.maxZ], s: [LAB_ROOM.maxX - LAB_ROOM.minX, 0.03, 0.03] },
  { p: [SERVER_ROOM.maxX, GLASS_H + 0.08, (SERVER_ROOM.minZ + SERVER_ROOM.maxZ) / 2], s: [0.03, 0.03, SERVER_ROOM.maxZ - SERVER_ROOM.minZ] },
];

// ----------------------------------------------------------- sala de descanso

const sofaBody: BoxItem[] = [
  { p: [SOFA.x, 0.2, SOFA.z], s: [SOFA.depth, 0.32, SOFA.length] },
  { p: [SOFA.x - SOFA.depth / 2 + 0.13, 0.55, SOFA.z], s: [0.26, 0.9, SOFA.length] },
  { p: [SOFA.x, 0.36, SOFA.z - SOFA.length / 2 + 0.1], s: [SOFA.depth, 0.5, 0.2] },
  { p: [SOFA.x, 0.36, SOFA.z + SOFA.length / 2 - 0.1], s: [SOFA.depth, 0.5, 0.2] },
];
const sofaCushions: BoxItem[] = [2.8, 3.5, 4.2].map((z) => ({ p: [SOFA.x + 0.1, 0.42, z], s: [0.62, 0.12, 0.66] }));

// ----------------------------------------------------------- servidores

const racks: BoxItem[] = RACKS_Z.map((z) => ({ p: [RACK.x, RACK.h / 2, z], s: [RACK.d, RACK.h, RACK.w] }));
const FRONT_X = RACK.x + RACK.d / 2;
const slots: BoxItem[] = RACKS_Z.flatMap((z) =>
  [0.35, 0.62, 0.89, 1.16, 1.43, 1.7].map((y) => ({ p: [FRONT_X + 0.01, y, z], s: [0.02, 0.18, RACK.w - 0.14] })),
);
const LED_ROWS = [0.35, 0.62, 0.89, 1.16, 1.43, 1.7];
const leds: BoxItem[] = RACKS_Z.flatMap((z) =>
  LED_ROWS.flatMap((y) => [0.24, 0.3].map((dz) => ({ p: [FRONT_X + 0.025, y, z + dz], s: [0.02, 0.035, 0.035] }))),
);

const LED_COLORS = {
  UP: new THREE.Color('#22c55e'),
  DEGRADED: new THREE.Color('#f59e0b'),
  DOWN: new THREE.Color('#ef4444'),
  OFF: new THREE.Color('#1f2937'),
  OFFLINE: new THREE.Color('#6b1f1f'),
};

function ServerLeds() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const connection = useOfficeStore((s) => s.connection);
  const services = useOfficeStore((s) => s.services);
  const material = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), []);
  const tick = useRef(0);
  const last = useRef(-1);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const tmp = new THREE.Object3D();
    leds.forEach((it, i) => {
      tmp.position.set(...it.p);
      tmp.scale.set(...it.s);
      tmp.updateMatrix();
      mesh.setMatrixAt(i, tmp.matrix);
      mesh.setColorAt(i, LED_COLORS.OFF);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  // pisca devagar (~1,4 s por passo); a cor segue o estado real dos serviços
  useFrame((_, dt) => {
    tick.current += dt;
    const step = Math.floor(tick.current / 1.4);
    if (step === last.current) return;
    last.current = step;
    const mesh = ref.current;
    if (!mesh) return;
    leds.forEach((_, i) => {
      let c = LED_COLORS.OFFLINE;
      if (connection === 'online') {
        const svc = services.length ? services[i % services.length]! : null;
        const status = svc?.status ?? 'UP';
        const off = status === 'UP' && (i * 7 + step * 3) % 11 === 0;
        c = off ? LED_COLORS.OFF : LED_COLORS[status];
      }
      mesh.setColorAt(i, c);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return <instancedMesh ref={ref} args={[BOX, material, leds.length]} frustumCulled={false} />;
}

// ----------------------------------------------------------- placas

function Sign({
  label,
  color,
  position,
  rotationY = 0,
  flat = false,
  size = [1.7, 0.32],
}: {
  label: string;
  color: string;
  position: [number, number, number];
  rotationY?: number;
  flat?: boolean;
  size?: [number, number];
}) {
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: staticCanvasTexture(`sign-${label}`, 512, 96, (ctx, w, h) => drawSign(ctx, w, h, label, color)),
        transparent: true,
        toneMapped: false,
      }),
    [label, color],
  );
  return (
    <mesh
      geometry={PLANE}
      material={material}
      position={position}
      rotation={flat ? [-Math.PI / 2, 0, 0] : [0, rotationY, 0]}
      scale={[size[0], size[1], 1]}
    />
  );
}

// ----------------------------------------------------------- pet area

function PetArea() {
  const [bx, bz] = PET.bed;
  const [wx, wz] = PET.bowl;
  const [tx, tz] = PET.toy;
  return (
    <group>
      <mesh geometry={CYL8} material={MAT.bed} position={[bx, 0.09, bz]} scale={[0.6, 0.18, 0.6]} castShadow receiveShadow />
      <mesh geometry={CYL8} material={MAT.bedCushion} position={[bx, 0.13, bz]} scale={[0.45, 0.12, 0.45]} receiveShadow />
      <mesh geometry={CYL8} material={MAT.bowl} position={[wx, 0.04, wz]} scale={[0.15, 0.08, 0.15]} castShadow />
      <mesh geometry={CYL8} material={MAT.water} position={[wx, 0.082, wz]} scale={[0.115, 0.004, 0.115]} />
      <group position={[tx, 0.035, tz]} rotation-y={0.6}>
        <mesh geometry={BOX} material={MAT.bone} scale={[0.22, 0.05, 0.06]} castShadow />
        <mesh geometry={BOX} material={MAT.bone} position={[0.12, 0, 0]} scale={[0.07, 0.07, 0.13]} />
        <mesh geometry={BOX} material={MAT.bone} position={[-0.12, 0, 0]} scale={[0.07, 0.07, 0.13]} />
      </group>
    </group>
  );
}

export function Departments() {
  return (
    <group>
      {/* Risk Control */}
      <BoxInstances items={risk.panes} material={MAT.glassRisk} />
      <BoxInstances items={[...risk.bars, ...risk.posts, riskLintel]} material={MAT.frameRisk} />
      <BoxInstances items={accentRed} material={MAT.redStrip} />
      <Sign label="RISK CONTROL" color="#f87171" position={[-7.85, 2.12, RISK_ROOM.maxZ + 0.04]} />

      {/* Strategy Lab */}
      <BoxInstances items={lab.panes} material={MAT.glass} />
      <BoxInstances items={[...lab.bars, ...lab.posts, labLintel]} material={MAT.frame} />
      <Sign label="STRATEGY LAB" color="#93c5fd" position={[7.5, 2.12, LAB_ROOM.maxZ + 0.04]} />

      {/* Server Room */}
      <BoxInstances items={server.panes} material={MAT.glass} />
      <BoxInstances items={[...server.bars, ...server.posts]} material={MAT.frame} />
      <BoxInstances items={[...accentBlue]} material={MAT.lightStripSoft} />
      <BoxInstances items={racks} material={MAT.rack} castShadow />
      <BoxInstances items={slots} material={MAT.rackSlot} />
      <ServerLeds />
      <Sign label="SERVER ROOM" color="#cbd5e1" position={[SERVER_ROOM.maxX + 0.04, 2.3, -0.6]} rotationY={Math.PI / 2} size={[1.5, 0.28]} />

      {/* Descanso */}
      <BoxInstances items={sofaBody} material={MAT.sofa} castShadow receiveShadow />
      <BoxInstances items={sofaCushions} material={MAT.sofaCushion} receiveShadow />

      {/* Pet Area */}
      <PetArea />
      <Sign label="BIDU" color="#fbbf24" position={[8.45, 0.016, 5.05]} size={[0.8, 0.16]} flat />
    </group>
  );
}
