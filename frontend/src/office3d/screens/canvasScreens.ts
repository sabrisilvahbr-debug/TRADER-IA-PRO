import type { DataSource, LabInfo, Metric, RiskInfo, ServiceInfo, SystemStatus, TradingMode } from '../realtime/contract';
import { MODE_LABEL, RISK_COLOR, SOURCE_STYLE, SYSTEM_LABEL } from '../labels';
import type { ConnectionStatus, FinanceView } from '../stores/reducer';
import { formatClock, formatCount, formatMoney, formatPercent, metricTone, TONE_COLOR } from '../UI/format';

/**
 * Telas do escritório desenhadas em canvas 2D (vira textura no 3D).
 * Fonte do sistema, sem downloads. Só mostram o que veio do backend.
 */

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const BG = '#0d1524';
const PANEL = '#121d31';
const MUTED = '#7f8ea6';
const TEXT = '#e6edf7';
const BLUE = '#3b82f6';

type Ctx = CanvasRenderingContext2D;

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx: Ctx, s: string, x: number, y: number, size: number, color: string, weight = 600, align: CanvasTextAlign = 'left') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(s, x, y);
}

/** Texto que encolhe até caber na largura. */
function fitText(ctx: Ctx, s: string, x: number, y: number, maxW: number, size: number, color: string, weight = 700, align: CanvasTextAlign = 'left') {
  let sz = size;
  ctx.font = `${weight} ${sz}px ${FONT}`;
  while (ctx.measureText(s).width > maxW && sz > 10) {
    sz -= 2;
    ctx.font = `${weight} ${sz}px ${FONT}`;
  }
  text(ctx, s, x, y, sz, color, weight, align);
}

function tag(ctx: Ctx, source: DataSource, x: number, y: number, size = 13, align: 'left' | 'right' = 'left') {
  const st = SOURCE_STYLE[source];
  ctx.font = `700 ${size}px ${FONT}`;
  const w = ctx.measureText(st.label).width + size;
  const h = size + 8;
  const left = align === 'right' ? x - w : x;
  rr(ctx, left, y - h + 4, w, h, 5);
  ctx.fillStyle = `${st.color}26`;
  ctx.fill();
  ctx.strokeStyle = `${st.color}aa`;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(ctx, st.label, left + size / 2, y - 1, size, st.color, 700);
}

export function drawLogo(ctx: Ctx, x: number, y: number, s: number) {
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = s * 0.08;
  rr(ctx, x, y + s * 0.18, s, s * 0.6, s * 0.12);
  ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(x + s * 0.47, y, s * 0.06, s * 0.18);
  ctx.fillRect(x + s * 0.24, y + s * 0.38, s * 0.14, s * 0.14);
  ctx.fillRect(x + s * 0.62, y + s * 0.38, s * 0.14, s * 0.14);
  ctx.fillStyle = '#22c55e';
  const base = y + s * 1.12;
  [0.25, 0.4, 0.55].forEach((hh, i) => ctx.fillRect(x + s * (0.18 + i * 0.25), base - s * hh, s * 0.16, s * hh));
}

function frame(ctx: Ctx, w: number, h: number, accent = BLUE) {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w, 4);
}

function offline(ctx: Ctx, w: number, h: number, title: string, subtitle: string) {
  text(ctx, title, w / 2, h / 2 + 4, Math.round(h * 0.2), '#94a3b8', 800, 'center');
  text(ctx, subtitle, w / 2, h / 2 + h * 0.2, Math.round(h * 0.075), MUTED, 500, 'center');
}

function staleBand(ctx: Ctx, w: number, h: number, lastMessageAt: number | null) {
  const label = `DESATUALIZADO${lastMessageAt ? ` — último dado às ${formatClock(lastMessageAt)}` : ''}`;
  ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.fillRect(0, h - 30, w, 30);
  text(ctx, label, w / 2, h - 10, 15, '#f59e0b', 700, 'center');
}

// ------------------------------------------------------------------ painel central

export interface CentralData {
  connection: ConnectionStatus;
  hasData: boolean;
  stale: boolean;
  lastMessageAt: number | null;
  systemStatus: SystemStatus | null;
  mode: TradingMode | null;
  finance: FinanceView | null;
}

export const CENTRAL_SIZE = [1024, 256] as const;

function metricCell(ctx: Ctx, label: string, value: string, m: Metric, x: number, y: number, w: number, color = TEXT) {
  rr(ctx, x, y, w, 76, 10);
  ctx.fillStyle = PANEL;
  ctx.fill();
  text(ctx, label.toUpperCase(), x + 12, y + 22, 13, MUTED, 700);
  tag(ctx, m.source, x + w - 10, y + 23, 11, 'right');
  fitText(ctx, value, x + 12, y + 60, w - 24, 26, m.value === null ? '#64748b' : color, 700);
}

