import { useMemo } from 'react';
import * as THREE from 'three';
import { useShallow } from 'zustand/react/shallow';
import { FLOOR, SCREENS } from './layout';
import { BOX, MAT, PLANE } from './materials';
import {
  CENTRAL_SIZE,
  drawCentralPanel,
  drawLabPanel,
  drawRiskPanel,
  drawServerPanel,
  LAB_SIZE,
  RISK_SIZE,
  SERVER_SIZE,
} from './screens/canvasScreens';
import { useCanvasTexture } from './screens/useCanvasTexture';
import { useOfficeStore } from './stores/officeStore';

const WALL_Z = FLOOR.minZ + 0.06;

function Screen({
  tex,
  position,
  size,
  rotationY = 0,
}: {
  tex: THREE.Texture;
  position: [number, number, number];
  size: readonly [number, number];
  rotationY?: number;
}) {
  const material = useMemo(() => new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), [tex]);
  return (
    <group position={position} rotation-y={rotationY}>
      <mesh geometry={BOX} material={MAT.screenFrame} position={[0, 0, -0.03]} scale={[size[0] + 0.14, size[1] + 0.14, 0.06]} />
      <mesh geometry={PLANE} material={material} position={[0, 0, 0.005]} scale={[size[0], size[1], 1]} />
    </group>
  );
}

function CentralPanel() {
  const d = useOfficeStore(
    useShallow((s) => ({
      connection: s.connection,
      hasData: s.hasData,
      stale: s.stale,
      lastMessageAt: s.stale ? s.lastMessageAt : null,
      systemStatus: s.systemStatus,
      mode: s.mode,
      finance: s.finance,
    })),
  );
  const [w, h] = CENTRAL_SIZE;
  const tex = useCanvasTexture(w, h, (ctx) => drawCentralPanel(ctx, d), [d]);
  const { x, y, w: sw, h: sh } = SCREENS.central;
  return <Screen tex={tex} position={[x, y, WALL_Z + 0.06]} size={[sw, sh]} />;
}

function RiskScreen() {
  const d = useOfficeStore(
    useShallow((s) => ({ online: s.connection === 'online', hasData: s.hasData, risk: s.risk, currency: s.finance?.currency ?? null })),
  );
  const [w, h] = RISK_SIZE;
  const tex = useCanvasTexture(w, h, (ctx) => drawRiskPanel(ctx, d), [d]);
  const { x, y, w: sw, h: sh } = SCREENS.risk;
  return <Screen tex={tex} position={[x, y, WALL_Z + 0.06]} size={[sw, sh]} />;
}

function LabScreen() {
  const d = useOfficeStore(
    useShallow((s) => ({
      online: s.connection === 'online',
      hasData: s.hasData,
      lab: s.lab,
      simulating: s.agentOrder.filter((id) => s.agents[id]?.state === 'SIMULATING').length,
    })),
  );
  const [w, h] = LAB_SIZE;
  const tex = useCanvasTexture(w, h, (ctx) => drawLabPanel(ctx, d), [d]);
  const { x, y, w: sw, h: sh } = SCREENS.lab;
  return <Screen tex={tex} position={[x, y, WALL_Z + 0.06]} size={[sw, sh]} />;
}

function ServerScreen() {
  const d = useOfficeStore(useShallow((s) => ({ connection: s.connection, services: s.services })));
  const [w, h] = SERVER_SIZE;
  const tex = useCanvasTexture(w, h, (ctx) => drawServerPanel(ctx, d), [d]);
  const { x, y, z, w: sw, h: sh } = SCREENS.server;
  return <Screen tex={tex} position={[x + 0.02, y, z]} size={[sw, sh]} rotationY={Math.PI / 2} />;
}

export function WallScreens() {
  return (
    <group>
      <CentralPanel />
      <RiskScreen />
      <LabScreen />
      <ServerScreen />
    </group>
  );
}
