import { useOfficeStore } from '../stores/officeStore';
import { IconIso, IconMinus, IconOrbit, IconPlus, IconTarget } from './icons';

const btn = 'grid size-9 place-items-center rounded-lg text-slate-200 hover:bg-white/10 active:bg-white/15';

/** Alterna câmera isométrica/livre e oferece zoom e recentralizar (úteis no celular). */
export function CameraSwitcher() {
  const mode = useOfficeStore((s) => s.cameraMode);
  const setMode = useOfficeStore((s) => s.setCameraMode);
  const cmd = useOfficeStore((s) => s.sendCameraCommand);

  return (
    <div className="pointer-events-auto flex flex-row-reverse items-end gap-2 sm:flex-col sm:items-end">
      <div className="panel flex items-center gap-1 p-1">
        <button className={btn} onClick={() => cmd('zoomIn')} aria-label="Aproximar" title="Aproximar">
          <IconPlus />
        </button>
        <button className={btn} onClick={() => cmd('zoomOut')} aria-label="Afastar" title="Afastar">
          <IconMinus />
        </button>
        <button className={btn} onClick={() => cmd('reset')} aria-label="Recentralizar" title="Recentralizar">
          <IconTarget />
        </button>
      </div>
      <div className="panel flex p-1" role="radiogroup" aria-label="Câmera">
        {(
          [
            ['iso', 'Isométrica', <IconIso key="i" />],
            ['free', 'Livre', <IconOrbit key="o" />],
          ] as const
        ).map(([m, label, icon]) => (
          <button
            key={m}
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold sm:px-3 ${mode === m ? 'bg-sky-500/20 text-sky-300' : 'text-slate-300 hover:bg-white/5'}`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>
      {mode === 'free' && (
        <p className="panel hidden px-2 py-1 text-[11px] text-slate-400 md:block">Arraste para girar · botão direito move · roda aproxima · WASD anda</p>
      )}
    </div>
  );
}
