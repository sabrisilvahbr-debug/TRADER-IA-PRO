import { useMemo } from 'react';
import * as THREE from 'three';
import { BoxInstances, type BoxItem } from './BoxInstances';
import { FLOOR, LAB_ROOM, LOGO_MAT, PET, RISK_ROOM, SERVER_ROOM, SOFA } from './layout';
import { BOX, lambertOf, MAT, PLANE } from './materials';
import { drawFloorLogo, drawPaw } from './screens/canvasScreens';
import { staticCanvasTexture } from './screens/useCanvasTexture';

const W = FLOOR.maxX - FLOOR.minX;
const D = FLOOR.maxZ - FLOOR.minZ;
const CX = (FLOOR.minX + FLOOR.maxX) / 2;
const CZ = (FLOOR.minZ + FLOOR.maxZ) / 2;

function tileTexture(): THREE.CanvasTexture {
  return staticCanvasTexture('floor-tiles', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c9d0db';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, w, h);
  });
}

const zone = (r: { minX: number; maxX: number; minZ: number; maxZ: number }, y = 0.004): BoxItem => ({
  p: [(r.minX + r.maxX) / 2, y, (r.minZ + r.maxZ) / 2],
  s: [r.maxX - r.minX, 0.008, r.maxZ - r.minZ],
});

/** Piso em forma de maquete, com faixas de luz nas bordas e áreas levemente marcadas. */
export function OfficeFloor() {
  const floorMat = useMemo(() => {
    const tex = tileTexture().clone();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(W / 1.5, D / 1.5);
    tex.needsUpdate = true;
    return new THREE.MeshLambertMaterial({ color: '#2a3446', map: tex });
  }, []);

  const logoMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: staticCanvasTexture('floor-logo', 256, 256, drawFloorLogo), transparent: true, toneMapped: false }),
    [],
  );
  const pawMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: staticCanvasTexture('paw', 128, 128, drawPaw), transparent: true, opacity: 0.6, toneMapped: false }),
    [],
  );

  const strips: BoxItem[] = [
    { p: [CX, -0.06, FLOOR.maxZ + 0.02], s: [W + 0.2, 0.05, 0.05] },
    { p: [FLOOR.maxX + 0.02, -0.06, CZ], s: [0.05, 0.05, D + 0.2] },
  ];

  return (
    <group>
      {/* laje */}
      <mesh geometry={BOX} material={MAT.floorEdge} position={[CX - 0.1, -0.16, CZ - 0.1]} scale={[W + 0.2, 0.3, D + 0.2]} />
      <mesh geometry={PLANE} material={floorMat} rotation-x={-Math.PI / 2} position={[CX, 0.001, CZ]} scale={[W, D, 1]} receiveShadow />
      <BoxInstances items={strips} material={MAT.lightStrip} />

      {/* áreas */}
      <BoxInstances items={[zone(RISK_ROOM)]} material={lambertOf('#2f2a36')} receiveShadow />
      <BoxInstances items={[zone(LAB_ROOM)]} material={lambertOf('#28324a')} receiveShadow />
      <BoxInstances items={[zone(SERVER_ROOM)]} material={lambertOf('#1f2633')} receiveShadow />
      <BoxInstances
        items={[
          { p: [SOFA.x + 1.25, 0.006, SOFA.z], s: [1.9, 0.01, 2.6] },
          { p: [PET.bed[0] - 0.3, 0.006, PET.bed[1] - 0.2], s: [2.9, 0.01, 2.4] },
        ]}
        material={MAT.rug}
        receiveShadow
      />
      <mesh geometry={BOX} material={MAT.mat} position={[LOGO_MAT.x, 0.008, LOGO_MAT.z]} scale={[LOGO_MAT.w, 0.012, LOGO_MAT.d]} receiveShadow />
      <mesh geometry={PLANE} material={logoMat} rotation-x={-Math.PI / 2} position={[LOGO_MAT.x, 0.016, LOGO_MAT.z]} scale={[1.25, 1.25, 1]} />
      <mesh geometry={PLANE} material={pawMat} rotation-x={-Math.PI / 2} position={[8.45, 0.014, 4.55]} scale={[0.45, 0.45, 1]} />
    </group>
  );
}
