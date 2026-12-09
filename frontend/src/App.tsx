import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { connectOffice } from './office3d/realtime/officeSocket';
import { OFFICE_WS_URL, useOfficeStore } from './office3d/stores/officeStore';
import { AgentLabels } from './office3d/UI/AgentLabels';
import { OfficeUI } from './office3d/UI/OfficeUI';

// A cena 3D é carregada sob demanda: a interface aparece antes.
const World = lazy(() => import('./office3d/World'));

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Uma falha no 3D não derruba a interface nem a conexão. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('[office] falha na cena 3D', error);
  }
  render() {
    return this.state.failed ? <SceneNotice text="A cena 3D não pôde ser exibida. Painéis e console continuam funcionando." /> : this.props.children;
  }
}

function SceneNotice({ text }: { text: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-400">
      <p className="max-w-sm">{text}</p>
    </div>
  );
}

function useOfficeConnection() {
  const receive = useOfficeStore((s) => s.receive);
  const setConnection = useOfficeStore((s) => s.setConnection);
  useEffect(() => {
    if (!OFFICE_WS_URL) return;
    return connectOffice(OFFICE_WS_URL, receive, setConnection);
  }, [receive, setConnection]);
}

export default function App() {
  useOfficeConnection();
  const webgl = hasWebGL();
  return (
    <main className="relative h-full w-full overflow-hidden bg-navy-900">
      {webgl ? (
        <SceneBoundary>
          <Suspense fallback={<SceneNotice text="Carregando escritório…" />}>
            <World />
          </Suspense>
          <AgentLabels />
        </SceneBoundary>
      ) : (
        <SceneNotice text="Este navegador não suporta WebGL. Painéis e console continuam funcionando." />
      )}
      <OfficeUI />
    </main>
  );
}