export function drawCentralPanel(ctx: Ctx, d: CentralData) {
  const [W, H] = CENTRAL_SIZE;
  frame(ctx, W, H);
  drawLogo(ctx, 26, 30, 58);
  text(ctx, 'TRADE AI PRO', 100, 66, 30, TEXT, 800);

  if (!d.hasData || !d.finance) {
    text(ctx, d.connection === 'unconfigured' ? 'Backend não configurado' : 'Sem dados do backend', 100, 92, 16, MUTED, 500);
    offline(ctx, W, H + 40, 'OFFLINE', 'Nenhum valor é exibido sem o motor de trading conectado');
    return;
  }

  const f = d.finance;
  const status = d.connection !== 'online' ? 'OFFLINE' : d.systemStatus ? SYSTEM_LABEL[d.systemStatus].toUpperCase() : '—';
  const statusColor = d.connection !== 'online' ? '#94a3b8' : d.systemStatus === 'RUNNING' ? '#22c55e' : '#f59e0b';
  ctx.fillStyle = statusColor;
  ctx.beginPath();
  ctx.arc(108, 98, 6, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, status, 122, 104, 17, statusColor, 700);
  if (d.mode) {
    const modeColor = d.mode === 'LIVE' ? '#ef4444' : d.mode === 'PAPER' ? '#38bdf8' : '#a78bfa';
    rr(ctx, 26, 128, 150, 34, 8);
    ctx.fillStyle = `${modeColor}22`;
    ctx.fill();
    ctx.strokeStyle = modeColor;
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, `MODO ${MODE_LABEL[d.mode]}`, 101, 151, 15, modeColor, 800, 'center');
  }

  // destaque: resultado líquido
  const tone = metricTone(f.netPnl);
  rr(ctx, 300, 24, 330, 172, 14);
  ctx.fillStyle = PANEL;
  ctx.fill();
  text(ctx, 'RESULTADO LÍQUIDO', 322, 62, 18, MUTED, 700);
  tag(ctx, f.netPnl.source, 608, 63, 13, 'right');
  fitText(ctx, formatMoney(f.netPnl, f.currency, true), 322, 138, 290, 50, TONE_COLOR[tone], 800);
  text(ctx, `Realizado ${formatMoney(f.realizedPnl, f.currency, true)}`, 322, 172, 15, MUTED, 600);

  const cellW = 170;
  metricCell(ctx, 'Saldo atual', formatMoney(f.currentBalance, f.currency), f.currentBalance, 648, 24, cellW);
  metricCell(ctx, 'Patrimônio', formatMoney(f.equity, f.currency), f.equity, 828, 24, cellW);
  metricCell(ctx, 'Ops. abertas', formatCount(f.openTrades), f.openTrades, 648, 112, cellW);
  metricCell(ctx, 'Taxa de acerto', formatPercent(f.winRate), f.winRate, 828, 112, cellW);

  if (d.stale || d.connection !== 'online') staleBand(ctx, W, H, d.lastMessageAt);
}

// ------------------------------------------------------------------ risco

export const RISK_SIZE = [512, 224] as const;

