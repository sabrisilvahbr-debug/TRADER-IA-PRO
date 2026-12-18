# Operar com dinheiro real (no seu computador)

> **Leia antes.** Robô de trading pode perder dinheiro, e pode perder rápido. As estratégias deste
> projeto são simples, e o resultado no modo PAPER **não garante** resultado com dinheiro real
> (no real existem atraso, preço que escorrega e taxas). Use só um valor que você aceita perder
> inteiro. Isto não é recomendação de investimento, e quem escreveu o código não é consultor
> financeiro.

O modo real roda **só no seu computador**, nunca na Cloudflare: lá o escritório continua em PAPER.
O caminho é sempre o mesmo: **PAPER → TESTNET (dinheiro de mentira) → LIVE (dinheiro real)**.

## O que protege o seu dinheiro

| Trava | Como funciona |
|---|---|
| Chave só sua | Você cria a chave na Binance e cola no arquivo `engine/.env`, que fica só no seu computador e nunca vai para o GitHub. Ninguém mais vê a chave. |
| Sem saque | O robô confere a chave ao ligar e **se recusa a funcionar** se ela permitir saque ou transferência, ou se não estiver presa ao IP do seu computador. |
| Teto de capital | `MAX_CAPITAL_USDT` (de 50 a 1000). O robô nunca usa mais que isso, mesmo que a sua conta tenha mais. |
| Stop registrado na Binance | Toda compra recebe na hora uma ordem de stop (2% abaixo da entrada) **na própria Binance**. Se o seu computador desligar ou a internet cair, o stop continua lá. |
| Só mexe no que é dele | Vende só as moedas que ele comprou. Suas outras moedas e ordens não são tocadas (as ordens do robô levam um identificador interno começando com `tap-`). |
| Ordem sem resposta | Se a internet falhar no meio de uma ordem, o robô confere na Binance o que aconteceu antes de fazer qualquer outra coisa (não compra duas vezes). |
| Um robô por vez | Não deixa ligar dois robôs na mesma conta. |
| Confirmação escrita | O modo real só liga com a frase `EU ENTENDO QUE POSSO PERDER DINHEIRO` escrita por você no `engine/.env`, e espera 10 segundos antes de começar. |
| Botão de pânico | `npm run panic` vende tudo que o robô comprou e desliga. |
| Regras de risco | As mesmas do PAPER: 12% do capital por operação, até 5 posições, agente suspenso ao perder 2,5% no dia, pausa geral com 6% de perda no dia ou 15% de queda desde o pico. |

## Passo 1: atualize o projeto

No terminal, dentro da pasta do projeto:

```bash
git pull
npm run install:all
```

## Passo 2: teste na Testnet (dinheiro de mentira)

A Testnet é uma Binance de teste: as ordens são de verdade, o dinheiro não. Os preços de lá são
diferentes dos reais, então os resultados não importam. O objetivo é ver o caminho todo funcionando
no seu computador: compra, stop registrado, venda e botão de pânico.

1. Abra **https://testnet.binance.vision** e clique em **Log In with GitHub** (crie uma conta no
   GitHub se não tiver).
2. Clique em **Generate HMAC_SHA256 Key**, dê um nome e copie a **API Key** e a **Secret Key**.
   A Secret aparece uma vez só.
3. Crie o seu arquivo de configuração copiando o exemplo:
   - Windows: `copy engine\.env.example engine\.env`
   - Mac/Linux: `cp engine/.env.example engine/.env`
4. Abra `engine/.env` num editor de texto (Bloco de Notas serve) e preencha:
   ```
   TRADING_MODE=TESTNET
   BINANCE_TESTNET_API_KEY=cole-a-api-key-aqui
   BINANCE_TESTNET_API_SECRET=cole-a-secret-aqui
   ```
