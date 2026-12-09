import { useEffect } from 'react';
import { useOfficeStore } from '../stores/officeStore';
import { Character } from './Character';
import { agentPositions } from './positions';

/** Um boneco por agente informado pelo backend. Sem backend, ninguém aparece. */
export function CharacterManager() {
  const order = useOfficeStore((s) => s.agentOrder);
  useEffect(() => {
    for (const id of agentPositions.keys()) if (!order.includes(id)) agentPositions.delete(id);
  }, [order]);
  return (
    <group>
      {order.map((id) => (
        <Character key={id} id={id} />
      ))}
    </group>
  );
}
