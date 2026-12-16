# Arquitetura

```
Navegador (React + Vite)                         Servidor (Node + Fastify + Socket.IO)
┌──────────────────────────────┐   WebSocket    ┌───────────────────────────────────────┐
│ UI (telas, mesa, animações)  │ ─ intenções ─▶ │ Gateway: validação, rate limit,        │
│ Zustand (espelho da visão)   │ ◀─ PlayerView ─│          dedupe de ações, acesso à sala│
│ Web Worker: áudio + análise  │                │ Sessões │ Matchmaker │ Salas (GameRoom)│
└──────────────────────────────┘                │                 TrucoMatch (engine)    │
                                                │ Snapshot: arquivo JSON ou Redis        │
                                                └───────────────────────────────────────┘
```

## Pacotes (npm workspaces)

| Pacote | Conteúdo |
|---|---|
| `packages/shared` | Tipos e contratos (`protocol.ts`), cartas e hierarquia (`cards.ts`), regras configuráveis (`rules.ts`), catálogos de sinais/falas/avatares (`catalog.ts`), validação de apelido (`nickname.ts`). TypeScript puro, sem dependências, usado pelos dois lados. |
| `packages/server` | Engine de regras, matchmaking, sessões, salas, segurança, persistência, gateway WebSocket. |
| `packages/client` | Aplicação React mobile-first, PWA, Web Worker. |

## Servidor

| Módulo | Responsabilidade |
|---|---|
| `engine/TrucoMatch.ts` | Máquina de estados da partida. Única fonte de verdade de cartas, turnos, pedidos e pontos. Estado 100% JSON. |
| `engine/resolution.ts` | Funções puras: quem vence a vaza / a mão (desempates). |
| `engine/rng.ts` | Aleatoriedade injetável (cripto em produção, com semente nos testes) e Fisher–Yates. |
| `rooms/projection.ts` | **Barreira de privacidade**: gera a visão de cada jogador sem cartas alheias. |
| `rooms/GameRoom.ts` | Uma mesa: aplica ações, difunde visões, prazos, pausas de exibição, sinais, falas, desconexão/abandono. |
| `rooms/RoomManager.ts` | Cria mesas (sorteio de lugares/duplas), restaura snapshots. |
| `matchmaking/Matchmaker.ts` | Filas por modalidade (FIFO) + `drawSeats` (sorteio). |
| `sessions/SessionManager.ts` | Sessões temporárias: token secreto (reconexão) + playerId público. |
| `security/RateLimiter.ts` | Token bucket por conexão e categoria (ações, falas/sinais, fila…). |
| `security/validate.ts` | Validação estrita de cada payload recebido. |
| `persistence/SnapshotStore.ts` | Snapshot periódico (2 s) e no desligamento: arquivo ou Redis. |
| `gateway/socketGateway.ts` | Eventos Socket.IO → serviços. Limite de conexões por IP. |
| `bots/simulate.ts` | Simulação Monte Carlo do resto da mão a partir da visão de um jogador. |
| `bots/BotPlayer.ts` | Robô: decide carta, truco, resposta e mão de onze; conversa com o parceiro humano. |
| `bots/profiles.ts` | Parâmetros dos 7 níveis (simulações, ruído, erros, memória, blefe, leitura). |
| `tables/PrivateTableManager.ts` | Mesas privadas: vagas, robôs, anfitrião, bloqueio por senhas erradas, snapshot. |
| `tables/tableCode.ts` | Senha de 6 dígitos com `crypto.randomInt`, rejeitando padrões previsíveis. |

### Fluxo de uma jogada

1. Cliente emite `game:action` `{ actionId, action: { type: 'play', cardId } }` com *ack*.
2. Gateway: rate limit → validação do payload → sessão está na sala? → `actionId` já visto? (duplicata = ok sem reaplicar).
3. `GameRoom.handleAction` → `TrucoMatch.apply(seat, action)` valida fase, turno, posse da carta, pedido pendente…
4. Se válido: o estado muda, `version++`, eventos são registrados (`cardPlayed`, `trickEnd`…).
5. `GameRoom` reprograma prazos e envia **a cada jogador sua própria visão** (`game:state`).
6. Fases de exibição (`trickEnd`, `handEnd`) avançam por timer no servidor, mantendo todos sincronizados.

Como o Node processa eventos de forma serial, ações "simultâneas" são naturalmente
ordenadas; a segunda é validada contra o estado já atualizado (há testes para isso).

### Por que a visão completa em vez de deltas?

A visão de um jogador tem ~2–4 KB. Enviar a visão completa a cada mudança torna a
reconexão trivial (o primeiro estado recebido já é completo), elimina divergências e
simplifica o cliente. Os eventos recentes (`events`, com `seq`) acompanham a visão para
o cliente tocar sons/animações sem reprocessar eventos antigos.

### Robôs

Os robôs rodam **no servidor**, dentro da `GameRoom`, e decidem a partir da mesma `PlayerView`
que um humano naquele lugar receberia. Por isso não há como "trapacear": a mão dos adversários e
a do parceiro nunca chegam ao robô, exceto as cartas dos parceiros na mão de onze, que a regra mostra
a qualquer jogador.

- **Decisão.** O robô sorteia as cartas desconhecidas e simula o resto da mão centenas de vezes. Isso
  dá a chance de vencer a mão, usada para pedir, aceitar, correr ou aumentar e para decidir a mão de
  onze. Os níveis altos também simulam cada carta candidata antes de jogar.