5. Ligue: `npm start`. O terminal mostra **Binance TESTNET** e o escritório (http://localhost:8787)
   mostra o modo **SIMULATION** com valores **SIMULATED**.
6. Deixe rodando até aparecer no terminal uma linha `[TESTNET] COMPRA ... stop ...`. Pode demorar
   (depende do sinal das estratégias).
7. Teste o pânico: abra **outro** terminal na pasta do projeto e rode `npm run panic`. O robô vende
   tudo e desliga. Depois apague o arquivo `engine/data/PARAR` para poder ligar de novo:
   - Windows: `del engine\data\PARAR`
   - Mac/Linux: `rm engine/data/PARAR`

Se aparecer qualquer erro, copie o que o terminal mostrou e mande para análise antes de seguir.

## Passo 3: crie a chave da sua conta real

No site da Binance (ou no app): **Perfil → Gerenciamento de API (API Management) → Criar API**.

1. Escolha **Gerada pelo sistema (System generated)**, dê um nome (por exemplo `trade-ai-pro`) e
   confirme com a verificação em duas etapas.
2. Em **restrições de API**, deixe marcado **só**:
   - **Habilitar leitura** (Enable Reading)
   - **Habilitar Spot e Margem** (Enable Spot & Margin Trading)

   **Não marque** saques (Withdrawals), transferência interna, futuros, margem ou opções.
3. Marque **Restringir acesso somente a IPs confiáveis** (Restrict access to trusted IPs only) e
   coloque o IP do seu computador. Para descobrir o IP, abra https://api.ipify.org no navegador
   do computador onde o robô vai rodar.
4. Copie a **API Key** e a **Secret Key**.
5. Deixe na **carteira Spot** pelo menos o valor do teto em **USDT livre** (por exemplo, 50 USDT).

> Se a sua internet trocar de IP (comum em internet residencial), a Binance passa a recusar a chave
> e o robô mostra "chave recusada". As posições abertas continuam protegidas pelo stop. Basta
> atualizar o IP na chave, na Binance.

## Passo 4: ligue o modo real

Edite `engine/.env`:

```
TRADING_MODE=LIVE
BINANCE_API_KEY=cole-a-api-key-real
BINANCE_API_SECRET=cole-a-secret-real
MAX_CAPITAL_USDT=50
LIVE_CONFIRMATION=EU ENTENDO QUE POSSO PERDER DINHEIRO
```

Rode `npm start`. Aparece um aviso em vermelho e o robô espera 10 segundos (Ctrl+C para desistir).
Depois ele confere a chave, o saldo e as regras da Binance, e só então começa. No escritório, o modo
fica **LIVE** e os valores ficam marcados **REAL**.

O computador precisa ficar ligado e conectado para o robô abrir e fechar operações. Se ele desligar,
nada novo acontece, e as posições abertas continuam com o stop na Binance.

## Como parar

| Quero... | Faça |
|---|---|
| Desligar o robô e manter as posições (protegidas pelo stop na Binance) | `Ctrl+C` no terminal do robô |
| Vender tudo que o robô comprou e desligar | `npm run panic` em outro terminal |
| Parar sem o computador (pelo celular) | Primeiro **apague a chave de API** na Binance (o robô perde o acesso na hora). Depois, em Ordens → Ordens abertas, cancele as ordens de stop de BTC, ETH, SOL, BNB e XRP contra USDT e venda essas moedas |
| Voltar ao dinheiro simulado | `TRADING_MODE=PAPER` no `engine/.env` |

Depois do `npm run panic`, o robô não liga enquanto existir `engine/data/PARAR`. Confira a sua conta
na Binance e apague esse arquivo quando quiser ligar de novo.

## Valores pequenos

Com 50 USDT de teto, cada operação fica perto de 6 USDT (o mínimo da Binance é 5 USDT, e o stop
também precisa respeitar esse mínimo). A Binance cobra 0,1% na compra e 0,1% na venda, então os
ganhos e perdas por operação são de centavos. Quando a taxa é cobrada na moeda comprada, sobra
um resto pequeno abaixo do lote mínimo: ele continua na sua conta, o robô conta pelo preço de
mercado e vende junto na próxima saída da mesma moeda.

## Mensagens comuns

| Mensagem | O que fazer |
|---|---|
| chave recusada: chave errada, IP não liberado... | Confira se copiou a chave inteira e se o IP atual do computador está na chave |
| A chave permite SAQUES | Apague essa chave na Binance e crie outra sem saque |
| A chave não está restrita ao IP deste computador | Edite a chave e coloque o seu IP |
| Saldo livre de USDT ... menor que o teto | Deposite USDT na carteira Spot ou diminua `MAX_CAPITAL_USDT` |
| relógio deste computador está fora de sincronia | Ative a data e hora automáticas do sistema |
| a Binance não atende a partir deste local | A Binance bloqueia o país ou a rede de onde o robô está rodando |
| Já existe um robô ... rodando | Feche o outro terminal do robô |
| Existe uma parada de emergência ativa | Confira a conta e apague `engine/data/PARAR` |
| teto mudou ... rode npm run reset | Para trocar o teto: `npm run panic`, depois `npm run reset`, depois ligue de novo |

## Arquivos

| Arquivo | O que é |
|---|---|
| `engine/.env` | suas chaves e o modo. Só no seu computador. Nunca envie para ninguém |
| `engine/data/live-state.json` | caixa, posições e histórico do robô na conta real |
| `engine/data/testnet-state.json` | o mesmo, na Testnet |
| `engine/data/state.json` | carteira PAPER |

`npm run reset` zera a carteira do modo atual (guarda uma cópia). Nos modos TESTNET e LIVE, só
funciona com o robô desligado e sem posições abertas.
