import { AdaptiveDpr, PerformanceMonitor } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { Suspense, useState } from 'react';
import * as THREE from 'three';
import { CameraManager } from './CameraManager';
import { CharacterManager } from './Characters/CharacterManager';
import { LabelProjector } from './Characters/LabelProjector';
import { Computers } from './Computers';
import { Departments } from './Departments';
import { Desks } from './Desks';
import { Environment } from './Environment';
import { FrameLimiter } from './FrameLimiter';
import { Lighting } from './Lighting';
import { PALETTE } from './materials';
import { OfficeFloor } from './OfficeFloor';
import { Bidu } from './Pet/Bidu';
import { useQuality } from './quality';
import { useOfficeStore } from './stores/officeStore';
import { WallScreens } from './WallScreens';

/** Cena 3D do escritório. Só lê o store; nunca fala com o backend. */
export default function World() {
  const quality = useQuality();
  const [dprCap, setDprCap] = useState(quality.dpr[1]);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  return (
    <Canvas
      key={quality.level}
      className="office-canvas"
      frameloop="demand"
      flat
      shadows={quality.shadows ? { type: THREE.PCFShadowMap } : false}
      dpr={[quality.dpr[0], Math.min(dprCap, quality.dpr[1])]}
      gl={{ antialias: quality.antialias, powerPreference: 'high-performance', alpha: false }}
      onPointerMissed={() => selectAgent(null)}
    >
      <color attach="background" args={[PALETTE.background]} />
      <FrameLimiter fps={quality.fps} />
      <PerformanceMonitor onDecline={() => setDprCap((d) => Math.max(1, d - 0.25))} />
      <AdaptiveDpr pixelated={false} />
      <CameraManager />
      <Lighting shadows={quality.shadows} />
      <Suspense fallback={null}>
        <OfficeFloor />
        <Environment />
        <Desks />
        <Computers />
        <Departments />
        <WallScreens />
      </Suspense>
      <Suspense fallback={null}>
        <CharacterManager />
        <Bidu />
        <LabelProjector />
      </Suspense>
    </Canvas>
  );
}
