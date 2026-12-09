import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';

/**
 * Renderização controlada: o Canvas usa frameloop="demand" e este componente pede
 * quadros num ritmo fixo, só com a aba visível. As animações são lentas, então
 * 30 fps no celular bastam e economizam bateria.
 */
export function FrameLimiter({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const interval = 1000 / fps;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      if (t - last >= interval - 1) {
        last = t;
        invalidate();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fps, invalidate]);
  return null;
}
