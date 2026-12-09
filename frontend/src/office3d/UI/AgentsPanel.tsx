import { useMemo } from 'react';
import { agentPositions } from '../Characters/positions';
import { DEPARTMENT_LABEL, STATE_COLOR, STATE_LABEL } from '../labels';
import { DEPARTMENTS, UNAVAILABLE } from '../realtime/contract';
import { useOfficeStore } from '../stores/officeStore';
import { formatMoney } from './format';
import { IconClose } from './icons';
import { MetricValue } from './SourceTag';

/** Lista dos agentes por departamento. Clicar seleciona e centraliza a câmera. */
export function AgentsPanel() {
  const agents = useOfficeStore((s) => s.agents);
  const order = useOfficeStore((s) => s.agentOrder);
  const currency = useOfficeStore((s) => s.finance?.currency ?? null);
  const stale = useOfficeStore((s) => s.stale || s.connection !== 'online');
  const openPanel = useOfficeStore((s) => s.openPanel);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const requestFocus = useOfficeStore((s) => s.requestFocus);
  const groups = useMemo(
    () => DEPARTMENTS.map((d) => ({ d, list: order.map((id) => agents[id]!).filter((a) => a.department === d) })).filter((g) => g.list.length),
    [agents, order],
  );

  return (
    <aside className="panel pointer-events-auto flex max-h-full w-full flex-col text-xs sm:w-[340px]" aria-label="Agentes">
      <header className="flex items-center justify-between border-b border-white/5 p-3">
        <h2 className="text-sm font-bold text-slate-50">
          Agentes <span className="font-normal text-slate-500">· {order.length}</span>
        </h2>
        <button className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-white/5" onClick={() => openPanel('none')} aria-label="Fechar">
          <IconClose />
        </button>
      </header>
      <div className="scrollbar-thin min-h-0 overflow-y-auto p-2">
        {!groups.length && <p className="p-1 text-slate-500">Nenhum agente recebido do backend.</p>}
        {groups.map(({ d, list }) => (
          <div key={d} className="mb-2">
            <h3 className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">{DEPARTMENT_LABEL[d]}</h3>
            <ul>
              {list.map((a) => (
                <li key={a.id}>
                  <button
                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-white/5"
                    onClick={() => {
                      selectAgent(a.id);
                      const p = agentPositions.get(a.id);
                      if (p) requestFocus(p.x, p.z);
                    }}
                  >
                    <span className="size-2 shrink-0 rounded-sm" style={{ background: stale ? '#64748b' : STATE_COLOR[a.state] }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-slate-100">{a.name}</span>
                      <span className="block truncate text-slate-500">{STATE_LABEL[a.state]}</span>
                    </span>
                    <MetricValue metric={a.pnl ?? UNAVAILABLE} text={formatMoney(a.pnl ?? UNAVAILABLE, currency, true)} toned />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </aside>
  );
}
