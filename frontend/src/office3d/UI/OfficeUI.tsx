import { useEffect } from 'react';
import { useOfficeStore } from '../stores/officeStore';
import { AgentProfile } from './AgentProfile';
import { AgentsPanel } from './AgentsPanel';
import { CameraSwitcher } from './CameraSwitcher';
import { EventConsole } from './EventConsole';
import { FinancialHUD } from './FinancialHUD';
import { RiskPanel } from './RiskPanel';
import { SettingsMenu } from './SettingsMenu';
import { SideMenu } from './SideMenu';
import { TopBar } from './TopBar';

function SoonToast() {
  const label = useOfficeStore((s) => s.soonLabel);
  const panel = useOfficeStore((s) => s.panel);
  const openPanel = useOfficeStore((s) => s.openPanel);
  useEffect(() => {
    if (panel !== 'soon') return;
    const id = setTimeout(() => openPanel('none'), 2500);
    return () => clearTimeout(id);
  }, [panel, label, openPanel]);
  if (panel !== 'soon') return null;
  return (
    <div className="panel pointer-events-auto px-3 py-2 text-xs font-semibold text-slate-200" role="status">
      {label}: <span className="text-slate-400">em breve</span>
    </div>
  );
}

function RightPanel() {
  const selected = useOfficeStore((s) => s.selectedAgentId);
  const panel = useOfficeStore((s) => s.panel);
  if (selected) return <AgentProfile />;
  if (panel === 'agents') return <AgentsPanel />;
  if (panel === 'risk') return <RiskPanel />;
  if (panel === 'settings') return <SettingsMenu />;
  return null;
}

/** Interface fixa sobre a cena 3D. */
export function OfficeUI() {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none">
      <TopBar />
      <SideMenu />

      {/* coluna esquerda: financeiro */}
      <div className="absolute top-14 left-2 right-2 sm:right-auto md:left-[80px]">
        <FinancialHUD />
        <div className="mt-2">
          <SoonToast />
        </div>
      </div>

      {/* coluna direita: perfil / agentes / risco / configurações */}
      <div className="absolute inset-x-2 bottom-[118px] top-14 flex flex-col items-stretch justify-end sm:inset-x-auto sm:right-3 sm:bottom-auto sm:max-h-[calc(100%-200px)] sm:justify-start">
        <RightPanel />
      </div>

      {/* rodapé: console e câmera */}
      <div className="absolute inset-x-2 bottom-2 flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-end md:left-[80px] md:right-3">
        <div className="min-w-0 flex-1 md:max-w-[560px]">
          <EventConsole />
        </div>
        <div className="ml-auto">
          <CameraSwitcher />
        </div>
      </div>
    </div>
  );
}
