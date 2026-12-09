import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { FLOOR } from './layout';
import { useOfficeStore } from './stores/officeStore';

/**
 * Duas câmeras:
 * - isométrica (padrão): ortográfica, escritório inteiro visível, rotação e zoom limitados;
 * - livre: perspectiva, gira, aproxima e anda pelo escritório (WASD / setas, toque).
 */

const ISO_AZIMUTH = 0.62;
const ISO_POLAR = 0.98;
const ISO_TARGET = new THREE.Vector3(-0.7, 0.4, -1.25);
const FREE_POS = new THREE.Vector3(7.5, 6.2, 9.5);
const FREE_TARGET = new THREE.Vector3(-0.5, 0.8, -1);

const BOUNDS = { minX: FLOOR.minX + 0.5, maxX: FLOOR.maxX - 0.5, minZ: FLOOR.minZ + 0.5, maxZ: FLOOR.maxZ - 0.3 };

function isoPosition(target: THREE.Vector3): THREE.Vector3 {
  const r = 40;
  return new THREE.Vector3(
    target.x + r * Math.sin(ISO_POLAR) * Math.sin(ISO_AZIMUTH),
    target.y + r * Math.cos(ISO_POLAR),
    target.z + r * Math.sin(ISO_POLAR) * Math.cos(ISO_AZIMUTH),
  );
}

/** Zoom ortográfico que enquadra o piso todo na área útil da tela. */
function fitZoom(width: number, height: number): number {
  // celular em pé: corta só as pontas vazias do piso para o escritório não ficar minúsculo
  if (width < 640) return Math.max(14, width / 18.5);
  if (height > width) return Math.max(14, width / 20.5);
  const usableH = Math.max(240, height - 110);
  return Math.max(14, Math.min(width / 23.5, usableH / 13.2));
}

function clampTarget(controls: OrbitControlsImpl, camera: THREE.Camera) {
  const t = controls.target;
  const cx = THREE.MathUtils.clamp(t.x, BOUNDS.minX, BOUNDS.maxX);
  const cz = THREE.MathUtils.clamp(t.z, BOUNDS.minZ, BOUNDS.maxZ);
  const dx = cx - t.x;
  const dz = cz - t.z;
  if (dx || dz) {
    t.x = cx;
    t.z = cz;
    camera.position.x += dx;
    camera.position.z += dz;
  }
}

export function CameraManager() {
  const mode = useOfficeStore((s) => s.cameraMode);
  const focus = useOfficeStore((s) => s.focus);
  const command = useOfficeStore((s) => s.cameraCommand);
  const size = useThree((s) => s.size);
  const controls = useRef<OrbitControlsImpl>(null);
  const keys = useRef(new Set<string>());
  const focusAnim = useRef<{ to: THREE.Vector3; t: number } | null>(null);
  const baseZoom = useMemo(() => fitZoom(size.width, size.height), [size.width, size.height]);
  const isoPos = useMemo(() => isoPosition(ISO_TARGET), []);

  // teclado só no modo livre
  useEffect(() => {
    if (mode !== 'free') return;
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
      keys.current.add(e.key.toLowerCase());
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const blur = () => keys.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      keys.current.clear();
    };
  }, [mode]);

  // focar um agente; no celular ele fica na parte de cima, acima do painel do perfil
  useEffect(() => {
    if (!focus) return;
    const to = new THREE.Vector3(focus.x, mode === 'iso' ? 0.4 : 0.9, focus.z);
    const cam = controls.current?.object;
    if (cam instanceof THREE.OrthographicCamera && size.width < 640) {
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      to.sub(up.multiplyScalar((size.height * 0.24) / cam.zoom));
    }
    focusAnim.current = { to, t: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, mode]);

  // comandos dos botões
  useEffect(() => {
    const c = controls.current;
    if (!command || !c) return;
    const cam = c.object as THREE.Camera;
    if (command.kind === 'reset') {
      focusAnim.current = null;
      if (cam instanceof THREE.OrthographicCamera) {
        c.target.copy(ISO_TARGET);
        cam.position.copy(isoPos);
        cam.zoom = baseZoom;
        cam.updateProjectionMatrix();
      } else {
        c.target.copy(FREE_TARGET);
        cam.position.copy(FREE_POS);
      }
    } else {
      const factor = command.kind === 'zoomIn' ? 1.25 : 0.8;
      if (cam instanceof THREE.OrthographicCamera) {
        cam.zoom = THREE.MathUtils.clamp(cam.zoom * factor, c.minZoom, c.maxZoom);
        cam.updateProjectionMatrix();
      } else {
        const offset = cam.position.clone().sub(c.target);
        const len = THREE.MathUtils.clamp(offset.length() / factor, c.minDistance, c.maxDistance);
        cam.position.copy(c.target).add(offset.setLength(len));
      }
    }
    c.update();
  }, [command, isoPos, baseZoom]);

  useFrame((_, rawDt) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(rawDt, 0.1);
    const cam = c.object as THREE.Camera;

    // animação de foco: move alvo e câmera juntos
    const f = focusAnim.current;
    if (f) {
      f.t += dt;
      const k = 1 - Math.exp(-dt * 5);
      const delta = f.to.clone().sub(c.target).multiplyScalar(k);
      c.target.add(delta);
      cam.position.add(delta);
      if (mode === 'free') {
        const offset = cam.position.clone().sub(c.target);
        if (offset.length() > 7) cam.position.copy(c.target).add(offset.setLength(THREE.MathUtils.lerp(offset.length(), 7, k)));
      }
      if (f.t > 1.6 || c.target.distanceTo(f.to) < 0.01) focusAnim.current = null;
    }

    // WASD / setas no modo livre
    if (mode === 'free' && keys.current.size) {
      const k = keys.current;
      const fwd = new THREE.Vector3().subVectors(c.target, cam.position).setY(0).normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const move = new THREE.Vector3();
      if (k.has('w') || k.has('arrowup')) move.add(fwd);
      if (k.has('s') || k.has('arrowdown')) move.sub(fwd);
      if (k.has('d') || k.has('arrowright')) move.add(right);
      if (k.has('a') || k.has('arrowleft')) move.sub(right);
      if (move.lengthSq()) {
        move.normalize().multiplyScalar(4 * dt);
        c.target.add(move);
        cam.position.add(move);
      }
    }

    clampTarget(c, cam);
    c.update();
  });

  if (mode === 'iso') {
    return (
      <>
        <OrthographicCamera key="iso" makeDefault position={isoPos} zoom={baseZoom} near={0.1} far={200} />
        <OrbitControls
          key="iso-controls"
          ref={controls}
          makeDefault
          target={ISO_TARGET}
          enableDamping
          dampingFactor={0.1}
          minAzimuthAngle={ISO_AZIMUTH - 0.55}
          maxAzimuthAngle={ISO_AZIMUTH + 0.55}
          minPolarAngle={0.7}
          maxPolarAngle={1.15}
          minZoom={baseZoom * 0.75}
          maxZoom={baseZoom * 3.5}
          zoomSpeed={0.8}
          rotateSpeed={0.5}
          screenSpacePanning={false}
        />
      </>
    );
  }

  return (
    <>
      <PerspectiveCamera key="free" makeDefault position={FREE_POS} fov={50} near={0.1} far={120} />
      <OrbitControls
        key="free-controls"
        ref={controls}
        makeDefault
        target={FREE_TARGET}
        enableDamping
        dampingFactor={0.1}
        minDistance={1.8}
        maxDistance={26}
        maxPolarAngle={1.45}
        rotateSpeed={0.6}
        screenSpacePanning={false}
      />
    </>
  );
}