export function drawRiskPanel(ctx: Ctx, d: { online: boolean; hasData: boolean; risk: RiskInfo | null; currency: string | null }) {
  const [W, H] = RISK_SIZE;
  frame(ctx, W, H, '#dc4b4b');
  text(ctx, 'RISK CONTROL', 20, 38, 22, TEXT, 800);
  if (!d.hasData) {
    offline(ctx, W, H + 30, 'OFFLINE', 'Sem dados de risco');
    return;
  }
  if (!d.risk) {
    text(ctx, 'Nível de risco não informado', 20, 100, 20, MUTED, 600);
    return;
  }
  const color = RISK_COLOR[d.risk.level];
  rr(ctx, W - 190, 14, 172, 40, 9);
  ctx.fillStyle = `${color}26`;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  text(ctx, d.risk.level, W - 104, 42, 22, color, 800, 'center');

  const loss = d.risk.dailyLoss;
  const limit = d.risk.dailyLossLimit;
  text(ctx, 'PERDA DO DIA / LIMITE', 20, 92, 15, MUTED, 700);
  fitText(ctx, `${formatMoney(loss, d.currency)} / ${formatMoney(limit, d.currency)}`, 20, 126, W - 40, 26, TEXT, 700);
  // barra só aparece se os dois valores existem
  if (loss?.value != null && limit?.value) {
    const ratio = Math.min(1, Math.abs(loss.value) / Math.abs(limit.value));
    rr(ctx, 20, 142, W - 40, 16, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    rr(ctx, 20, 142, Math.max(16, (W - 40) * ratio), 16, 8);
    ctx.fillStyle = ratio >= 1 ? '#ef4444' : ratio >= 0.7 ? '#f59e0b' : '#22c55e';
    ctx.fill();
  }
  if (loss) tag(ctx, loss.source, 20, 190, 12);
  if (d.risk.message) fitText(ctx, d.risk.message, 150, 189, W - 170, 15, '#cbd5e1', 500);
  if (!d.online) staleBand(ctx, W, H, null);
}

// ------------------------------------------------------------------ laboratório

export const LAB_SIZE = [576, 208] as const;

export function drawLabPanel(ctx: Ctx, d: { online: boolean; hasData: boolean; lab: LabInfo | null; simulating: number }) {
  const [W, H] = LAB_SIZE;
  frame(ctx, W, H, '#6366f1');
  text(ctx, 'STRATEGY LAB — SIMULAÇÕES', 20, 38, 20, TEXT, 800);
  if (!d.hasData) {
    offline(ctx, W, H + 30, 'OFFLINE', 'Sem dados de simulação');
    return;
  }
  const running = d.lab?.running ?? null;
  const box = (x: number, label: string, value: string, color: string) => {
    rr(ctx, x, 60, 170, 108, 12);
    ctx.fillStyle = PANEL;
    ctx.fill();
    text(ctx, label, x + 14, 88, 14, MUTED, 700);
    text(ctx, value, x + 14, 146, 46, color, 800);
  };
  box(20, 'TESTES ATIVOS', running === null ? '—' : String(running), running ? '#818cf8' : '#94a3b8');
  box(202, 'AVALIADAS', formatCount(d.lab?.evaluatedTotal ?? null), TEXT);
  box(384, 'AGENTES SIMULANDO', String(d.simulating), d.simulating ? '#818cf8' : '#94a3b8');
  if (running) {
    ctx.fillStyle = '#818cf8';
    ctx.beginPath();
    ctx.arc(W - 30, 30, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  if (!d.online) staleBand(ctx, W, H, null);
}

// ------------------------------------------------------------------ servidores

export const SERVER_SIZE = [384, 216] as const;

export function drawServerPanel(ctx: Ctx, d: { connection: ConnectionStatus; services: ServiceInfo[] }) {
  const [W, H] = SERVER_SIZE;
  frame(ctx, W, H, '#475569');
  text(ctx, 'SERVER ROOM', 16, 34, 18, TEXT, 800);
  const online = d.connection === 'online';
  const c = online ? '#22c55e' : d.connection === 'connecting' ? '#f59e0b' : '#ef4444';
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.arc(24, 62, 7, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, online ? 'CONEXÃO ONLINE' : d.connection === 'connecting' ? 'CONECTANDO…' : 'OFFLINE', 40, 68, 17, c, 800);
  if (!d.services.length) {
    text(ctx, online ? 'Serviços não informados' : 'Sem dados', 16, 110, 15, MUTED, 600);
    return;
  }
  const colors = { UP: '#22c55e', DEGRADED: '#f59e0b', DOWN: '#ef4444' } as const;
  d.services.slice(0, 5).forEach((s, i) => {
    const y = 102 + i * 23;
    ctx.fillStyle = online ? colors[s.status] : '#64748b';
    ctx.fillRect(16, y - 11, 10, 10);
    fitText(ctx, s.name, 34, y, W - 130, 15, online ? '#cbd5e1' : '#64748b', 600);
    text(ctx, online ? s.status : '—', W - 16, y, 14, online ? colors[s.status] : '#64748b', 700, 'right');
  });
}

// ------------------------------------------------------------------ placas e tela dos monitores

export function drawSign(ctx: Ctx, w: number, h: number, label: string, color: string) {
  ctx.clearRect(0, 0, w, h);
  rr(ctx, 2, 2, w - 4, h - 4, 12);
  ctx.fillStyle = 'rgba(10, 16, 28, 0.88)';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  fitText(ctx, label, w / 2, h / 2 + h * 0.17, w - 30, Math.round(h * 0.48), color, 800, 'center');
}

/** Textura neutra dos monitores: o tom vem da cor da instância (estado/resultado do agente). */
export function drawMonitorScreen(ctx: Ctx, w: number, h: number) {
  ctx.fillStyle = '#0a0f18';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let y = h * 0.25; y < h; y += h * 0.25) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  const bars = [0.35, 0.5, 0.42, 0.62, 0.55, 0.7, 0.66, 0.82];
  const bw = w / (bars.length * 1.6);
  bars.forEach((b, i) => {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(w * 0.08 + i * bw * 1.55, h * (0.92 - b * 0.8), bw, h * b * 0.8);
  });
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillRect(w * 0.08, h * 0.08, w * 0.3, h * 0.06);
}

export function drawFloorLogo(ctx: Ctx, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  const s = h * 0.62;
  drawLogo(ctx, w / 2 - s / 2, h * 0.1, s);
}

export function drawPaw(ctx: Ctx, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(226,232,240,0.85)';
  const cx = w / 2;
  const cy = h * 0.6;
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.2, h * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  [
    [-0.24, -0.2],
    [-0.08, -0.32],
    [0.08, -0.32],
    [0.24, -0.2],
  ].forEach(([dx, dy]) => {
    ctx.beginPath();
    ctx.ellipse(cx + dx! * w, cy + dy! * h, w * 0.07, h * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}
