import type { ReactNode } from 'react';
import { useOfficeStore, type Panel } from '../stores/officeStore';
import { IconAgents, IconClose, IconOffice, IconReport, IconRisk, IconSettings, IconSim, IconStrategy, IconTrades, Logo } from './icons';

interface Item {
  key: string;
  label: string;
  icon: ReactNode;
  panel?: Panel;
  soon?: boolean;
}

const ITEMS: Item[] = [
  { key: 'office', label: 'Escritório', icon: <IconOffice /> },
  { key: 'agents', label: 'Agentes', icon: <IconAgents />, panel: 'agents' },
  { key: 'strategies', label: 'Estratégias', icon: <IconStrategy />, soon: true },
  { key: 'sims', label: 'Simulações', icon: <IconSim />, soon: true },
  { key: 'trades', label: 'Operações', icon: <IconTrades />, soon: true },
  { key: 'risk', label: 'Risco', icon: <IconRisk />, panel: 'risk' },
  { key: 'reports', label: 'Relatórios', icon: <IconReport />, soon: true },
  { key: 'settings', label: 'Config.', icon: <IconSettings />, panel: 'settings' },
];

function useMenuActions() {
  const panel = useOfficeStore((s) => s.panel);
  const openPanel = useOfficeStore((s) => s.openPanel);
  const setMenuOpen = useOfficeStore((s) => s.setMenuOpen);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const activate = (it: Item) => {
    setMenuOpen(false);
    if (it.soon) return openPanel('soon', it.key === 'risk' ? 'Gerenciamento de risco' : it.label);
    if (it.panel) {
      selectAgent(null);
      return openPanel(it.panel);
    }
    openPanel('none');
    selectAgent(null);
  };
  const isActive = (it: Item) => (it.panel ? panel === it.panel : it.key === 'office' && (panel === 'none' || panel === 'soon'));
  return { activate, isActive };
}

/** Trilho lateral (desktop) e gaveta (celular). */
export function SideMenu() {
  const { activate, isActive } = useMenuActions();
  const menuOpen = useOfficeStore((s) => s.menuOpen);
  const setMenuOpen = useOfficeStore((s) => s.setMenuOpen);

  return (
    <>
      <nav className="pointer-events-auto absolute bottom-0 left-0 top-12 z-20 hidden w-[68px] flex-col items-center gap-1 border-r border-blue-500/10 bg-navy-950/70 py-3 backdrop-blur md:flex">
        {ITEMS.map((it) => (
          <button
            key={it.key}
            onClick={() => activate(it)}
            title={it.soon ? `${it.label} — em breve` : it.label}
            className={`group relative flex w-14 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[9.5px] font-semibold transition-colors ${
              isActive(it) ? 'bg-sky-500/15 text-sky-300' : it.soon ? 'text-slate-500 hover:bg-white/5' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </nav>

      {menuOpen && (
        <div className="pointer-events-auto fixed inset-0 z-50 md:hidden" onClick={() => setMenuOpen(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <nav className="absolute inset-y-0 left-0 flex w-64 flex-col gap-1 bg-navy-900 p-3" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-extrabold">
                <Logo size={24} /> TRADE AI PRO
              </span>
              <button className="grid size-9 place-items-center rounded-lg text-slate-300" onClick={() => setMenuOpen(false)} aria-label="Fechar menu">
                <IconClose />
              </button>
            </div>
            {ITEMS.map((it) => (
              <button
                key={it.key}
                onClick={() => activate(it)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold ${
                  isActive(it) ? 'bg-sky-500/15 text-sky-300' : it.soon ? 'text-slate-500' : 'text-slate-200'
                }`}
              >
                {it.icon}
                <span>{it.key === 'risk' ? 'Gerenciamento de risco' : it.key === 'settings' ? 'Configurações' : it.label}</span>
                {it.soon && <span className="ml-auto text-[10px] font-bold uppercase text-slate-500">em breve</span>}
              </button>
            ))}
          </nav>
        </div>
      )}
    </>
  );
}
