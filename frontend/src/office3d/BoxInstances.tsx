import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { BOX } from './materials';

export interface BoxItem {
  /** Centro da caixa. */
  p: [number, number, number];
  /** Tamanho da caixa. */
  s: [number, number, number];
  /** Rotação em torno de y. */
  r?: number;
}

const tmp = new THREE.Object3D();

/** Várias caixas iguais num único draw call. */
export function BoxInstances({
  items,
  material,
  castShadow = false,
  receiveShadow = false,
}: {
  items: BoxItem[];
  material: THREE.Material;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    items.forEach((it, i) => {
      tmp.position.set(...it.p);
      tmp.rotation.set(0, it.r ?? 0, 0);
      tmp.scale.set(...it.s);
      tmp.updateMatrix();
      mesh.setMatrixAt(i, tmp.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);

  if (!items.length) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[BOX, material, items.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled={false}
    />
  );
}
