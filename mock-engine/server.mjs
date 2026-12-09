// Servidor de TESTE do escritório 3D do TRADE AI PRO.
//
// Ele imita o motor de trading só para conferir a sincronização visual.
// Todos os valores financeiros saem marcados como SIMULATED e o modo é SIMULATION.
// Não é o motor real e não faz parte do build do app.
//
// Uso:  node server.mjs            (eventos aleatórios a cada poucos segundos)
//       MOCK_AUTO=0 node server.mjs (só responde aos gatilhos HTTP abaixo)
//
// Gatilhos (GET):
//   /trigger/suspend?agent=ID&reason=...   limite de risco + suspensão
//   /trigger/resume?agent=ID               retoma o agente
//   /trigger/goal?agent=ID                 meta atingida
//   /trigger/state?agent=ID&state=STATE    muda o estado
//   /trigger/pause  |  /trigger/run        pausa ou retoma o sistema
//   /trigger/snapshot                      reenvia o estado completo

import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const AUTO = process.env.MOCK_AUTO !== '0';
const SRC = 'SIMULATED';

const metric = (value) => ({ value: Math.round(value * 100) / 100, source: SRC });
const now = () => new Date().toISOString();
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const agents = [
  { id: 'ag-ana', name: 'Ana Souza', role: 'Trader sênior', department: 'TRADING', strategy: 'Breakout 15m' },
  { id: 'ag-bruno', name: 'Bruno Lima', role: 'Trader', department: 'TRADING', strategy: 'Mean Reversion' },
  { id: 'ag-carla', name: 'Carla Dias', role: 'Trader', department: 'TRADING', strategy: 'Momentum' },
  { id: 'ag-diego', name: 'Diego Alves', role: 'Scalper', department: 'TRADING', strategy: 'Scalping 1m' },
  { id: 'ag-elisa', name: 'Elisa Rocha', role: 'Trader', department: 'TRADING', strategy: 'Trend Following' },
  { id: 'ag-fabio', name: 'Fábio Nunes', role: 'Trader júnior', department: 'TRADING', strategy: 'Pairs' },
  { id: 'ag-gabi', name: 'Gabi Torres', role: 'Pesquisadora', department: 'STRATEGY', strategy: 'Pesquisa de sinais' },
  { id: 'ag-hugo', name: 'Hugo Martins', role: 'Engenheiro de backtest', department: 'STRATEGY', strategy: 'Backtests' },
  { id: 'ag-iris', name: 'Íris Costa', role: 'Gestora de risco', department: 'RISK', strategy: 'Limites diários' },
].map((a) => ({
  ...a,
  state: a.department === 'STRATEGY' ? 'SIMULATING' : a.department === 'RISK' ? 'ANALYZING' : pick(['WORKING', 'ANALYZING', 'EXECUTING', 'IDLE']),
  tradesAnalyzed: Math.floor(rand(5, 60)),
  pnl: metric(rand(-400, 900)),
}));

const initial = 100000;
let realized = agents.reduce((s, a) => s + a.pnl.value, 0);
let unrealized = 0;
let open = 0;
let closed = 42;
let wins = 25;
let running = 1;
let evaluated = 128;
let status = 'RUNNING';
let tradeSeq = 1;
let simSeq = 1;
const dailyLimit = 1500;

const finance = () => ({
  currency: 'BRL',
  initialBalance: metric(initial),
  currentBalance: metric(initial + realized),
  equity: metric(initial + realized + unrealized),
  realizedPnl: metric(realized),
  unrealizedPnl: metric(unrealized),
  netPnl: metric(realized + unrealized),
  openTrades: metric(open),
  closedTrades: metric(closed),
  winRate: metric((wins / Math.max(1, closed)) * 100),
});

