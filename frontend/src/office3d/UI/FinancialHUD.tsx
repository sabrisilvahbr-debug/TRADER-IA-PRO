import { useShallow } from 'zustand/react/shallow';
import { RISK_COLOR, SYSTEM_LABEL } from '../labels';
import type { FinanceKey } from '../realtime/contract';
import { useOfficeStore } from '../stores/officeStore';
import { formatClock, formatCount, formatMoney, formatPercent } from './format';
import { IconChevron } from './icons';
import { MetricValue } from './SourceTag';

type Kind = 'money' | 'signed' | 'count' | 'percent';

const ROWS: { key: FinanceKey; label: string; kind: Kind; compact?: boolean }[] = [
  { key: 'initialBalance', label: 'Saldo inicial', kind: 'money' },
  { key: 'currentBalance', label: 'Saldo atual', kind: 'money', compact: true },
  { key: 'equity', label: 'Patrimônio', kind: 'money' },
  { key: 'realizedPnl', label: 'Lucro realizado', kind: 'signed' },
  { key: 'unrealizedPnl', label: 'Resultado não realizado', kind: 'signed' },
  { key: 'netPnl', label: 'Resultado líquido', kind: 'signed', compact: true },
  { key: 'openTrades', label: 'Operações abertas', kind: 'count' },
  { key: 'closedTrades', label: 'Operações encerradas', kind: 'count' },
  { key: 'winRate', label: 'Taxa de acerto', kind: 'percent', compact: true },
];

/** Painel financeiro sobre a cena: tudo com a origem do dado, nada calculado aqui. */
export function FinancialHUD() {
  const { finance, hasData, stale, lastMessageAt, systemStatus, risk, open, connection } = useOfficeStore(
    useShallow((s) => ({
      finance: s.finance,
      hasData: s.hasData,
      stale: s.stale || (s.hasData && s.connection !== 'online'),
      lastMessageAt: s.lastMessageAt,
      systemStatus: s.systemStatus,
      risk: s.risk,
      open: s.financeOpen,
      connection: s.connection,
    })),
  );
  const toggle = useOfficeStore((s) => s.toggleFinance);
  const rows = open ? ROWS : ROWS.filter((r) => r.compact);

  return (
    <section className={`panel pointer-events-auto w-full p-3 text-xs ${open ? 'sm:w-[340px]' : 'sm:w-[300px]'}`} aria-label="Painel financeiro">
      <button className="flex w-full items-center justify-between" onClick={toggle} aria-expanded={open}>
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Financeiro</span>
        <span className="flex items-center gap-1 text-[11px] text-slate-400">
          {open ? 'menos' : 'todos'}
          <IconChevron width={14} height={14} className={open ? 'rotate-180' : ''} />
        </span>
      </button>

      {!hasData || !finance ? (
        <p className="mt-2 leading-snug text-slate-400">
          {connection === 'unconfigured' ? 'Backend não configurado.' : 'Sem dados do backend.'} Nenhum valor é exibido até o motor enviar o
          estado.
        </p>
      ) : (
        <dl className="mt-2 space-y-1.5">
          {rows.map((r) => {
            const m = finance[r.key];
            const text =
              r.kind === 'money'
                ? formatMoney(m, finance.currency)
                : r.kind === 'signed'
                  ? formatMoney(m, finance.currency, true)
                  : r.kind === 'count'
                    ? formatCount(m)
                    : formatPercent(m);
            return (
              <div key={r.key} className="flex items-center justify-between gap-2">
                <dt className="truncate text-slate-400">{r.label}</dt>
                <dd>
                  <MetricValue metric={m} text={text} toned={r.kind === 'signed'} />
                </dd>
              </div>
            );
          })}
          {open && (
            <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-1.5">
              <dt className="text-slate-400">Estado geral</dt>
              <dd className="flex items-center gap-2 font-semibold">
                <span>{systemStatus ? SYSTEM_LABEL[systemStatus] : '—'}</span>
                {risk && (
                  <span className="rounded px-1 text-[10px] font-bold" style={{ color: RISK_COLOR[risk.level], background: `${RISK_COLOR[risk.level]}1f` }}>
                    {risk.level}
                  </span>
                )}
              </dd>
            </div>
          )}
        </dl>
      )}

      {stale && hasData && (
        <p className="mt-2 rounded-md bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-400">
          Desatualizado{lastMessageAt ? ` desde ${formatClock(lastMessageAt)}` : ''}. Sem conexão com o backend.
        </p>
      )}
    </section>
  );
}
