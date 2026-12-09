import type { Metric } from '../realtime/contract';

const DASH = '—';

const moneyFormatters = new Map<string, (n: number) => string>();
const plain = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Moeda ISO (BRL, USD) usa o símbolo; códigos de cripto (USDT) vão depois do número. */
function moneyFormatter(currency: string | null): (n: number) => string {
  const key = currency ?? '';
  let f = moneyFormatters.get(key);
  if (!f) {
    if (!currency) f = (n) => plain.format(n);
    else {
      try {
        const intl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency });
        f = (n) => intl.format(n);
      } catch {
        f = (n) => `${plain.format(n)} ${currency}`;
      }
    }
    moneyFormatters.set(key, f);
  }
  return f;
}

export function formatMoney(m: Metric | undefined, currency: string | null, withSign = false): string {
  if (!m || m.value === null) return DASH;
  const text = moneyFormatter(currency)(m.value);
  return withSign && m.value > 0 ? `+${text}` : text;
}

export function formatPercent(m: Metric | undefined): string {
  if (!m || m.value === null) return DASH;
  return `${m.value.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`;
}

export function formatCount(m: Metric | number | null | undefined): string {
  if (m === null || m === undefined) return DASH;
  const v = typeof m === 'number' ? m : m.value;
  return v === null ? DASH : Math.round(v).toLocaleString('pt-BR');
}

export type Tone = 'profit' | 'loss' | 'neutral' | 'none';

export function metricTone(m: Metric | undefined): Tone {
  if (!m || m.value === null) return 'none';
  if (m.value > 0) return 'profit';
  if (m.value < 0) return 'loss';
  return 'neutral';
}

export const TONE_COLOR: Record<Tone, string> = {
  profit: '#22c55e',
  loss: '#ef4444',
  neutral: '#e2e8f0',
  none: '#64748b',
};

export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatTs(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '--:--:--';
  return formatClock(t);
}
