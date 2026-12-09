# TRADE AI PRO — Escritório 3D minimalista (design)

Data: 2026-12-09 · Status: aprovado pela usuária em 2026-12-09

## Intenção

Um escritório 3D compacto, low-poly, com cara de jogo de gerenciamento, que é a
representação visual do motor de trading. Bonecos quadrados trabalham em cinco áreas
(Trading Floor, Strategy Lab, Risk Control, Server Room, Pet Area), o mascote BIDU
circula pelo ambiente e um painel central mostra o financeiro. A imagem de referência
enviada é a direção visual obrigatória.

## Objetivos

- Ambiente 3D funcional dentro da aplicação, com duas câmeras (isométrica e livre).
- Estados e animações dos agentes acompanham o que o backend envia.
- Painel financeiro, console de eventos, perfil do agente e painel de risco sincronizados.
- Leve em PC comum e celular.

## Não-objetivos

- Execução LIVE (o modo LIVE só aparece como etiqueta).
- Telas de Estratégias, Simulações, Operações e Relatórios (aparecem como "em breve").
- O motor de trading em si (o repositório está vazio; só existe o servidor de teste).

## Anti-objetivos (falha mesmo que funcione)

- Qualquer número financeiro que não veio do backend.
- Dado simulado apresentado como dinheiro real.
- Visual futurista: neon em excesso, hologramas, partículas, pós-processamento.
- Animação ligada à autorização de operações. O frontend só lê; nunca envia comandos.
- Uma falha no 3D derrubar a interface ou interferir no motor.

## Abordagens consideradas

1. **Vite + React SPA em `frontend/` (escolhida).** Tela única em tempo real, Three.js só
   roda no navegador, estrutura `frontend/src/office3d/` pedida na especificação.
2. Next.js: SSR e rotas não ajudam uma cena WebGL em tempo real e o 3D teria que ser
   carregado só no cliente de qualquer forma.
3. Encaixar no TRADER-SIGNALS-IA: descartado, a usuária indicou este repositório.

## Decisões

- **Stack:** React 19, TypeScript estrito, three, @react-three/fiber 9, drei 10, Zustand 5,
  Tailwind 4, Vitest.
- **Geometria:** só caixas e poucos cilindros criados no código; geometrias e materiais
  compartilhados; mesas, cadeiras, monitores e telas em InstancedMesh; Lambert.
- **Texto no 3D:** painéis desenhados em CanvasTexture com fonte do sistema (sem download).
- **Nomes dos agentes:** uma única camada DOM projetada pela cena a cada quadro (o `Html` do
  drei criava uma raiz React por etiqueta e perdia o conteúdo da primeira).
- **Luz:** uma hemisférica + uma direcional com sombra 1024 (desligada no celular).
  Faixas azuis são materiais básicos, sem luzes extras. Sem tone mapping.
- **Renderização controlada:** `frameloop="demand"` com limitador (60 fps desktop,
  30 fps celular) e DPR adaptativo.
- **Carregamento progressivo:** a interface aparece na hora; a cena 3D é carregada sob demanda.
- **Isolamento de falhas:** ErrorBoundary em volta do Canvas; sem WebGL, a interface continua.

## Contrato de dados

Mensagens JSON `{ type, ts, payload }` por WebSocket (`VITE_OFFICE_WS_URL`).

- `snapshot`: estado completo (modo, sistema, agentes, financeiro, risco, laboratório,
  serviços). Pode ser reenviado a qualquer momento.
- Os 10 eventos: `agent.status_changed`, `agent.started_work`, `agent.suspended`,
  `agent.resumed`, `simulation.started`, `simulation.completed`, `trade.opened`,
  `trade.closed`, `risk.limit_reached`, `system.status_changed`.
- Meta atingida: `agent.status_changed` com `reason: "GOAL_REACHED"`.
- Todo valor financeiro é `{ value: number | null, source: REAL | SIMULATED | PAPER |
  ESTIMATED | UNAVAILABLE }`. Ausente ou nulo → "—" com UNAVAILABLE.
- Mensagens inválidas são descartadas sem afetar o resto.

## Estados de conexão

- Sem URL configurada ou sem conexão: **OFFLINE**. Mesas vazias, monitores apagados, BIDU
  dormindo, painel central mostra OFFLINE.
- Conexão caiu depois de receber dados: agentes ficam em cinza com o último estado; valores
  ficam marcados como desatualizados com o horário do último dado. Nada é extrapolado.

## Layout (metros, piso 18 × 11,5)

Parede do fundo em z = −6 e parede esquerda em x = −9; câmera vem da frente-direita como
na referência. Risk Control no canto fundo-esquerdo (vidro avermelhado), painel central
na parede do fundo, Strategy Lab no fundo-direito (vidro azulado), Trading Floor no centro
(2 fileiras × 3 mesas voltadas para o painel), Server Room na lateral esquerda, sala de
descanso com sofá na frente-esquerda, Pet Area na frente-direita, tapete com o logo na
frente-centro. Corredores formam um grafo simples usado por agentes e pelo BIDU.

## Agentes

- Boneco de caixas (cabeça, cabelo, corpo, braços e pernas articulados nos ombros/quadris).
  Camisa com cor do departamento, cabelo e pele variando por agente, etiqueta com nome e
  ponto de estado.
- Assento atribuído de forma estável por departamento; excedentes ficam em pé perto da área.
- IDLE/ANALYZING/SIMULATING/WORKING/EXECUTING/WAITING: sentado, com ritmo de digitação e
  movimento de cabeça diferentes por estado. RESTING e SUSPENDED: levanta, caminha devagar
  até o sofá e senta. Volta à mesa quando o estado muda.
- Suspensão: estado SUSPENDED → BIDU late uma vez (balão "AU!") → para de digitar →
  caminha até o descanso → perfil mostra o motivo.
- Meta atingida: braços para cima por ~1,5 s; BIDU abana o rabo.
- Clique abre o perfil lateral (nome, cargo, departamento, estado, estratégia, operações
  analisadas, resultado acumulado com origem, histórico, último evento).

## BIDU

Golden retriever de caixas. Estados: dormindo, deitado, sentado, caminhando, abanando,
latindo, brincando. Offline dorme na caminha. Online alterna descanso e passeios pelos
corredores. Reage a limite de risco (late uma vez, com intervalo mínimo) e a meta
(abana e pula). Não decide nada.

## Interface

Barra superior (logo, status, modo, saldo, relógio, configurações), menu lateral (Escritório,
Agentes e Gerenciamento de risco funcionam; demais "em breve"), console inferior com os
últimos eventos, HUD financeiro com os 10 indicadores e suas origens (recolhido por padrão),
perfil do agente, painel de risco, alternância de câmera com zoom e recentralizar.

## Servidor de teste (`mock-engine/`)

Node + ws. Envia snapshot e eventos aleatórios com todos os valores SIMULATED e modo
SIMULATION. Rotas HTTP para disparar suspensão, retomada, meta e pausa em testes.
Não faz parte do build do app.

## Verificação

Build e typecheck, testes Vitest (reducer, validação, grafo de caminhos, atribuição de
assentos), capturas no Chrome em 1440×900 e 390×844, as duas câmeras e o fluxo de
suspensão com o servidor de teste.

## Deixado para quem implementa

Tons exatos, proporções dos bonecos, tempos das animações e enquadramento das câmeras,
ajustados olhando as capturas.