const risk = () => {
  const loss = Math.max(0, -Math.min(0, realized));
  const level = status === 'PAUSED' ? 'PAUSADO' : loss > dailyLimit * 0.7 ? 'CAUTELA' : 'NORMAL';
  return {
    level,
    dailyLoss: metric(loss),
    dailyLossLimit: metric(dailyLimit),
    drawdown: metric(Math.max(0, -unrealized)),
    drawdownLimit: metric(3000),
    message: 'Valores do servidor de teste (SIMULATED)',
  };
};

const services = () => [
  { id: 'engine', name: 'Motor de trading (teste)', status: status === 'PAUSED' ? 'DEGRADED' : 'UP' },
  { id: 'risk', name: 'Motor de risco (teste)', status: 'UP' },
  { id: 'feed', name: 'Feed de mercado (teste)', status: Math.random() < 0.1 ? 'DEGRADED' : 'UP' },
  { id: 'db', name: 'Banco de dados', status: 'UP' },
];

const snapshot = () => ({
  type: 'snapshot',
  ts: now(),
  payload: {
    mode: 'SIMULATION',
    system: { status },
    agents: agents.map(({ ...a }) => a),
    finance: finance(),
    risk: risk(),
    lab: { running, evaluatedTotal: evaluated },
    services: services(),
  },
});

// ------------------------------------------------------------------ transporte

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'trigger') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('TRADE AI PRO — servidor de teste. WebSocket em /office. Valores SIMULATED.\n');
    return;
  }
  const agent = agents.find((a) => a.id === url.searchParams.get('agent')) ?? null;
  const ok = trigger(parts[1], agent, url.searchParams);
  res.writeHead(ok ? 200 : 400, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok }));
});

const wss = new WebSocketServer({ server, path: '/office' });

function send(type, payload) {
  const msg = JSON.stringify({ type, ts: now(), payload });
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
}

wss.on('connection', (socket) => {
  socket.send(JSON.stringify(snapshot()));
  // o escritório é somente leitura: qualquer mensagem recebida é ignorada
  socket.on('message', () => {});
});

// ------------------------------------------------------------------ eventos

const active = () => agents.filter((a) => a.state !== 'SUSPENDED' && a.state !== 'RESTING');

function setState(a, state, reason) {
  a.state = state;
  send('agent.status_changed', { agentId: a.id, state, ...(reason ? { reason } : {}) });
}

function suspend(a, reason = 'Perda diária do agente acima do limite (teste)') {
  if (!a || a.state === 'SUSPENDED') return false;
  send('risk.limit_reached', { agentId: a.id, limit: 'agent_daily_loss', reason, risk: risk() });
  a.state = 'SUSPENDED';
  a.suspendedReason = reason;
  send('agent.suspended', { agentId: a.id, reason });
  return true;
}

function resume(a) {
  if (!a || a.state !== 'SUSPENDED') return false;
  a.state = a.department === 'STRATEGY' ? 'SIMULATING' : 'ANALYZING';
  a.suspendedReason = null;
  send('agent.resumed', { agentId: a.id, state: a.state });
  return true;
}

function trigger(name, agent, params) {
  switch (name) {
    case 'suspend':
      return suspend(agent, params.get('reason') ?? undefined);
    case 'resume':
      return resume(agent);
    case 'goal':
      if (!agent) return false;
      send('agent.status_changed', { agentId: agent.id, state: agent.state, reason: 'GOAL_REACHED' });
      return true;
    case 'state': {
      const st = params.get('state');
      if (!agent || !st) return false;
      setState(agent, st);
      return true;
    }
    case 'pause':
      status = 'PAUSED';
      send('system.status_changed', { status, risk: risk(), services: services() });
      return true;
    case 'run':
      status = 'RUNNING';
      send('system.status_changed', { status, risk: risk(), services: services() });
      return true;
    case 'snapshot':
      send('snapshot', snapshot().payload);
      return true;
    default:
      return false;
  }
}

