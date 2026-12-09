import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { SYSTEM_LABEL } from '../labels';
import { useOfficeStore } from '../stores/officeStore';
import { formatClock, formatMoney } from './format';
import { IconMenu, IconSettings, Logo } from './icons';
import { MetricValue } from './SourceTag';

function Clock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="font-mono text-xs tabular-nums text-slate-300">{formatClock(now)}</span>;
}

export function useSystemBadge() {
  return useOfficeStore(
    useShallow((s) => {
      if (s.connection === 'unconfigured') return { label: 'OFFLINE', color: '#94a3b8', hint: 'Backend não configurado' };
      if (s.connection === 'connecting') return { label: 'CONECTANDO', color: '#f59e0b', hint: 'Conectando ao backend' };
      if (s.connection === 'offline') return { label: 'OFFLINE', color: '#ef4444', hint: 'Sem conexão com o backend' };
      if (!s.systemStatus) return { label: 'ONLINE', color: '#22c55e', hint: 'Conectado' };
      const color = s.systemStatus === 'RUNNING' ? '#22c55e' : s.systemStatus === 'STOPPED' ? '#ef4444' : '#f59e0b';
      return { label: SYSTEM_LABEL[s.systemStatus].toUpperCase(), color, hint: 'Estado informado pelo motor' };
    }),
  );
}

const MODE_COLOR = { SIMULATION: '#a78bfa', PAPER: '#38bdf8', LIVE: '#ef4444' } as const;

export function TopBar() {
  const badge = useSystemBadge();
  const mode = useOfficeStore((s) => s.mode);
  const balance = useOfficeStore((s) => s.finance?.currentBalance);
  const currency = useOfficeStore((s) => s.finance?.currency ?? null);
  const openPanel = useOfficeStore((s) => s.openPanel);
  const setMenuOpen = useOfficeStore((s) => s.setMenuOpen);
  const settingsOpen = useOfficeStore((s) => s.panel === 'settings');
  const stale = useOfficeStore((s) => s.hasData && (s.stale || s.connection !== 'online'));

  return (
    <header className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex h-12 items-center gap-1.5 border-b border-blue-500/15 bg-navy-950/85 px-2 backdrop-blur sm:gap-3 md:px-4">
      <button
        className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/5 md:hidden"
        onClick={() => setMenuOpen(true)}
        aria-label="Abrir menu"
      >
        <IconMenu />
      </button>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <Logo size={24} />
        <span className="whitespace-nowrap text-[12px] font-extrabold tracking-wide text-slate-100 sm:text-sm">
          TRADE AI <span className="text-sky-400">PRO</span>
        </span>
      </div>

      <div className="ml-auto flex items-center gap-1.5 sm:ml-1 sm:gap-2 md:ml-4">
        <span
          className="flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap sm:text-[11px]"
          style={{ color: badge.color, borderColor: `${badge.color}55`, background: `${badge.color}14` }}
          title={badge.hint}
        >
          <span className="size-1.5 rounded-full" style={{ background: badge.color }} />
          {badge.label}
        </span>
        <span
          className="rounded-md border px-1.5 py-0.5 text-[10px] font-bold sm:px-2 sm:text-[11px]"
          style={mode ? { color: MODE_COLOR[mode], borderColor: `${MODE_COLOR[mode]}66` } : { color: '#64748b', borderColor: '#33415588' }}
          title={mode === 'LIVE' ? 'Somente visualização: este escritório não executa ordens' : 'Modo informado pelo backend'}
        >
          {mode ?? 'MODO —'}
        </span>
      </div>

      <div className="hidden items-center gap-4 sm:ml-auto sm:flex">
        {balance && (
          <div className={`hidden items-center gap-2 text-xs lg:flex ${stale ? 'opacity-50' : ''}`} title={stale ? 'Último valor recebido — sem conexão' : undefined}>
            <span className="text-slate-400">Saldo</span>
            <MetricValue metric={balance} text={formatMoney(balance, currency)} />
          </div>
        )}
        <span className="hidden sm:inline">
          <Clock />
        </span>
        <button
          className={`grid size-9 place-items-center rounded-lg hover:bg-white/5 ${settingsOpen ? 'bg-white/10 text-sky-300' : 'text-slate-300'}`}
          onClick={() => openPanel('settings')}
          aria-label="Configurações"
          title="Configurações"
        >
          <IconSettings />
        </button>
      </div>
    </header>
  );
}
