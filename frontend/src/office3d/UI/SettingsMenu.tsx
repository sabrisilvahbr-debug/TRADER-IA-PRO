import { OFFICE_WS_URL, useOfficeStore, type QualitySetting } from '../stores/officeStore';
import { IconClose } from './icons';

const QUALITY: [QualitySetting, string][] = [
  ['auto', 'Automática'],
  ['high', 'Alta'],
  ['low', 'Leve'],
];

export function SettingsMenu() {
  const settings = useOfficeStore((s) => s.settings);
  const update = useOfficeStore((s) => s.updateSettings);
  const close = useOfficeStore((s) => s.openPanel);
  const connection = useOfficeStore((s) => s.connection);

  return (
    <aside className="panel pointer-events-auto w-full p-3 text-xs sm:w-[300px]" aria-label="Configurações">
      <header className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-50">Configurações</h2>
        <button className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-white/5" onClick={() => close('none')} aria-label="Fechar">
          <IconClose />
        </button>
      </header>

      <p className="mb-1 font-semibold text-slate-300">Qualidade gráfica</p>
      <div className="mb-3 grid grid-cols-3 gap-1">
        {QUALITY.map(([q, label]) => (
          <button
            key={q}
            onClick={() => update({ quality: q })}
            className={`rounded-md border px-2 py-1.5 font-semibold ${settings.quality === q ? 'border-sky-500/60 bg-sky-500/15 text-sky-300' : 'border-white/10 text-slate-300 hover:bg-white/5'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <label className="mb-3 flex cursor-pointer items-center justify-between">
        <span className="font-semibold text-slate-300">Nomes sobre os agentes</span>
        <input type="checkbox" className="size-4 accent-sky-500" checked={settings.labels} onChange={(e) => update({ labels: e.target.checked })} />
      </label>

      <div className="rounded-md bg-white/5 p-2 text-slate-400">
        <p>
          Backend: <span className="font-mono text-slate-300">{OFFICE_WS_URL ?? 'não configurado'}</span>
        </p>
        <p>
          Conexão: <span className="font-semibold text-slate-300">{connection}</span>
        </p>
        <p className="mt-1 leading-snug">Somente leitura: o escritório nunca envia ordens nem altera limites.</p>
      </div>
    </aside>
  );
}
