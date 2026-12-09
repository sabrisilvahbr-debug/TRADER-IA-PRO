import * as THREE from 'three';

/** Geometrias e materiais compartilhados: uma caixa unitária escalada serve para quase tudo. */

export const BOX = new THREE.BoxGeometry(1, 1, 1);
export const PLANE = new THREE.PlaneGeometry(1, 1);
export const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8);

const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });
const basic = (color: string) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
const glass = (color: string, opacity: number) =>
  new THREE.MeshLambertMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });

export const PALETTE = {
  background: '#0b1220',
  floor: '#273142',
  floorEdge: '#161d2a',
  wall: '#3a4658',
  wallTrim: '#2c3647',
  lightBlue: '#3b82f6',
  graphite: '#2d323a',
  graphiteTop: '#3a4049',
  black: '#121418',
  grey: '#4b5563',
} as const;

export const MAT = {
  floor: lambert(PALETTE.floor),
  floorEdge: lambert(PALETTE.floorEdge),
  wall: lambert(PALETTE.wall),
  wallTrim: lambert(PALETTE.wallTrim),
  lightStrip: basic('#3b82f6'),
  lightStripSoft: basic('#2c5fae'),
  redStrip: basic('#dc4b4b'),
  deskTop: lambert(PALETTE.graphiteTop),
  deskBody: lambert(PALETTE.graphite),
  chairSeat: lambert('#26303f'),
  chairBase: lambert('#1a202a'),
  monitor: lambert(PALETTE.black),
  monitorStand: lambert('#3d434c'),
  keyboard: lambert('#23282f'),
  glass: glass('#8fb8ff', 0.13),
  glassRisk: glass('#ff7a7a', 0.16),
  frame: lambert('#4c586b'),
  frameRisk: lambert('#7a3b42'),
  rack: lambert('#151a23'),
  rackSlot: lambert('#232b38'),
  potWhite: lambert('#d3d9e1'),
  leaf: lambert('#4e8a3a'),
  leafDark: lambert('#3d7130'),
  sofa: lambert('#2a3856'),
  sofaCushion: lambert('#33466d'),
  rug: lambert('#1f2838'),
  mat: lambert('#182032'),
  bed: lambert('#2b3c5a'),
  bedCushion: lambert('#46597e'),
  bowl: lambert('#9aa6b8'),
  water: basic('#5b9cf0'),
  bone: lambert('#e8e2d6'),
  screenFrame: lambert('#10141b'),
  table: lambert('#323946'),
} as const;

const colorCache = new Map<string, THREE.MeshLambertMaterial>();

/** Material Lambert compartilhado por cor (bonecos, BIDU). */
export function lambertOf(color: string): THREE.MeshLambertMaterial {
  let m = colorCache.get(color);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color });
    colorCache.set(color, m);
  }
  return m;
}

const basicCache = new Map<string, THREE.MeshBasicMaterial>();

export function basicOf(color: string): THREE.MeshBasicMaterial {
  let m = basicCache.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    basicCache.set(color, m);
  }
  return m;
}

/** Versão acinzentada de uma cor, para dados desatualizados. */
export function greyed(color: string): string {
  const c = new THREE.Color(color);
  const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  c.setRGB(l * 0.8 + 0.06, l * 0.8 + 0.07, l * 0.8 + 0.09);
  return `#${c.getHexString()}`;
}
