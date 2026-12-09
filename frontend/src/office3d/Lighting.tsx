import { useLayoutEffect, useRef } from 'react';
import type * as THREE from 'three';

/** Uma luz hemisférica e uma direcional. Sem luzes pontuais: as faixas azuis são materiais básicos. */
export function Lighting({ shadows }: { shadows: boolean }) {
  const sun = useRef<THREE.DirectionalLight>(null);

  useLayoutEffect(() => {
    const light = sun.current;
    if (!light) return;
    const cam = light.shadow.camera;
    cam.left = -12;
    cam.right = 12;
    cam.top = 10;
    cam.bottom = -10;
    cam.near = 1;
    cam.far = 40;
    cam.updateProjectionMatrix();
    light.target.position.set(0, 0, 0);
    light.target.updateMatrixWorld();
  }, []);

  return (
    <>
      <hemisphereLight args={['#c8d6ff', '#1b2333', 1.55]} />
      <ambientLight intensity={0.25} color="#8aa0c8" />
      <directionalLight
        ref={sun}
        position={[7, 14, 8]}
        intensity={1.7}
        color="#f2f5ff"
        castShadow={shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0006}
        shadow-normalBias={0.02}
      />
    </>
  );
}
