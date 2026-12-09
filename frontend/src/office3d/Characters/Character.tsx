import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { anchorById, SEAT_HEIGHT, type Anchor, type Vec2 } from '../layout';
import { STATE_COLOR } from '../labels';
import { basicOf, BOX, greyed, lambertOf } from '../materials';
import { buildRoute } from '../nav';
import { isAway, useOfficeStore } from '../stores/officeStore';
import { EYES, PANTS, SHOES, appearanceFor } from './appearance';
import {
  blend,
  celebratePose,
  celebrateWeight,
  deskPose,
  lerpAngle,
  restPose,
  standPose,
  walkPose,
  type Pose,
} from './CharacterAnimations';
import { labelAnchors, setLabelAnchor } from './labels';
import { agentPositions } from './positions';

const LEG = 0.5;
const TORSO = 0.56;
const HEAD = 0.42;
const WALK_SPEED = 0.95;
const SIT_SECONDS = 0.55;
const REACT_SECONDS = 0.7;

type Phase = 'settled' | 'react' | 'standing' | 'walking' | 'turning' | 'sitting';

interface Controller {
  anchor: Anchor | null;
  dest: Anchor | null;
  x: number;
  z: number;
  yaw: number;
  /** 0 em pé, 1 sentado. */
  sit: number;
  phase: Phase;
  timer: number;
  route: Vec2[];
  seg: number;
  walkPhase: number;
  celebrateNonce: number;
  celebrateStart: number;
}

function Part({ color, p, s }: { color: string; p: [number, number, number]; s: [number, number, number] }) {
  return <mesh geometry={BOX} material={lambertOf(color)} position={p} scale={s} castShadow />;
}

