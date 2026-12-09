import type { ReactNode } from 'react';
import { DEPARTMENT_LABEL, STATE_COLOR, STATE_LABEL } from '../labels';
import { UNAVAILABLE } from '../realtime/contract';
import { useOfficeStore } from '../stores/officeStore';
import { ConsoleLine } from './EventConsole';
import { formatCount, formatMoney } from './format';
import { IconClose } from './icons';
import { MetricValue } from './SourceTag';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <dt className="shrink-0 text-slate-400">{label}</dt>
      <dd className="min-w-0 text-right font-semibold text-slate-100">{children}</dd>
    </div>
  );
}

/** Perfil do agente clicado. Valores vêm do backend; o que faltar aparece como "—". */
export function AgentProfile() {
  const id = useOfficeStore((s) => s.selectedAgentId);
  const agent = useOfficeStore((s) => (id ? s.agents[id] : undefined));
  const currency = useOfficeStore((s) => s.finance?.currency ?? null);
  const stale = useOfficeStore((s) => s.stale || s.connection !== 'online');
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  if (!agent) return null;
  const pnl = agent.pnl ?? UNAVAILABLE;

  return (
    <aside className="panel pointer-events-auto flex max-h-full w-full flex-col text-xs sm:w-[340px]" aria-label={`Perfil de ${agent.name}`}>
      <header className="flex items-start justify-between gap-2 border-b border-white/5 p-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold text-slate-50">{agent.name}</h2>
          <p className="truncate text-slate-400">{agent.role || '—'}</p>
        </div>
        <button className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/5" onClick={() => selectAgent(null)} aria-label="Fechar perfil">
          <IconClose />
        </button>
      </header>

      <div className="scrollbar-thin min-h-0 overflow-y-auto p-3">
        <dl>
          <Row label="Departamento">{DEPARTMENT_LABEL[agent.department]}</Row>
          <Row label="Estado">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-sm" style={{ background: stale ? '#64748b' : STATE_COLOR[agent.state] }} />
              {STATE_LABEL[agent.state]}
              <span className="font-mono text-[10px] text-slate-500">{agent.state}</span>
            </span>
          </Row>
          <Row label="Estratégia">{agent.strategy || '—'}</Row>
          <Row label="Operações analisadas">{formatCount(agent.tradesAnalyzed ?? null)}</Row>
          <Row label="Resultado acumulado">
            <MetricValue metric={pnl} text={formatMoney(pnl, currency, true)} toned />
          </Row>
          <Row label="Último evento">
            <span className="font-normal text-slate-300">{agent.lastEvent || '—'}</span>
          </Row>
        </dl>

        {agent.state === 'SUSPENDED' && (
          <div className="mt-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2">
            <p className="text-[11px] font-bold uppercase tracking-wide text-red-400">Motivo da suspensão</p>
            <p className="mt-0.5 text-slate-100">{agent.suspendedReason || 'Motivo não informado pelo backend'}</p>
          </div>
        )}

        {stale && <p className="mt-2 rounded-md bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-400">Dados desatualizados: sem conexão com o backend.</p>}

        <h3 className="mt-3 mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Histórico de atividades</h3>
        {agent.history.length ? (
          <ul>
            {agent.history.map((h, i) => (
              <ConsoleLine key={i} e={h} currency={currency} />
            ))}
          </ul>
        ) : (
          <p className="text-slate-500">Nenhuma atividade recebida desde a conexão.</p>
        )}
      </div>
    </aside>
  );
}
