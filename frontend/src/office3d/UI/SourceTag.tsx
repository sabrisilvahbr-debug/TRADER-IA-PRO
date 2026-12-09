import { SOURCE_STYLE } from '../labels';
import type { DataSource, Metric } from '../realtime/contract';
import { TONE_COLOR, metricTone } from './format';

/** Etiqueta de origem do dado: REAL, SIMULATED, PAPER, ESTIMATED ou UNAVAILABLE. */
export function SourceTag({ source }: { source: DataSource }) {
  const s = SOURCE_STYLE[source];
  return (
    <span
      className="inline-block shrink-0 rounded border px-1 py-px text-[9px] font-bold leading-none tracking-wide"
      style={{ color: s.color, borderColor: `${s.color}80`, background: `${s.color}1a` }}
      title={source === 'SIMULATED' ? 'Valor simulado — não é dinheiro real' : source === 'UNAVAILABLE' ? 'Valor não informado pelo backend' : undefined}
    >
      {s.label}
    </span>
  );
}

/** Valor + etiqueta de origem. `toned` colore por sinal (lucro/prejuízo). */
export function MetricValue({ metric, text, toned = false, className = '' }: { metric: Metric; text: string; toned?: boolean; className?: string }) {
  const color = metric.value === null ? TONE_COLOR.none : toned ? TONE_COLOR[metricTone(metric)] : undefined;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span className="font-semibold tabular-nums" style={{ color }}>
        {text}
      </span>
      <SourceTag source={metric.source} />
    </span>
  );
}
