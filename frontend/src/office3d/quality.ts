import { useEffect, useState } from 'react';
import { useOfficeStore } from './stores/officeStore';

export interface Quality {
  level: 'high' | 'low';
  dpr: [number, number];
  shadows: boolean;
  antialias: boolean;
  fps: number;
}

const HIGH: Quality = { level: 'high', dpr: [1, 1.75], shadows: true, antialias: true, fps: 60 };
const LOW: Quality = { level: 'low', dpr: [1, 1.25], shadows: false, antialias: false, fps: 30 };

function isSmallOrTouch(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return coarse || window.innerWidth < 768;
}

/** Perfil de qualidade: celular e telas de toque ficam no perfil leve, a menos que o usuário escolha outro. */
export function useQuality(): Quality {
  const setting = useOfficeStore((s) => s.settings.quality);
  const [small, setSmall] = useState(isSmallOrTouch);
  useEffect(() => {
    const onResize = () => setSmall(isSmallOrTouch());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  if (setting === 'high') return HIGH;
  if (setting === 'low') return LOW;
  return small ? LOW : HIGH;
}
