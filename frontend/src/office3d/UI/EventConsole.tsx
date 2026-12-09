import { useEffect, useRef } from 'react';
import { useOfficeStore } from '../stores/officeStore';
import type { ConsoleEntry, ConsoleKind } from '../stores/reducer';
import { formatMoney, formatTs } from './format';
import { IconChevron } from './icons';
import { MetricValue } from './SourceTag';

export const KIND_COLOR: Record<ConsoleKind, string> = {
  info: '#94a3b8',
  analysis: '#60a5fa',
  simulation: '#818cf8',
  approved: '#22c55e',
  trade_open: '#38bdf8',
  trade_close: '#cbd5e1',
  risk: '#f59e0b',
  suspended: '#ef4444',
  system: '#94a3b8',
  goal: '#22c55e',
  connection: '#64748b',
};

export function ConsoleLine({
  e,
  currency,
  compact = false,
}: {
  e: Pick<ConsoleEntry, 'ts' | 'kind' | 'text' | 'metric'>;
  currency: string | null;
  compact?: boolean;
}) {
  return (
    <li className={`flex items-start gap-2 py-0.5 ${compact ? 'whitespace-nowrap' : ''}`}>
      <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">{formatTs(e.ts)}</span>
      <span className="mt-1 size-2 shrink-0 rounded-sm" style={{ background: KIND_COLOR[e.kind] }} />
      <span className={`min-w-0 flex-1 text-slate-200 ${compact ? 'truncate' : ''}`}>
        {e.text}
        {e.metric && (
          <>
            {' · '}
            <MetricValue metric={e.metric} text={formatMoney(e.metric, currency, true)} toned />
          </>
        )}
      </span>
    </li>
  );
}

/** Console com os últimos eventos recebidos do backend. */
export function EventConsole() {
  const entries = useOfficeStore((s) => s.console);
  const open = useOfficeStore((s) => s.consoleOpen);
  const toggle = useOfficeStore((s) => s.toggleConsole);
  const currency = useOfficeStore((s) => s.finance?.currency ?? null);
  const list = useRef<HTMLUListElement>(null);
  const shown = open ? entries.slice(-30) : entries.slice(-1);

  useEffect(() => {
    if (open && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [entries, open]);

  return (
    <section className="panel pointer-events-auto w-full text-xs" aria-label="Console de eventos" aria-live="polite">
      <button className="flex w-full items-center justify-between px-3 pt-2 pb-1" onClick={toggle} aria-expanded={open}>
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Console <span className="font-normal normal-case text-slate-500">· {entries.length} eventos</span>
        </span>
        <IconChevron width={14} height={14} className={`text-slate-400 ${open ? '' : 'rotate-180'}`} />
      </button>
      <ul ref={list} className={`scrollbar-thin overflow-y-auto px-3 pb-2 ${open ? 'max-h-[132px]' : 'max-h-7'}`}>
        {shown.length ? (
          shown.map((e) => <ConsoleLine key={e.id} e={e} currency={currency} compact={!open} />)
        ) : (
          <li className="py-0.5 text-slate-500">Nenhum evento recebido.</li>
        )}
      </ul>
    </section>
  );
}
