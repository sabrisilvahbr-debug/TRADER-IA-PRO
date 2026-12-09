import type { Department } from '../realtime/contract';

/** Visual padronizado por setor (cor da camisa) com variações por agente (pele, cabelo, acessório). */

export const SHIRT: Record<Department, string> = {
  TRADING: '#3a5f9e',
  STRATEGY: '#2f7f76',
  RISK: '#8c3d44',
};

const SKIN = ['#f1c9a5', '#e2ae84', '#c98d5f', '#a86e47', '#7d4f33', '#f6d8bd'];
const HAIR = ['#2b1d14', '#5a3a22', '#1b1b1d', '#8a5a2b', '#c8a26a', '#3e2c22', '#6b4a35'];
export const PANTS = '#272e3b';
export const SHOES = '#15181e';
export const EYES = '#111317';

export type Accessory = 'none' | 'glasses' | 'headset';

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface Appearance {
  shirt: string;
  skin: string;
  hair: string;
  accessory: Accessory;
  /** Fase das animações, para os bonecos não se moverem em sincronia. */
  phase: number;
}

export function appearanceFor(id: string, department: Department): Appearance {
  const h = hash(id);
  const acc: Accessory[] = ['none', 'glasses', 'headset', 'none'];
  return {
    shirt: SHIRT[department],
    skin: SKIN[h % SKIN.length]!,
    hair: HAIR[(h >>> 4) % HAIR.length]!,
    accessory: acc[(h >>> 9) % acc.length]!,
    phase: ((h >>> 12) % 1000) / 1000 * Math.PI * 2,
  };
}
