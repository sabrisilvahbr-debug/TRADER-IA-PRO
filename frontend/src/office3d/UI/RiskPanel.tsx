import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { agentPositions } from '../Characters/positions';
import { RISK_COLOR } from '../labels';
import { useOfficeStore } from '../stores/officeStore';
import { ConsoleLine } from './EventConsole';
import { formatMoney } from './format';
import { IconClose } from './icons';
import { MetricValue } from './SourceTag';

/** Painel de risco: só exibe o que o motor de risco decidiu. */
export function RiskPanel() {
  const { risk, currency, hasData, agents, order, log } = useOfficeStore(
    useShallow((s) => ({
      risk: s.risk,
      currency: s.finance?.currency ?? null,
      hasData: s.hasData,
      agents: s.agents,
      order: s.agentOrder,
      log: s.console,
    })),
  );
  const suspended = useMemo(() => order.map((id) => agents[id]!).filter((a) => a.state === 'SUSPENDED'), [agents, order]);
  const events = useMemo(() => log.filter((c) => c.kind === 'risk' || c.kind === 'suspended').slice(-6).reverse(), [log]);
  const close = useOfficeStore((s) => s.openPanel);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const requestFocus = useOfficeStore((s) => s.requestFocus);

  const limitRow = (label: string, value: Parameters<typeof formatMoney>[0], limit: Parameters<typeof formatMoney>[0]) => (
    <div className="py-1">
      <span className="block text-slate-400">{label}</span>
      <span className="mt-0.5 flex flex-wrap items-center gap-1">
        {value ? <MetricValue metric={value} text={formatMoney(value, currency)} /> : <span className="text-slate-500">—</span>}
        <span className="text-slate-500">/</span>
        {limit ? <MetricValue metric={limit} text={formatMoney(limit, currency)} /> : <span className="text-slate-500">—</span>}
      </span>
    </div>
  );

  return (
    <aside className="panel pointer-events-auto flex max-h-full w-full flex-col text-xs sm:w-[340px]" aria-label="Gerenciamento de risco">
      <header className="flex items-center justify-between border-b border-white/5 p-3">
        <h2 className="text-sm font-bold text-slate-50">Gerenciamento de risco</h2>
        <button className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-white/5" onClick={() => close('none')} aria-label="Fechar">
          <IconClose />
        </button>
      </header>
      <div className="scrollbar-thin min-h-0 overflow-y-auto p-3">
        {!hasData ? (
          <p className="text-slate-400">Sem dados do backend.</p>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Nível</span>
              {risk ? (
                <span
                  className="rounded-md border px-2 py-0.5 text-sm font-extrabold"
                  style={{ color: RISK_COLOR[risk.level], borderColor: `${RISK_COLOR[risk.level]}88`, background: `${RISK_COLOR[risk.level]}1a` }}
                >
                  {risk.level}
                </span>
              ) : (
                <span className="text-slate-500">não informado</span>
              )}
            </div>
            {risk && (
              <div className="mt-2">
                {limitRow('Perda do dia / limite', risk.dailyLoss, risk.dailyLossLimit)}
                {limitRow('Drawdown / limite', risk.drawdown, risk.drawdownLimit)}
                {risk.message && <p className="mt-1 text-slate-300">{risk.message}</p>}
              </div>
            )}

            <h3 className="mt-3 mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Agentes suspensos</h3>
            {suspended.length ? (
              <ul className="space-y-1">
                {suspended.map((a) => (
                  <li key={a.id}>
                    <button
                      className="w-full rounded-md border border-red-500/25 bg-red-500/5 px-2 py-1 text-left hover:bg-red-500/10"
                      onClick={() => {
                        selectAgent(a.id);
                        const pos = agentPositions.get(a.id);
                        if (pos) requestFocus(pos.x, pos.z);
                      }}
                    >
                      <span className="font-semibold text-slate-100">{a.name}</span>
                      <span className="block text-slate-400">{a.suspendedReason || 'Motivo não informado'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-500">Nenhum agente suspenso.</p>
            )}

            <h3 className="mt-3 mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Alertas recentes</h3>
            {events.length ? (
              <ul>
                {events.map((e) => (
                  <ConsoleLine key={e.id} e={e} currency={currency} />
                ))}
              </ul>
            ) : (
              <p className="text-slate-500">Nenhum alerta recebido.</p>
            )}
            <p className="mt-3 text-[11px] leading-snug text-slate-500">
              As decisões de segurança são do motor de risco. O escritório e o BIDU apenas mostram o que ele informa.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
