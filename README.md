# TRADE AI PRO

Escritório 3D minimalista que representa o motor de trading: agentes em bonecos quadrados
trabalhando em cinco áreas (Trading Floor, Strategy Lab, Risk Control, Server Room e Pet Area),
o mascote BIDU e um painel financeiro central. Tudo o que aparece vem do backend.

## Estrutura

```
frontend/        app React + Three.js (escritório 3D)
  src/office3d/  cena, personagens, BIDU, câmeras, interface, store e conexão
mock-engine/     servidor de TESTE que imita o motor (valores SIMULATED)
docs/            contrato de eventos, design e plano
```

## Rodar

Requer Node 20.19 ou mais novo.

```bash
npm run install:all          # instala frontend e servidor de teste
npm run dev                  # abre o escritório em http://localhost:5173
```

Sem backend configurado o escritório fica **OFFLINE** (mesas vazias, BIDU dormindo) e nenhum
valor é exibido.

### Com o servidor de teste

```bash
cp frontend/.env.example frontend/.env.local
# edite frontend/.env.local:  VITE_OFFICE_WS_URL=ws://localhost:8787/office

npm run mock                 # em um terminal
npm run dev                  # em outro
```

O servidor de teste envia agentes, operações e simulações aleatórias, **todos marcados como
SIMULATED** e em modo SIMULATION. Para testar um fluxo específico:

```bash
MOCK_AUTO=0 npm run mock     # sem eventos aleatórios
curl "localhost:8787/trigger/suspend?agent=ag-ana"   # limite de risco + suspensão
curl "localhost:8787/trigger/resume?agent=ag-ana"
curl "localhost:8787/trigger/goal?agent=ag-bruno"    # meta atingida
curl "localhost:8787/trigger/pause"                  # sistema pausado
```

### Com o motor real

Defina `VITE_OFFICE_WS_URL` com o endereço WebSocket do motor. O formato das mensagens está em
[`docs/office3d-event-contract.md`](docs/office3d-event-contract.md). Ao conectar, o motor deve
mandar um `snapshot` com o estado completo.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` | typecheck + build de produção em `frontend/dist` |
| `npm test` | testes (reducer, validação de mensagens, caminhos, assentos, formatação) |
| `npm run mock` | servidor de teste em `ws://localhost:8787/office` |

## Regras do escritório

- Somente leitura: nunca envia ordens nem altera limites. O modo LIVE é só uma etiqueta.
- Nenhum número financeiro sem origem: todo valor mostra REAL, SIMULATED, PAPER, ESTIMATED ou
  UNAVAILABLE; o que falta aparece como "—".
- O BIDU só reage (late em limite de risco, comemora meta). Quem decide é o motor de risco.
- Uma falha na cena 3D não derruba a interface nem a conexão.

## Controles

- **Isométrica** (padrão): arrastar gira pouco, roda do mouse/pinça aproxima, botão direito move.
- **Livre**: arrastar gira, roda aproxima, botão direito ou dois dedos movem, WASD/setas andam.
- Clique em um agente para abrir o perfil. Botões de zoom e recentralizar no canto inferior.
- Configurações: qualidade gráfica (automática, alta, leve) e nomes sobre os agentes.

## Desempenho

Geometrias em caixas criadas no código e compartilhadas, mesas/cadeiras/monitores
instanciados, uma luz direcional com sombra 1024 (desligada no celular), sem partículas
e sem pós-processamento, renderização limitada a 60 fps (30 no celular), DPR adaptativo e
a cena 3D carregada depois da interface.
