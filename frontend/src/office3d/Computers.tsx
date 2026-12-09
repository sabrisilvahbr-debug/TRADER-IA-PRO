import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BoxInstances, type BoxItem } from './BoxInstances';
import { DESK_HEIGHT, SEATS } from './layout';
import { MAT, PLANE } from './materials';
import type { AgentState, Metric } from './realtime/contract';
import { drawMonitorScreen } from './screens/canvasScreens';
import { staticCanvasTexture } from './screens/useCanvasTexture';
import { isAway, useOfficeStore } from './stores/officeStore';

/** Um monitor por mesa. A tela muda de tom conforme o estado e o resultado do agente sentado ali. */

const MON_Y = DESK_HEIGHT + 0.31;
const monitorZ = (s: (typeof SEATS)[number]) => s.desk.z - s.desk.d / 2 + 0.2;

const frames: BoxItem[] = SEATS.map((s) => ({ p: [s.desk.x, MON_Y, monitorZ(s)], s: [0.66, 0.42, 0.04] }));
const stands: BoxItem[] = SEATS.flatMap((s) => [
  { p: [s.desk.x, DESK_HEIGHT + 0.06, monitorZ(s) - 0.01], s: [0.06, 0.12, 0.05] },
  { p: [s.desk.x, DESK_HEIGHT + 0.01, monitorZ(s)], s: [0.24, 0.02, 0.16] },
]);
const keyboards: BoxItem[] = SEATS.map((s) => ({ p: [s.desk.x, DESK_HEIGHT + 0.012, s.desk.z + s.desk.d / 2 - 0.17], s: [0.44, 0.022, 0.14] }));

export const SCREEN_TONES = {
  off: '#0b0f16',
  stale: '#3a4556',
  idle: '#27466b',
  waiting: '#b7791f',
  simulating: '#6366f1',
  neutral: '#3b82f6',
  profit: '#22c55e',
  loss: '#ef4444',
} as const;

export function screenTone(state: AgentState | null, pnl: Metric | undefined, stale: boolean): keyof typeof SCREEN_TONES {
  if (!state || isAway(state)) return 'off';
  if (stale) return 'stale';
  if (state === 'IDLE') return 'idle';
  if (state === 'WAITING') return 'waiting';
  if (state === 'SIMULATING') return 'simulating';
  if (pnl?.value == null || pnl.value === 0) return 'neutral';
  return pnl.value > 0 ? 'profit' : 'loss';
}

const COLORS = Object.fromEntries(Object.entries(SCREEN_TONES).map(([k, v]) => [k, new THREE.Color(v)])) as Record<
  keyof typeof SCREEN_TONES,
  THREE.Color
>;

function Screens() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const agents = useOfficeStore((s) => s.agents);
  const seatMap = useOfficeStore((s) => s.seatMap);
  const stale = useOfficeStore((s) => s.stale || s.connection !== 'online');
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ map: staticCanvasTexture('monitor', 128, 80, drawMonitorScreen), toneMapped: false }),
    [],
  );

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const tmp = new THREE.Object3D();
    SEATS.forEach((s, i) => {
      tmp.position.set(s.desk.x, MON_Y, monitorZ(s) + 0.021);
      tmp.scale.set(0.6, 0.36, 1);
      tmp.updateMatrix();
      mesh.setMatrixAt(i, tmp.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const bySeat = new Map<string, string>();
    for (const [agentId, seatId] of Object.entries(seatMap)) bySeat.set(seatId, agentId);
    SEATS.forEach((s, i) => {
      const agent = agents[bySeat.get(s.id) ?? ''];
      mesh.setColorAt(i, COLORS[screenTone(agent?.state ?? null, agent?.pnl, stale)]);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [agents, seatMap, stale]);

  return <instancedMesh ref={ref} args={[PLANE, material, SEATS.length]} frustumCulled={false} />;
}

export function Computers() {
  return (
    <group>
      <BoxInstances items={frames} material={MAT.monitor} castShadow />
      <BoxInstances items={stands} material={MAT.monitorStand} />
      <BoxInstances items={keyboards} material={MAT.keyboard} />
      <Screens />
    </group>
  );
}