function CharacterImpl({ id }: { id: string }) {
  const agent = useOfficeStore((s) => s.agents[id]);
  const workId = useOfficeStore((s) => s.seatMap[id]);
  const restId = useOfficeStore((s) => s.restMap[id]);
  const stale = useOfficeStore((s) => s.stale || s.connection !== 'online');
  const selected = useOfficeStore((s) => s.selectedAgentId === id);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const requestFocus = useOfficeStore((s) => s.requestFocus);

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const marker = useRef<THREE.Mesh>(null);

  const ctl = useRef<Controller>({
    anchor: null,
    dest: null,
    x: 0,
    z: 0,
    yaw: 0,
    sit: 0,
    phase: 'settled',
    timer: 0,
    route: [],
    seg: 0,
    walkPhase: 0,
    celebrateNonce: agent?.celebrateNonce ?? 0,
    celebrateStart: -10,
  });

  const department = agent?.department ?? 'TRADING';
  const look = useMemo(() => appearanceFor(id, department), [id, department]);
  const tint = (c: string) => (stale ? greyed(c) : c);

  const state = agent?.state ?? 'IDLE';
  const targetId = isAway(state) ? (restId ?? workId) : workId;
  const latest = useRef({ targetId, state, stale, celebrateNonce: agent?.celebrateNonce ?? 0 });
  latest.current = { targetId, state, stale, celebrateNonce: agent?.celebrateNonce ?? 0 };

  useFrame(({ clock }, rawDt) => {
    const c = ctl.current;
    const L = latest.current;
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime + look.phase;
    const target = L.targetId ? anchorById(L.targetId) : undefined;
    if (!target || !root.current || !body.current) return;

    // primeira vez: aparece direto no lugar
    if (!c.anchor) {
      c.anchor = target;
      [c.x, c.z] = target.pos;
      c.yaw = target.yaw;
      c.sit = target.pose === 'stand' ? 0 : 1;
    }

    const startWalk = (to: Anchor) => {
      c.route = buildRoute(c.anchor!, to);
      c.dest = to;
      c.seg = 1;
      c.phase = 'walking';
    };

    if (c.phase === 'settled' && c.anchor.id !== target.id) {
      c.phase = 'react';
      c.timer = REACT_SECONDS;
    } else if (c.phase === 'react' && c.anchor.id === target.id) {
      c.phase = 'settled';
    }

    switch (c.phase) {
      case 'react':
        c.timer -= dt;
        if (c.timer <= 0) {
          if (c.sit > 0) c.phase = 'standing';
          else startWalk(target);
        }
        break;
      case 'standing':
        c.sit = Math.max(0, c.sit - dt / SIT_SECONDS);
        if (c.sit === 0) startWalk(target);
        break;
      case 'walking': {
        let budget = WALK_SPEED * dt;
        while (budget > 0 && c.seg < c.route.length) {
          const [px, pz] = c.route[c.seg]!;
          const dx = px - c.x;
          const dz = pz - c.z;
          const d = Math.hypot(dx, dz);
          if (d > 1e-4) c.yaw = lerpAngle(c.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 10));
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
        c.walkPhase += WALK_SPEED * dt * 6.5;
        if (c.seg >= c.route.length) {
          c.anchor = c.dest!;
          if (c.anchor.id !== target.id) startWalk(target);
          else c.phase = 'turning';
        }
        break;
      }
      case 'turning':
        c.yaw = lerpAngle(c.yaw, c.anchor.yaw, 1 - Math.exp(-dt * 7));
        if (Math.abs(lerpAngle(c.yaw, c.anchor.yaw, 1) - c.yaw) < 0.03) {
          c.yaw = c.anchor.yaw;
          c.phase = c.anchor.pose === 'stand' ? 'settled' : 'sitting';
        }
        break;
      case 'sitting':
        c.sit = Math.min(1, c.sit + dt / SIT_SECONDS);
        if (c.sit === 1) c.phase = 'settled';
        break;
      default:
        break;
    }

    // comemoração quando o backend avisa que a meta foi atingida
    if (L.celebrateNonce !== c.celebrateNonce) {
      c.celebrateNonce = L.celebrateNonce;
      c.celebrateStart = clock.elapsedTime;
    }

    // ---- pose
    const walking = c.phase === 'walking';
    const onSofa = c.anchor.pose === 'sofa' && !walking;
    let pose: Pose;
    let legSwing = 0;
    if (walking) {
      const w = walkPose(c.walkPhase);
      pose = w;
      legSwing = w.legs;
    } else {
      const seated = onSofa ? restPose(L.state, t) : deskPose(L.state, t, L.stale);
      pose = blend(standPose(t), seated, c.sit);
    }
    const ce = clock.elapsedTime - c.celebrateStart;
    const cw = celebrateWeight(ce);
    if (cw > 0 && !walking) pose = blend(pose, celebratePose(ce, c.sit > 0.5), cw);

    const seatHip = onSofa ? 0.5 : SEAT_HEIGHT + 0.02;
    root.current.position.set(c.x, 0, c.z);
    root.current.rotation.y = c.yaw;
    body.current.position.y = LEG + (seatHip - LEG) * c.sit + pose.lift;
    body.current.rotation.x = -pose.lean;
    const legAngle = -Math.PI / 2 * c.sit;
    if (legL.current && legR.current) {
      legL.current.rotation.x = legAngle + legSwing;
      legR.current.rotation.x = legAngle - legSwing;
    }
    if (armL.current && armR.current) {
      armL.current.rotation.set(pose.armL, 0, pose.spread);
      armR.current.rotation.set(pose.armR, 0, -pose.spread);
    }
    head.current?.rotation.set(pose.headPitch, pose.headYaw, 0);
    if (marker.current) {
      const active = !L.stale && !isAway(L.state) && L.state !== 'IDLE';
      marker.current.position.y = TORSO + HEAD + 0.3 + (active ? Math.sin(t * 2) * 0.025 : 0);
      marker.current.rotation.y = active ? t * 0.8 : Math.PI / 4;
    }
    agentPositions.set(id, { x: c.x, z: c.z });
    setLabelAnchor(id, c.x, body.current.position.y + TORSO + HEAD + 0.42, c.z);
  });

  useEffect(() => () => void labelAnchors.delete(id), [id]);

  if (!agent || !targetId) return null;

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    e.stopPropagation();
    selectAgent(id);
    const p = agentPositions.get(id);
    if (p) requestFocus(p.x, p.z);
  };

  const shirt = tint(look.shirt);
  const skin = tint(look.skin);
  const hair = tint(look.hair);
  const stateColor = stale ? '#64748b' : STATE_COLOR[agent.state];

  return (
    <group
      ref={root}
      onClick={onClick}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        document.body.style.cursor = '';
      }}
    >
      {selected && (
        <group position={[0, 0.02, 0]}>
          {[
            [0, 0.42, 0.88, 0.04],
            [0, -0.42, 0.88, 0.04],
            [0.42, 0, 0.04, 0.88],
            [-0.42, 0, 0.04, 0.88],
          ].map(([x, z, w, d], i) => (
            <mesh key={i} geometry={BOX} material={basicOf('#60a5fa')} position={[x!, 0, z!]} scale={[w!, 0.01, d!]} />
          ))}
        </group>
      )}

      <group ref={body}>
        {/* pernas (pivô no quadril) */}
        <group ref={legL} position={[0.11, 0, 0]}>
          <Part color={tint(PANTS)} p={[0, -LEG / 2 + 0.03, 0]} s={[0.18, LEG - 0.06, 0.2]} />
          <Part color={SHOES} p={[0, -LEG + 0.03, 0.03]} s={[0.19, 0.06, 0.25]} />
        </group>
        <group ref={legR} position={[-0.11, 0, 0]}>
          <Part color={tint(PANTS)} p={[0, -LEG / 2 + 0.03, 0]} s={[0.18, LEG - 0.06, 0.2]} />
          <Part color={SHOES} p={[0, -LEG + 0.03, 0.03]} s={[0.19, 0.06, 0.25]} />
        </group>

        {/* tronco */}
        <Part color={shirt} p={[0, TORSO / 2, 0]} s={[0.46, TORSO, 0.27]} />

        {/* braços (pivô no ombro) */}
        <group ref={armL} position={[0.3, TORSO - 0.06, 0]}>
          <Part color={shirt} p={[0, -0.18, 0]} s={[0.13, 0.38, 0.15]} />
          <Part color={skin} p={[0, -0.43, 0]} s={[0.12, 0.13, 0.13]} />
        </group>
        <group ref={armR} position={[-0.3, TORSO - 0.06, 0]}>
          <Part color={shirt} p={[0, -0.18, 0]} s={[0.13, 0.38, 0.15]} />
          <Part color={skin} p={[0, -0.43, 0]} s={[0.12, 0.13, 0.13]} />
        </group>

        {/* cabeça (pivô no pescoço) */}
        <group ref={head} position={[0, TORSO, 0]}>
          <Part color={skin} p={[0, HEAD / 2 + 0.01, 0]} s={[HEAD, HEAD, HEAD]} />
          <Part color={hair} p={[0, HEAD + 0.04, -0.01]} s={[HEAD + 0.03, 0.1, HEAD + 0.03]} />
          <Part color={hair} p={[0, HEAD / 2 + 0.08, -HEAD / 2 - 0.01]} s={[HEAD + 0.03, 0.32, 0.05]} />
          <mesh geometry={BOX} material={lambertOf(EYES)} position={[0.09, 0.24, HEAD / 2 + 0.005]} scale={[0.06, 0.075, 0.02]} />
          <mesh geometry={BOX} material={lambertOf(EYES)} position={[-0.09, 0.24, HEAD / 2 + 0.005]} scale={[0.06, 0.075, 0.02]} />
          {look.accessory === 'glasses' && (
            <>
              <mesh geometry={BOX} material={lambertOf('#0d0f12')} position={[0, 0.27, HEAD / 2 + 0.02]} scale={[0.36, 0.03, 0.02]} />
              <mesh geometry={BOX} material={lambertOf('#0d0f12')} position={[0.09, 0.235, HEAD / 2 + 0.02]} scale={[0.12, 0.1, 0.015]} />
              <mesh geometry={BOX} material={lambertOf('#0d0f12')} position={[-0.09, 0.235, HEAD / 2 + 0.02]} scale={[0.12, 0.1, 0.015]} />
            </>
          )}
          {look.accessory === 'headset' && (
            <>
              <mesh geometry={BOX} material={lambertOf('#1a1d23')} position={[0, HEAD + 0.1, 0]} scale={[HEAD + 0.08, 0.05, 0.08]} />
              <mesh geometry={BOX} material={lambertOf('#1a1d23')} position={[HEAD / 2 + 0.03, 0.22, 0]} scale={[0.06, 0.15, 0.13]} />
              <mesh geometry={BOX} material={lambertOf('#1a1d23')} position={[-HEAD / 2 - 0.03, 0.22, 0]} scale={[0.06, 0.15, 0.13]} />
            </>
          )}
        </group>

        {/* indicador de atividade */}
        <mesh ref={marker} geometry={BOX} material={basicOf(stateColor)} position={[0, TORSO + HEAD + 0.3, 0]} scale={[0.1, 0.1, 0.1]} rotation={[0, Math.PI / 4, Math.PI / 4]} />

      </group>
    </group>
  );
}

export const Character = memo(CharacterImpl);
