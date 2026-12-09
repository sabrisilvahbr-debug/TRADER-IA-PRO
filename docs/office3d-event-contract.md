# Contrato de eventos do escritório 3D

O escritório é **somente leitura**: ele abre um WebSocket (`VITE_OFFICE_WS_URL`), recebe
mensagens JSON e nunca envia nada. Animações não têm nenhuma ligação com autorização de
operações.

## Envelope

```json
{ "type": "agent.suspended", "ts": "2026-12-09T15:04:05.000Z", "payload": { ... } }
```

- `type`: um dos tipos abaixo. Tipos desconhecidos são ignorados.
- `ts`: horário ISO do evento (opcional; sem ele vale o horário de recebimento).
- `payload`: objeto. Mensagem sem payload válido é descartada inteira.

## Valores financeiros

Todo valor financeiro é um `Metric`:

```json
{ "value": 1234.56, "source": "REAL" }
```

`source` ∈ `REAL`, `SIMULATED`, `PAPER`, `ESTIMATED`, `UNAVAILABLE`.
Valor ausente, nulo, não numérico ou com origem desconhecida vira `UNAVAILABLE` e aparece
como "—". O escritório nunca calcula nem estima valores.

`winRate` é percentual de 0 a 100. `currency` é o código da moeda, de 3 a 5 letras (ex.: `BRL`, `USD`, `USDT`);
sem ele, os valores aparecem sem símbolo de moeda.

## `snapshot` (obrigatório ao conectar)

Estado completo. Pode ser reenviado a qualquer momento; agentes ausentes do novo snapshot
somem da tela.

```json
{
  "type": "snapshot",
  "payload": {
    "mode": "PAPER",
    "system": { "status": "RUNNING" },
    "agents": [
      {
        "id": "ag-1",
        "name": "Ana",
        "role": "Trader",
        "department": "TRADING",
        "state": "ANALYZING",
        "strategy": "Breakout 15m",
        "tradesAnalyzed": 12,
        "pnl": { "value": 150.0, "source": "PAPER" },
        "lastEvent": "Analisando BTCUSDT",
        "suspendedReason": null
      }
    ],
    "finance": {
      "currency": "BRL",
      "initialBalance": { "value": 100000, "source": "PAPER" },
      "currentBalance": { "value": 100150, "source": "PAPER" },
      "equity": { "value": 100180, "source": "PAPER" },
      "realizedPnl": { "value": 150, "source": "PAPER" },
      "unrealizedPnl": { "value": 30, "source": "PAPER" },
      "netPnl": { "value": 180, "source": "PAPER" },
      "openTrades": { "value": 1, "source": "PAPER" },
      "closedTrades": { "value": 8, "source": "PAPER" },
      "winRate": { "value": 62.5, "source": "PAPER" }
    },
    "risk": {
      "level": "NORMAL",
      "dailyLoss": { "value": 0, "source": "PAPER" },
      "dailyLossLimit": { "value": 1500, "source": "PAPER" },
      "drawdown": { "value": 0, "source": "PAPER" },
      "drawdownLimit": { "value": 3000, "source": "PAPER" },
      "message": null
    },
    "lab": { "running": 1, "evaluatedTotal": 128 },
    "services": [{ "id": "engine", "name": "Motor", "status": "UP" }]
  }
}
```

Enums:

| Campo | Valores |
|---|---|
| `mode` | `SIMULATION`, `PAPER`, `LIVE` |
| `system.status` | `RUNNING`, `PAUSED`, `DEGRADED`, `STOPPED` |
| `department` | `TRADING`, `STRATEGY`, `RISK` |
| `state` | `IDLE`, `ANALYZING`, `SIMULATING`, `WORKING`, `EXECUTING`, `WAITING`, `RESTING`, `SUSPENDED` |
| `risk.level` | `NORMAL`, `CAUTELA`, `PAUSADO` |
| `services[].status` | `UP`, `DEGRADED`, `DOWN` |

Campos opcionais podem faltar. Agentes inválidos (sem `id`, departamento ou estado válido)
são descartados um a um, sem derrubar o snapshot.

## Eventos

| Tipo | Payload | Efeito no escritório |
|---|---|---|
| `agent.status_changed` | `agentId`, `state`, `reason?`, `activity?` | Muda estado e animação. `reason: "GOAL_REACHED"` dispara comemoração do agente e do BIDU. `state: "SUSPENDED"` com `reason` grava o motivo. |
| `agent.started_work` | `agentId`, `task?`, `strategy?` | Console "X iniciou …", atualiza estratégia. |
| `agent.suspended` | `agentId`, `reason` | Estado SUSPENDED, BIDU late uma vez, agente vai ao descanso, perfil mostra o motivo. |
| `agent.resumed` | `agentId`, `state?` | Volta à mesa (estado informado, ou IDLE). |
| `simulation.started` | `simulationId`, `agentId?`, `strategy?`, `running?` | Contador de testes ativos. |
| `simulation.completed` | `simulationId`, `agentId?`, `strategy?`, `approved?`, `running?`, `evaluatedTotal?` | "Estratégia aprovada/reprovada". O total avaliado só muda se o backend enviar. |
| `trade.opened` | `tradeId`, `symbol`, `side` (`BUY`/`SELL`), `agentId?`, `finance?`, `agentStats?` | Console e painel financeiro. |
| `trade.closed` | `tradeId`, `symbol`, `agentId?`, `pnl?`, `finance?`, `agentStats?` | Console com resultado e origem, painel financeiro. |
| `risk.limit_reached` | `limit`, `reason`, `agentId?`, `risk?` | Alerta no console e no painel de risco; BIDU late (no máximo uma vez a cada 4 s). |
| `system.status_changed` | `status?`, `mode?`, `risk?`, `services?` | Barra superior, console ("Sistema pausado"), sala de servidores. |

`finance` nos eventos de operação é parcial: só os campos enviados são atualizados.
`agentStats` aceita `tradesAnalyzed` e `pnl` (resultado acumulado do agente).

## Conexão

- Sem `VITE_OFFICE_WS_URL`: OFFLINE, escritório vazio, BIDU dormindo.
- Conexão caiu: OFFLINE; os últimos dados ficam na tela em cinza com o horário do último
  recebimento. Reconexão automática (1 s, 2 s, 5 s, 10 s). Ao reconectar, o backend deve
  mandar um novo `snapshot`.
