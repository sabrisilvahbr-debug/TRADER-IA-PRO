import type { OfficeMessage } from './contract';
import { parseMessage } from './guards';

export type SocketStatus = 'connecting' | 'online' | 'offline';

const BACKOFF_MS = [1000, 2000, 5000, 10000];

/**
 * Abre uma conexão WebSocket somente leitura com o motor de trading.
 * Nunca envia mensagens. Reconecta sozinho com espera crescente.
 * Retorna uma função que encerra a conexão.
 */
export function connectOffice(
  url: string,
  onMessage: (m: OfficeMessage) => void,
  onStatus: (s: SocketStatus) => void,
): () => void {
  let socket: WebSocket | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const warned = new Set<string>();

  const open = () => {
    if (closed) return;
    onStatus('connecting');
    try {
      socket = new WebSocket(url);
    } catch (err) {
      console.warn('[office] URL de WebSocket inválida', err);
      onStatus('offline');
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      onStatus('online');
    };

    socket.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      const msg = parseMessage(event.data, new Date().toISOString());
      if (!msg) {
        const key = event.data.slice(0, 40);
        if (!warned.has(key) && warned.size < 20) {
          warned.add(key);
          console.warn('[office] mensagem fora do contrato ignorada:', event.data.slice(0, 200));
        }
        return;
      }
      try {
        onMessage(msg);
      } catch (err) {
        // Uma falha visual nunca derruba a conexão.
        console.error('[office] erro ao aplicar mensagem', err);
      }
    };

    socket.onclose = () => {
      socket = null;
      if (closed) return;
      onStatus('offline');
      const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 10000;
      attempt += 1;
      timer = setTimeout(open, delay);
    };

    socket.onerror = () => {
      // onclose vem logo em seguida e cuida da reconexão.
    };
  };

  open();

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    socket?.close();
    socket = null;
  };
}