function randomEvent() {
  if (status !== 'RUNNING') return;
  const pool = active();
  if (!pool.length) return;
  const roll = Math.random();
  const traders = pool.filter((a) => a.department === 'TRADING');
  const lab = pool.filter((a) => a.department === 'STRATEGY');

  if (roll < 0.25) {
    const a = pick(pool);
    const states = a.department === 'STRATEGY' ? ['SIMULATING', 'ANALYZING', 'WORKING'] : ['WORKING', 'ANALYZING', 'EXECUTING', 'WAITING', 'IDLE'];
    setState(a, pick(states.filter((s) => s !== a.state)));
  } else if (roll < 0.35) {
    const a = pick(pool);
    a.state = 'ANALYZING';
    send('agent.started_work', { agentId: a.id, task: `análise ${pick(['BTCUSDT', 'ETHUSDT', 'PETR4', 'VALE3', 'WINFUT'])}`, strategy: a.strategy });
    send('agent.status_changed', { agentId: a.id, state: 'ANALYZING' });
  } else if (roll < 0.47 && lab.length) {
    const a = pick(lab);
    if (Math.random() < 0.5) {
      running += 1;
      send('simulation.started', { simulationId: `sim-${simSeq++}`, agentId: a.id, strategy: pick(['RSI 2', 'Bandas de Bollinger', 'VWAP reversão', 'Rompimento de máxima']), running });
    } else if (running > 0) {
      running -= 1;
      evaluated += 1;
      send('simulation.completed', { simulationId: `sim-${simSeq}`, agentId: a.id, strategy: pick(['RSI 2', 'VWAP reversão', 'Momentum 5m']), approved: Math.random() < 0.4, running, evaluatedTotal: evaluated });
    }
  } else if (roll < 0.66 && traders.length) {
    const a = pick(traders);
    a.tradesAnalyzed += 1;
    open += 1;
    unrealized += rand(-60, 60);
    a.state = 'EXECUTING';
    send('trade.opened', { tradeId: `t-${tradeSeq++}`, agentId: a.id, symbol: pick(['BTCUSDT', 'ETHUSDT', 'PETR4', 'VALE3']), side: pick(['BUY', 'SELL']), finance: finance(), agentStats: { tradesAnalyzed: a.tradesAnalyzed } });
    send('agent.status_changed', { agentId: a.id, state: 'EXECUTING' });
  } else if (roll < 0.86 && traders.length && open > 0) {
    const a = pick(traders);
    const result = rand(-180, 240);
    open -= 1;
    closed += 1;
    if (result > 0) wins += 1;
    realized += result;
    unrealized *= 0.6;
    a.pnl = metric(a.pnl.value + result);
    send('trade.closed', { tradeId: `t-${tradeSeq}`, agentId: a.id, symbol: pick(['BTCUSDT', 'ETHUSDT', 'PETR4']), pnl: metric(result), finance: finance(), agentStats: { pnl: a.pnl } });
  } else if (roll < 0.9) {
    const a = pick(traders.length ? traders : pool);
    send('agent.status_changed', { agentId: a.id, state: a.state, reason: 'GOAL_REACHED' });
  } else if (roll < 0.93) {
    const a = pick(traders.length ? traders : pool);
    if (suspend(a)) setTimeout(() => resume(a), rand(18000, 28000));
  } else if (roll < 0.95) {
    const a = pick(pool);
    a.state = 'RESTING';
    send('agent.status_changed', { agentId: a.id, state: 'RESTING' });
    setTimeout(() => {
      if (a.state === 'RESTING') setState(a, 'IDLE');
    }, rand(14000, 22000));
  }
}

if (AUTO) {
  const loop = () => {
    randomEvent();
    setTimeout(loop, rand(1500, 3500));
  };
  setTimeout(loop, 2000);
}

server.listen(PORT, HOST, () => {
  console.log(`[mock-engine] ws://${HOST}:${PORT}/office  (eventos automáticos: ${AUTO ? 'sim' : 'não'}) — valores SIMULATED`);
});
