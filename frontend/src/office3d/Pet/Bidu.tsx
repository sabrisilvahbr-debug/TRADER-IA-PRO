import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
import { labelElements, setLabelAnchor } from '../Characters/labels';
import { agentPositions } from '../Characters/positions';
import { lerpAngle } from '../Characters/CharacterAnimations';
import { BIDU_BED, BIDU_SPOTS, type Anchor, type Vec2 } from '../layout';
import { BOX, lambertOf } from '../materials';
import { buildRoute } from '../nav';
import { useOfficeStore } from '../stores/officeStore';
import {
  activityPose,
  BARK_SECONDS,
  barkPose,
  celebratePose,
  DOG_CELEBRATE_SECONDS,
  lerpPose,
  walkPose,
  type DogActivity,
  type DogPose,
} from './BiduAnimations';

/**
 * BIDU, o mascote. Só reage ao que o sistema avisa (latido em limite de risco,
 * festa em meta atingida). Não decide nada sobre operações.
 */

const GOLD = '#d9a44c';
const GOLD_DARK = '#b7822f';
const GOLD_LIGHT = '#eac27a';
const SPEED = 1.15;

interface DogCtl {
  anchor: Anchor;
  x: number;
  z: number;
  yaw: number;
  walking: boolean;
  route: Vec2[];
  seg: number;
  dest: Anchor;
  walkPhase: number;
  activity: DogActivity;
  until: number;
  pose: DogPose;
  reaction: { kind: 'bark' | 'celebrate'; start: number; agentId: string | null } | null;
  nonce: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)]!;

function arrivalActivity(id: string): [DogActivity, number] {
  if (id === 'bidu-bed') return Math.random() < 0.5 ? ['lie', rand(14, 24)] : ['sleep', rand(18, 30)];
  if (id === 'bidu-toy') return ['play', rand(5, 8)];
  if (id === 'bidu-bowl') return ['drink', rand(3, 5)];
  return Math.random() < 0.7 ? ['sit', rand(7, 12)] : ['stand', rand(3, 5)];
}

