/**
 * Poses do BIDU (golden retriever de caixas). O corpo olha para +z.
 * Ângulos em radianos. Pernas: 0 = para baixo, negativo = para frente.
 */

export interface DogPose {
  bodyY: number;
  /** Negativo levanta a frente (sentado), positivo abaixa (brincando). */
  pitch: number;
  legFront: number;
  legBack: number;
  headPitch: number;
  headY: number;
  tailUp: number;
  tailYaw: number;
  /** 1 = olhos abertos, 0 = fechados. */
  eyes: number;
  tongue: number;
}

export type DogActivity = 'stand' | 'sit' | 'lie' | 'sleep' | 'play' | 'drink';

const STAND: DogPose = { bodyY: 0.3, pitch: 0, legFront: 0, legBack: 0, headPitch: 0, headY: 0, tailUp: 0.7, tailYaw: 0, eyes: 1, tongue: 0 };

export function activityPose(a: DogActivity, t: number): DogPose {
  switch (a) {
    case 'sit':
      return { ...STAND, bodyY: 0.25, pitch: -0.55, legFront: 0.55, legBack: -1.0, headPitch: 0.45, tailUp: -0.2, tailYaw: Math.sin(t * 2.2) * 0.15, tongue: 1 };
    case 'lie':
      return { ...STAND, bodyY: 0.13, legFront: -1.45, legBack: 1.35, headPitch: 0.05, headY: -0.02, tailUp: -0.1, tailYaw: Math.sin(t * 0.8) * 0.1 };
    case 'sleep': {
      const breathe = Math.sin(t * 1.3) * 0.006;
      return { ...STAND, bodyY: 0.12 + breathe, legFront: -1.45, legBack: 1.35, headPitch: 0.5, headY: -0.05, tailUp: -0.15, eyes: 0 };
    }
    case 'play':
      return { ...STAND, bodyY: 0.24, pitch: 0.35, legFront: -0.95, legBack: -0.35, headPitch: -0.45, tailUp: 0.9, tailYaw: Math.sin(t * 13) * 0.55, tongue: 1 };
    case 'drink':
      return { ...STAND, pitch: 0.12, legFront: -0.12, legBack: -0.12, headPitch: 0.85, headY: -0.04, tailYaw: Math.sin(t * 3) * 0.2 };
    default:
      return { ...STAND, headPitch: Math.sin(t * 0.4) * 0.08, tailYaw: Math.sin(t * 2.5) * 0.2 };
  }
}

/** Caminhada: pernas em diagonal, cabeça balança de leve. */
export function walkPose(phase: number): DogPose & { swing: number } {
  const s = Math.sin(phase);
  return { ...STAND, headPitch: 0.05 + Math.sin(phase * 2) * 0.04, tailYaw: Math.sin(phase * 0.5) * 0.3, swing: s * 0.5, tongue: 1 };
}

/** Latido: cabeça sobe rápido duas vezes no primeiro meio segundo. */
export function barkPose(elapsed: number, t: number): DogPose {
  const jerk = elapsed < 0.6 ? Math.abs(Math.sin(elapsed * Math.PI * 3.3)) : 0;
  return { ...STAND, headPitch: -0.35 * jerk, bodyY: 0.3 + jerk * 0.02, tailUp: 0.9, tailYaw: Math.sin(t * 9) * 0.25, tongue: 0 };
}

/** Comemoração: rabo abanando rápido e pulinhos. */
export function celebratePose(elapsed: number, t: number): DogPose {
  return { ...STAND, bodyY: 0.3 + Math.abs(Math.sin(elapsed * 6)) * 0.07, headPitch: -0.25, tailUp: 0.95, tailYaw: Math.sin(t * 15) * 0.6, tongue: 1 };
}

export function lerpPose(a: DogPose, b: DogPose, k: number): DogPose {
  const out = { ...a };
  for (const key of Object.keys(b) as (keyof DogPose)[]) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

export const BARK_SECONDS = 1.4;
export const DOG_CELEBRATE_SECONDS = 2.0;