- **Níveis.** A diferença entre os níveis vem do número de simulações, do ruído na avaliação, de jogadas
  desastradas, da memória das cartas que já saíram, do blefe, da atenção ao placar e da leitura dos
  adversários: quem pediu truco tende a ter carta boa.
- **Força medida.** A força relativa é medida com `npx tsx scripts/bot-arena.ts`. Em 160 partidas por
  confronto, cada nível vence o anterior, e o Desafiante vence o Bronze em cerca de 72% delas. O truco
  tem muita sorte: nem o melhor jogador ganha sempre.
- **Tempo.** O robô "pensa" `BOT_THINK_MS` (~1,1 s, com variação) antes de agir.
- **Decisões de dupla.** Para responder a truco e na mão de onze, um robô com parceiro humano conectado
  **não decide sozinho**: manda uma fala de dupla com a opinião e espera. Se o prazo acabar, o robô
  decide no lugar da jogada automática.
- **Transparência.** Robôs aparecem sempre com o selo de robô e o nível (`PublicPlayer.bot`). Eles nunca entram na
  fila pública: só jogam no modo "contra robôs" ou quando o anfitrião de uma mesa privada os adiciona.

### Mesas privadas

1. O anfitrião cria a mesa (`table:create`). O servidor gera:
   - um **id** de 72 bits aleatórios, que vira o link `/mesa/<id>`;
   - uma **senha** de 6 dígitos sorteada com `crypto.randomInt`.

   Senhas previsíveis são descartadas e sorteadas de novo: repetidas (000000), sequências (123456,
   987654, 135791), dois dígitos só (121212), metades iguais (123123) ou espelhadas (123321), três
   dígitos iguais seguidos e quatro em sequência. Como é amostragem por rejeição, as senhas que
   sobram continuam equiprováveis.
2. Quem abre o link vê só o básico (`table:peek`): anfitrião, modalidade e número de pessoas. A senha
   **não está no link** e só é enviada a quem já está na mesa.
3. `table:join` compara a senha em tempo constante (`timingSafeEqual`). Contra força bruta há duas
   camadas:
   - um limite **por IP**: 6 tentativas de uma vez, depois 1 a cada 20 s;
   - um **bloqueio da mesa** após 8 senhas erradas, que dura 10 minutos ou até o anfitrião gerar uma
     nova senha.
4. No lobby o anfitrião coloca robôs de qualquer nível, remove pessoas e começa. As vagas do lobby não
   têm time: `RoomManager.createDrawn` sorteia os lugares quando a partida começa, e não existe evento
   para escolher ou trocar. A fila pública e as partidas contra robôs usam o mesmo sorteio.
5. Quando a partida termina, a mesa volta para o lobby com as mesmas pessoas e robôs. Sair da partida
   no meio é W.O., como em qualquer mesa.

As mesas entram no snapshot (arquivo/Redis) junto com as sessões. Mesas sem ninguém conectado
por 1 hora são encerradas.

### Escalabilidade

Nesta versão cada mesa vive na memória de um processo, com snapshot em Redis/arquivo para
sobreviver a reinícios. Para escalar horizontalmente: rodar N instâncias atrás de um balanceador
com *sticky sessions*, `@socket.io/redis-adapter` para o broadcast e um matchmaker central (fila no
Redis) que atribui cada mesa a uma instância. As interfaces `SnapshotStore` e `RoomTransport` já
isolam esses pontos.

## Cliente

| Pasta | Conteúdo |
|---|---|
| `net/connection.ts` | Socket.IO, sessão (token na aba + no aparelho), reconexão automática, tradução de eventos em estado/sons. |
| `net/actions.ts` | Intenções do jogador (sempre aguardando o *ack* do servidor). |
| `store/useGame.ts` | Zustand: tela atual, visão do jogo, bolhas, avisos, configurações. |
| `workers/` | Web Worker: **síntese procedural dos sons** (PCM transferido sem cópia) e **análise Monte Carlo** da força da mão. |
| `components/cards` | Cartas em SVG (naipes vetoriais, figuras próprias). |
| `components/table` | Assentos, vaza, vira, mão do jogador, overlays de truco/mão de onze, painéis de sinais/falas. |
| `screens/` | Início, fila, mesa, resultado, ajuda. |
| `public/` | Manifest PWA, service worker, ícones. |

### Web Worker — o que roda lá e por quê

- **Síntese de áudio:** os 12 efeitos sonoros são gerados por código (osciladores, ruído filtrado,
  envelopes) — ~1 s de CPU em celulares modestos. No worker, a interface não trava; os buffers
  `Float32Array` são *transferidos* (zero cópia) e apenas embrulhados em `AudioBuffer`.
- **Força da mão:** 3.000 simulações de Monte Carlo a cada jogada, usando só informação que o
  jogador já tem (suas cartas, vira, cartas abertas). Pedidos antigos são descartados.
- Nenhuma regra crítica roda no worker: é só apoio visual/sonoro.

### Sessão e várias abas

O token é salvo em `sessionStorage` (por aba) **e** em `localStorage` (por aparelho).
Ao atualizar a página, a aba retoma a mesma sessão. Ao reabrir o navegador, o token do
aparelho é usado — mas, se ele já estiver em uso por outra aba aberta, o servidor cria uma
sessão nova. Isso permite testar com 4 abas no mesmo computador.
