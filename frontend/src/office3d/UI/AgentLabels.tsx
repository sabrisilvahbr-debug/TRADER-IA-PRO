import { memo, useCallback } from 'react';
import { labelElements } from '../Characters/labels';
import { STATE_COLOR, STATE_LABEL } from '../labels';
import { useOfficeStore } from '../stores/officeStore';

function useRegister(id: string) {
  return useCallback(
    (el: HTMLDivElement | null) => {
      if (el) {
        el.style.visibility = 'hidden';
        labelElements.set(id, el);
      } else {
        labelElements.delete(id);
      }
    },
    [id],
  );
}

const Label = memo(function Label({ id }: { id: string }) {
  const name = useOfficeStore((s) => s.agents[id]?.name);
  const state = useOfficeStore((s) => s.agents[id]?.state);
  const stale = useOfficeStore((s) => s.stale || s.connection !== 'online');
  const selected = useOfficeStore((s) => s.selectedAgentId === id);
  const ref = useRegister(id);
  if (!name || !state) return null;
  const color = stale ? '#64748b' : STATE_COLOR[state];
  return (
    <div ref={ref} className="absolute top-0 left-0 will-change-transform">
      <div className={`agent-label${selected ? ' is-selected' : ''}${stale ? ' is-stale' : ''}${state === 'SUSPENDED' ? ' is-alert' : ''}`}>
        <span className="dot" style={{ background: color }} />
        <span className="name">{name}</span>
        {state === 'SUSPENDED' && <span className="badge">{STATE_LABEL.SUSPENDED}</span>}
      </div>
    </div>
  );
});

function BarkBubble() {
  const ref = useRegister('bidu');
  return (
    <div ref={ref} className="absolute top-0 left-0">
      <div className="bark-bubble" data-bubble style={{ opacity: 0 }}>
        AU!
      </div>
    </div>
  );
}

/** Camada DOM com os nomes dos agentes e o balão do BIDU, posicionada pela cena. */
export function AgentLabels() {
  const order = useOfficeStore((s) => s.agentOrder);
  const show = useOfficeStore((s) => s.settings.labels);
  return (
    <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden" aria-hidden>
      {show && order.map((id) => <Label key={id} id={id} />)}
      <BarkBubble />
    </div>
  );
}
