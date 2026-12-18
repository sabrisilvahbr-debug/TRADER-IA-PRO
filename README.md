# TRADE AI PRO

Escritório 3D minimalista ligado a um **motor de trading**: agentes em bonecos quadrados operam
cripto com **preços reais da Binance**. O mascote BIDU reage aos alertas de risco e um painel
central mostra o financeiro, sempre com a origem de cada número (PAPER, SIMULATED ou REAL).

> **Por padrão, nenhuma ordem real é enviada** (modo PAPER, sem chave de API). Operar com dinheiro
> real é opcional, roda só no seu computador e só liga com as travas descritas em
> [docs/MODO-REAL.md](docs/MODO-REAL.md). Resultados passados, mesmo em papel, não garantem
> resultados futuros.

## Começar

Requer Node 20.19 ou mais novo.

```bash
npm run install:all   # instala tudo (uma vez)
npm start             # compila o escritório e liga o motor
```

Abra **http://localhost:8787**. O motor roda enquanto o terminal estiver aberto; `Ctrl+C` para e
salva a carteira. Na próxima vez, ele continua de onde parou.

## O que acontece

| Agente | Área | O que faz |
|---|---|---|
| Ana Souza | Trading Floor | BTC/USDT, cruzamento de médias 9/21 em velas de 5 min |
| Bruno Lima | Trading Floor | ETH/USDT, RSI 14 (compra abaixo de 30, vende acima de 55), 5 min |
| Carla Dias | Trading Floor | SOL/USDT, rompimento da máxima de 20 velas, 5 min |
| Diego Alves | Trading Floor | BNB/USDT, cruzamento de médias 9/21, 15 min |
| Elisa Rocha | Trading Floor | XRP/USDT, RSI 14, 5 min |
| Fábio Nunes | Trading Floor | BTC/USDT, rompimento de 20 velas, 15 min |
| Gabi Torres, Hugo Martins | Strategy Lab | testam 90 variações em até 1000 velas históricas reais e aprovam ou reprovam |
| Íris Costa | Risk Control | representa o motor de risco |

- Sinais só na vela **fechada**; compras a mercado no preço de venda do livro (ask), vendas no de
  compra (bid); taxa de 0,1% em cada ponta e lote mínimo reais da Binance.
- Só compra e venda à vista, sem alavancagem e sem venda a descoberto.

### Regras do motor de risco

| Regra | Valor |
|---|---|
| Tamanho por operação | 12% do patrimônio (cerca de 12 USDT com 100 USDT) |
| Posições abertas ao mesmo tempo | até 5 |
| Stop por operação | 2% abaixo da entrada |
| Perda do dia por agente | 2,5% do capital inicial → agente **suspenso** por 2 h (BIDU late) |
| Perda do dia total | 6% → **pausa** novas entradas até a virada do dia (UTC); CAUTELA a partir de 70% |
| Queda desde o pico | 15% → pausa |
| Meta do dia por agente | 3% do valor de uma operação → comemoração |

Saídas (stop e sinal de venda) continuam funcionando mesmo com o sistema pausado.

Com 100 USDT, cada operação é de cerca de 12 USDT: ganhos e perdas são de centavos, e as taxas
pesam bastante.

## Comandos

