import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { labelAnchors, labelElements } from './labels';

const v = new THREE.Vector3();

/** Projeta os pontos das etiquetas na tela e posiciona os elementos DOM. */
export function LabelProjector() {
  useFrame(({ camera, size }) => {
    for (const [id, el] of labelElements) {
      const anchor = labelAnchors.get(id);
      if (!anchor) {
        el.style.visibility = 'hidden';
        continue;
      }
      v.set(anchor.x, anchor.y, anchor.z).project(camera);
      const visible = v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2;
      el.style.visibility = visible ? 'visible' : 'hidden';
      if (!visible) continue;
      const x = (v.x * 0.5 + 0.5) * size.width;
      const y = (-v.y * 0.5 + 0.5) * size.height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      // mais perto da câmera fica por cima
      el.style.zIndex = String(Math.round((1 - v.z) * 1000));
    }
  });
  return null;
}