export function Bidu() {
  const online = useOfficeStore((s) => s.connection === 'online' && s.hasData);
  const signal = useOfficeStore((s) => s.bidu);

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  const legs = [useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const eyes = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)];
  const tongue = useRef<THREE.Mesh>(null);

  const ctl = useRef<DogCtl>({
    anchor: BIDU_BED,
    x: BIDU_BED.pos[0],
    z: BIDU_BED.pos[1],
    yaw: BIDU_BED.yaw,
    walking: false,
    route: [],
    seg: 0,
    dest: BIDU_BED,
    walkPhase: 0,
    activity: 'sleep',
    until: 0,
    pose: activityPose('sleep', 0),
    reaction: null,
    nonce: signal?.nonce ?? 0,
  });

  const latest = useRef({ online, signal });
  latest.current = { online, signal };

  useFrame(({ clock }, rawDt) => {
    const c = ctl.current;
    const { online: on, signal: sig } = latest.current;
    const dt = Math.min(rawDt, 0.1);
    const now = clock.elapsedTime;

    const goTo = (to: Anchor) => {
      if (to.id === c.anchor.id && !c.walking) return;
      c.route = buildRoute(c.anchor, to);
      c.seg = 1;
      c.dest = to;
      c.walking = true;
    };

    // sinais do sistema (só quando há dados reais chegando)
    if (sig && sig.nonce !== c.nonce) {
      c.nonce = sig.nonce;
      if (on) c.reaction = { kind: sig.kind, start: now, agentId: sig.agentId };
    }
    const reacting = c.reaction && now - c.reaction.start < (c.reaction.kind === 'bark' ? BARK_SECONDS : DOG_CELEBRATE_SECONDS);
    if (!reacting) c.reaction = null;

    // rotina
    if (!on) {
      if (c.anchor.id !== BIDU_BED.id || c.walking) {
        if (!c.walking) goTo(BIDU_BED);
      } else {
        c.activity = 'sleep';
        c.until = Infinity;
      }
    } else if (!c.walking && !reacting && now > c.until) {
      if (c.anchor.id === BIDU_BED.id && Math.random() < 0.35) {
        [c.activity, c.until] = ['lie', now + rand(10, 18)];
      } else {
        const options = BIDU_SPOTS.filter((s) => s.id !== c.anchor.id);
        const goHome = c.anchor.id !== BIDU_BED.id && Math.random() < 0.35;
        goTo(goHome ? BIDU_BED : pick(options));
      }
    }

    // caminhada (pausa durante as reações)
    if (c.walking && !reacting) {
      let budget = SPEED * dt;
      while (budget > 0 && c.seg < c.route.length) {
        const [px, pz] = c.route[c.seg]!;
        const dx = px - c.x;
        const dz = pz - c.z;
        const d = Math.hypot(dx, dz);
        if (d > 1e-4) c.yaw = lerpAngle(c.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 9));
        if (d <= budget) {
          c.x = px;
          c.z = pz;
          budget -= d;
          c.seg += 1;
        } else {
          c.x += (dx / d) * budget;
          c.z += (dz / d) * budget;
          budget = 0;
        }
      }
      c.walkPhase += SPEED * dt * 11;
      if (c.seg >= c.route.length) {
        c.walking = false;
        c.anchor = c.dest;
        const [a, secs] = arrivalActivity(c.anchor.id);
        c.activity = a;
        c.until = now + secs;
      }
    } else if (!c.walking && !reacting && c.anchor.id === BIDU_BED.id) {
      c.yaw = lerpAngle(c.yaw, BIDU_BED.yaw, 1 - Math.exp(-dt * 3));
    }

    // olha para o agente envolvido no latido
    if (reacting && c.reaction?.kind === 'bark' && c.reaction.agentId) {
      const p = agentPositions.get(c.reaction.agentId);
      if (p) c.yaw = lerpAngle(c.yaw, Math.atan2(p.x - c.x, p.z - c.z), 1 - Math.exp(-dt * 8));
    }

    // pose alvo
    let target: DogPose;
    let swing = 0;
    if (reacting && c.reaction) {
      const e = now - c.reaction.start;
      target = c.reaction.kind === 'bark' ? barkPose(e, now) : celebratePose(e, now);
    } else if (c.walking) {
      const w = walkPose(c.walkPhase);
      target = w;
      swing = w.swing;
    } else {
      target = activityPose(c.activity, now);
    }
    c.pose = lerpPose(c.pose, target, 1 - Math.exp(-dt * 7));
    const p = c.pose;

    if (root.current) {
      root.current.position.set(c.x, 0, c.z);
      root.current.rotation.y = c.yaw;
    }
    if (body.current) {
      body.current.position.y = p.bodyY;
      body.current.rotation.x = p.pitch;
    }
    head.current?.rotation.set(p.headPitch, 0, 0);
    if (head.current) head.current.position.y = 0.1 + p.headY;
    tail.current?.rotation.set(-p.tailUp, p.tailYaw, 0);
    const [fl, fr, bl, br] = legs.map((l) => l.current);
    if (fl && fr && bl && br) {
      fl.rotation.x = p.legFront + swing;
      br.rotation.x = p.legBack + swing;
      fr.rotation.x = p.legFront - swing;
      bl.rotation.x = p.legBack - swing;
    }
    for (const e of eyes) if (e.current) e.current.scale.y = 0.045 * Math.max(0.15, p.eyes);
    if (tongue.current) tongue.current.visible = p.tongue > 0.5;
    setLabelAnchor('bidu', c.x + Math.sin(c.yaw) * 0.45, 1.05, c.z + Math.cos(c.yaw) * 0.45);
    const bubble = labelElements.get('bidu')?.firstElementChild as HTMLElement | null | undefined;
    if (bubble) {
      const show = reacting && c.reaction?.kind === 'bark' && now - c.reaction.start < 1.2;
      bubble.style.opacity = show ? '1' : '0';
    }
  });

  const gold = lambertOf(GOLD);
  const dark = lambertOf(GOLD_DARK);
  const light = lambertOf(GOLD_LIGHT);
  const black = lambertOf('#141414');

  return (
    <group ref={root}>
      <group scale={1.4}>
      <group ref={body}>
        <mesh geometry={BOX} material={gold} scale={[0.25, 0.22, 0.52]} castShadow />
        <mesh geometry={BOX} material={light} position={[0, -0.02, 0.24]} scale={[0.2, 0.16, 0.06]} />
        {/* pernas: frente-esq, frente-dir, trás-esq, trás-dir */}
        {(
          [
            [0.08, 0.17],
            [-0.08, 0.17],
            [0.08, -0.18],
            [-0.08, -0.18],
          ] as const
        ).map(([x, z], i) => (
          <group key={i} ref={legs[i]} position={[x, -0.08, z]}>
            <mesh geometry={BOX} material={gold} position={[0, -0.1, 0]} scale={[0.075, 0.2, 0.075]} castShadow />
            <mesh geometry={BOX} material={light} position={[0, -0.19, 0.01]} scale={[0.08, 0.04, 0.09]} />
          </group>
        ))}
        <group ref={tail} position={[0, 0.06, -0.25]}>
          <mesh geometry={BOX} material={gold} position={[0, 0, -0.12]} scale={[0.06, 0.06, 0.24]} />
          <mesh geometry={BOX} material={light} position={[0, -0.01, -0.22]} scale={[0.07, 0.06, 0.08]} />
        </group>
        <group ref={head} position={[0, 0.1, 0.24]}>
          <mesh geometry={BOX} material={gold} position={[0, 0.08, 0.06]} scale={[0.23, 0.22, 0.22]} castShadow />
          <mesh geometry={BOX} material={light} position={[0, 0.03, 0.2]} scale={[0.13, 0.1, 0.12]} />
          <mesh geometry={BOX} material={black} position={[0, 0.07, 0.265]} scale={[0.05, 0.04, 0.025]} />
          <mesh ref={eyes[0]} geometry={BOX} material={black} position={[0.055, 0.13, 0.172]} scale={[0.04, 0.045, 0.02]} />
          <mesh ref={eyes[1]} geometry={BOX} material={black} position={[-0.055, 0.13, 0.172]} scale={[0.04, 0.045, 0.02]} />
          <mesh geometry={BOX} material={dark} position={[0.13, 0.08, 0.04]} scale={[0.05, 0.14, 0.1]} />
          <mesh geometry={BOX} material={dark} position={[-0.13, 0.08, 0.04]} scale={[0.05, 0.14, 0.1]} />
          <mesh ref={tongue} geometry={BOX} material={lambertOf('#e86f86')} position={[0, -0.025, 0.215]} scale={[0.05, 0.012, 0.06]} />
        </group>
      </group>
      </group>
    </group>
  );
}
