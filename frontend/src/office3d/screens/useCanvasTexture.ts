import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, type DependencyList } from 'react';
import * as THREE from 'three';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

function createTexture(w: number, h: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  return tex;
}

/** Textura de canvas redesenhada quando `deps` mudam. */
export function useCanvasTexture(w: number, h: number, draw: Draw, deps: DependencyList): THREE.CanvasTexture {
  const invalidate = useThree((s) => s.invalidate);
  const tex = useMemo(() => createTexture(w, h), [w, h]);
  useLayoutEffect(() => {
    const ctx = (tex.image as HTMLCanvasElement).getContext('2d');
    if (!ctx) return;
    draw(ctx, w, h);
    tex.needsUpdate = true;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex, ...deps]);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

const staticCache = new Map<string, THREE.CanvasTexture>();

/** Textura estática compartilhada (placas, tela dos monitores, logo do piso). */
export function staticCanvasTexture(key: string, w: number, h: number, draw: Draw): THREE.CanvasTexture {
  let tex = staticCache.get(key);
  if (!tex) {
    tex = createTexture(w, h);
    const ctx = (tex.image as HTMLCanvasElement).getContext('2d');
    if (ctx) draw(ctx, w, h);
    tex.needsUpdate = true;
    staticCache.set(key, tex);
  }
  return tex;
}