| Comando | O que faz |
|---|---|
| `npm start` | compila o escritório e liga o motor em http://localhost:8787 |
| `npm run engine` | liga só o motor (usa o escritório já compilado) |
| `npm run reset` | zera a carteira do modo atual (guarda uma cópia da anterior) |
| `npm run configurar` | assistente: escolhe PAPER, TESTNET ou LIVE e grava a chave da Binance no `engine/.env` |
| `npm run panic` | modo TESTNET/LIVE: vende tudo que o robô comprou na Binance e desliga |
| `npm test` | testes do escritório e do motor |
| `npm run dev` | escritório em modo desenvolvimento (http://localhost:5173), conecta em `ws://localhost:8787/office` |
| `npm run mock` | servidor de teste com eventos aleatórios SIMULATED, no lugar do motor |

### Configuração (variáveis de ambiente do motor)

| Variável | Padrão | |
|---|---|---|
| `PAPER_INITIAL_BALANCE` | `100` | saldo inicial em USDT (vale para carteira nova; use `npm run reset`) |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | onde o escritório abre (só no seu computador) |
| `ENGINE_TICK_MS` | `15000` | intervalo entre verificações de preço |

A carteira fica em `engine/data/state.json`. As variáveis também podem ficar no arquivo
`engine/.env` (veja `engine/.env.example`).

## Com dinheiro real (opcional, só no seu computador)

`TRADING_MODE=TESTNET` testa as ordens na rede de teste da Binance; `TRADING_MODE=LIVE` opera na sua
conta. Chave sem saque e presa ao seu IP, teto de capital, stop registrado na própria Binance, frase
de confirmação e `npm run panic` para vender tudo. Para configurar, rode `npm run configurar` (no
Windows, dois cliques em `CONFIGURAR.bat`; depois `INICIAR.bat` liga e `PARAR-TUDO.bat` vende tudo).
Passo a passo: **[docs/MODO-REAL.md](docs/MODO-REAL.md)**.

## Na nuvem (Cloudflare, plano gratuito)

A pasta `cloudflare/` publica tudo na Cloudflare: um **Worker** entrega o escritório e pede a senha,
e um **Durable Object** roda o motor PAPER a cada 15 s, 24 h por dia, guardando a carteira. Na
nuvem o motor é sempre PAPER: dinheiro real só no seu computador. Um
gatilho de 1 em 1 minuto garante que o motor nunca fica parado. O WebSocket usa hibernação, para
caber nos limites gratuitos.

**Publicar pelo painel (atualiza sozinho a cada push no GitHub):**

1. Em [dash.cloudflare.com](https://dash.cloudflare.com): **Workers & Pages → Create → Import a repository**,
   conecte o GitHub e escolha `TRADER-IA-PRO`.
2. Nas configurações de build: **Root directory** vazio (raiz do repositório), **Build command**
   `npm run build`, **Deploy command** `npx wrangler deploy`. Publique. O nome do Worker precisa ser
   `trader-ia-pro` (o mesmo do `wrangler.jsonc`).
3. No Worker `trader-ia-pro`: **Settings → Variables and Secrets → Add**, tipo **Secret**, nome
   `OFFICE_PASSWORD` (mínimo 10 caracteres). Sem ela, o site mostra só uma página pedindo a senha.
4. Abra `https://trader-ia-pro.<seu-subdominio>.workers.dev` e entre com a senha.

**Ou pelo computador:**

```bash
npm run install:all
npx wrangler login
npm run deploy
npx wrangler secret put OFFICE_PASSWORD
```

Testar localmente no runtime da Cloudflare: crie `cloudflare/.dev.vars` (veja `.dev.vars.example`)
e rode `npm run cf:dev`.

O `Dockerfile` e o `railway.json` continuam no repositório para quem preferir um servidor comum
(Railway, Render etc.): lá o motor exige `OFFICE_PASSWORD` e um volume em `/data`.

## Estrutura

```
frontend/        escritório 3D (React, Three.js, React Three Fiber, Zustand, Tailwind)
engine/          motor: dados Binance, estratégias, risco, corretora de papel, servidor
  src/live/      execução na Binance (Testnet/real), travas de segurança, botão de pânico
cloudflare/      Worker + Durable Object para rodar o motor e o escritório na Cloudflare
mock-engine/     servidor de teste com valores SIMULATED
docs/            contrato de eventos, design e plano
```

O formato das mensagens entre motor e escritório está em
[`docs/office3d-event-contract.md`](docs/office3d-event-contract.md).

## Regras do escritório

- Somente leitura: nunca envia ordens nem altera limites. Animações não têm ligação com operações.
- Todo valor mostra a origem (REAL, SIMULATED, PAPER, ESTIMATED ou UNAVAILABLE); o que falta
  aparece como "—". Sem conexão, tudo fica marcado como desatualizado.
- O BIDU só reage. Quem decide é o motor de risco.

## Controles

- **Isométrica** (padrão): arrastar gira pouco, roda do mouse ou pinça aproxima, botão direito move.
- **Livre**: arrastar gira, roda aproxima, botão direito ou dois dedos movem, WASD/setas andam.
- Clique em um agente para ver estratégia, resultado acumulado, histórico e motivo de suspensão.
