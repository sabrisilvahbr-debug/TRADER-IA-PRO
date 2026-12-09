import type { AgentState } from '../realtime/contract';

/**
 * Curvas de animação dos bonecos. Tudo lento e econômico: só rotações de
 * ombros, quadris e cabeça. Ângulos em radianos; braço em −π/2 aponta para frente.
 */

export interface Pose {
  armL: number;
  armR: number;
  /** Abertura lateral dos braços (rotação em z). */
  spread: number;
  headYaw: number;
  headPitch: number;
  /** Elevação extra do corpo (pulinho). */
  lift: number;
  /** Inclinação do tronco para trás (sofá). */
  lean: number;
}

export const NEUTRAL: Pose = { armL: 0, armR: 0, spread: 0, headYaw: 0, headPitch: 0, lift: 0, lean: 0 };

interface Typing {
  hz: number;
  amp: number;
}

const TYPING: Partial<Record<AgentState, Typing>> = {
  ANALYZING: { hz: 1.6, amp: 0.05 },
  SIMULATING: { hz: 1.3, amp: 0.045 },
  WORKING: { hz: 2.0, amp: 0.055 },
  EXECUTING: { hz: 2.4, amp: 0.06 },
};

/** Pose sentado à mesa conforme o estado. `stale` = dados desatualizados: fica parado. */
export function deskPose(state: AgentState, t: number, stale: boolean): Pose {
  // suspenso ou indo descansar: para de trabalhar na hora
  if (state === 'SUSPENDED' || state === 'RESTING') return { ...NEUTRAL, armL: -0.55, armR: -0.55, headPitch: 0.22 };
  if (stale) return { ...NEUTRAL, armL: -0.95, armR: -0.95, headPitch: 0.12 };
  const typing = TYPING[state];
  if (typing) {
    const w = t * typing.hz * Math.PI * 2;
    const look =
      state === 'ANALYZING'
        ? { headYaw: Math.sin(t * 0.35) * 0.14, headPitch: 0.06 + Math.sin(t * 0.6) * 0.04 }
        : { headYaw: Math.sin(t * 0.22) * 0.07, headPitch: 0.08 };
    return { ...NEUTRAL, armL: -1.15 + Math.sin(w) * typing.amp, armR: -1.15 + Math.sin(w + Math.PI) * typing.amp, ...look };
  }
  if (state === 'WAITING') {
    return { ...NEUTRAL, armL: -0.7, armR: -0.7, spread: 0.12, headYaw: Math.sin(t * 0.18) * 0.12, headPitch: -0.04 + Math.sin(t * 0.5) * 0.02 };
  }
  // IDLE: mãos sobre a mesa, olhando em volta devagar
  return { ...NEUTRAL, armL: -1.0, armR: -1.0, headYaw: Math.sin(t * 0.28) * 0.35, headPitch: Math.sin(t * 0.13) * 0.05 };
}

/** Pose no sofá: descansando ou suspenso (cabeça baixa). */
export function restPose(state: AgentState, t: number): Pose {
  const breathe = Math.sin(t * 1.2) * 0.02;
  if (state === 'SUSPENDED') return { ...NEUTRAL, armL: -0.45, armR: -0.45, headPitch: 0.32 + breathe, lean: 0.05 };
  return { ...NEUTRAL, armL: -0.35, armR: -0.35, spread: 0.08, headYaw: Math.sin(t * 0.15) * 0.2, headPitch: -0.05 + breathe, lean: 0.16 };
}

/** Em pé parado. */
export function standPose(t: number): Pose {
  return { ...NEUTRAL, armL: 0.04, armR: -0.04, headYaw: Math.sin(t * 0.2) * 0.15 };
}

/** Caminhada lenta: `phase` avança com a distância percorrida. */
export function walkPose(phase: number): Pose & { legs: number } {
  const s = Math.sin(phase);
  return { ...NEUTRAL, armL: s * 0.45, armR: -s * 0.45, headPitch: 0.02, legs: s * 0.5 };
}

/** Pose da pequena comemoração: braços para cima e um pulinho. */
export function celebratePose(elapsed: number, seated: boolean): Pose {
  const wave = Math.sin(elapsed * 9) * 0.12;
  return {
    ...NEUTRAL,
    armL: -2.75 + wave,
    armR: -2.75 - wave,
    spread: 0.25,
    headPitch: -0.15,
    lift: (seated ? 0.05 : 0.09) * Math.abs(Math.sin(elapsed * 6)),
  };
}

/** Peso da comemoração ao longo do tempo (entra e sai suavemente). */
export function celebrateWeight(elapsed: number): number {
  if (elapsed < 0 || elapsed > CELEBRATE_SECONDS) return 0;
  return Math.min(1, elapsed / 0.25) * Math.min(1, (CELEBRATE_SECONDS - elapsed) / 0.3);
}

export const CELEBRATE_SECONDS = 1.8;

export function blend(a: Pose, b: Pose, k: number): Pose {
  const m = (x: number, y: number) => x + (y - x) * k;
  return {
    armL: m(a.armL, b.armL),
    armR: m(a.armR, b.armR),
    spread: m(a.spread, b.spread),
    headYaw: m(a.headYaw, b.headYaw),
    headPitch: m(a.headPitch, b.headPitch),
    lift: m(a.lift, b.lift),
    lean: m(a.lean, b.lean),
  };
}

/** Interpola ângulos pelo menor caminho. */
export function lerpAngle(a: number, b: number, k: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}
