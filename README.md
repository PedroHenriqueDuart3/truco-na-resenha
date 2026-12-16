# Truco na Resenha

Truco Paulista online, multijogador em tempo real, feito primeiro para o celular.
Sem cadastro e sem login: você escolhe um apelido e um avatar e entra na fila.

- **2x2 (duplas):** quando quatro pessoas estão na fila, o servidor abre uma mesa, sorteia as duplas e quem começa.
- **3x3 (trios):** igual ao 2x2, com seis pessoas e dois trios sorteados.
- **1x1 (mano a mano):** duas pessoas na fila 1x1 já formam uma mesa.
- **Contra robôs:** a partida começa na hora, com 7 níveis de dificuldade (Bronze, Ouro, Platina,
  Diamante, Mestre, Elite e Desafiante). Os robôs aparecem sempre com o selo de robô e nunca entram na fila online.
- **Mesa privada:** você cria a mesa e manda o **link** e a **senha de 6 dígitos** para quem quiser
  chamar. Sem a senha ninguém entra. No lobby dá para completar com robôs e começar quando
  quiser. Os times são sorteados a cada partida e ninguém pode trocar. Quem joga na fila online nunca cai na sua mesa.

É grátis e sem apostas. Não há dinheiro, moedas, loja nem compras.

- Regras implementadas, com cada decisão de variante: [docs/REGRAS.md](docs/REGRAS.md)
- Arquitetura, módulos, segurança e escalabilidade: [docs/ARQUITETURA.md](docs/ARQUITETURA.md)

---

## Requisitos

- **Node.js 20 ou mais novo** (testado com Node 24 e npm 11)
- Opcional: Docker e Docker Compose
- Opcional: Redis (só para persistir partidas fora do disco)

## Instalação

```bash
npm install
```

O projeto é um monorepo com npm workspaces. Um único `npm install` na raiz instala tudo:

| Pacote | Pasta | O que é |
|---|---|---|
| `@truco/shared` | `packages/shared` | Cartas, regras, catálogo de sinais e falas, protocolo (TypeScript puro) |
| `@truco/server` | `packages/server` | Servidor autoritativo: Fastify + Socket.IO, motor do jogo, fila, salas |
| `@truco/client` | `packages/client` | Front-end React + Vite (PWA), Web Worker de áudio e análise |

## Rodando em desenvolvimento

O jeito mais rápido é o script de inicialização. Ele instala as dependências se faltarem e sobe tudo:

```bash
# Windows
iniciar.bat

# Linux / macOS / Git Bash
./iniciar.sh
```

Ou à mão:

```bash
npm run dev
```

Isso sobe os dois processos juntos:

- **Backend** em `http://localhost:3001`, com recarga automática.
- **Frontend** em `http://localhost:5173`. O Vite repassa `/socket.io` para o backend.

Abra **http://localhost:5173** no navegador.

Para subir só um dos lados:

```bash
npm run dev -w @truco/server   # só o backend
npm run dev -w @truco/client   # só o frontend
```

## Rodando em produção (sem Docker)

```bash
npm run build   # compila o cliente (packages/client/dist) e o servidor (packages/server/dist)
npm start       # sobe o servidor, que também entrega o front-end
```

Acesse **http://localhost:3001**. O endpoint de saúde fica em `/health`.

## Configuração (.env)

Todas as variáveis têm valor padrão. Para mudar alguma, copie o arquivo de exemplo:

```bash
cp .env.example .env
```

| Variável | Padrão | Para quê |
|---|---|---|
| `PORT` / `HOST` | `3001` / `0.0.0.0` | Porta e interface do servidor |
| `CLIENT_ORIGIN` | (qualquer) | Origens permitidas no CORS, separadas por vírgula. Defina em produção. |
| `REDIS_URL` | (vazio) | Se definida, o snapshot das partidas vai para o Redis |
| `SNAPSHOT_FILE` | `data/snapshot.json` | Snapshot em arquivo quando não há Redis. `off` desliga. |
| `TURN_TIMEOUT_MS` | `30000` | Tempo da vez. Quando acaba, o servidor joga a carta mais fraca ou corre. |
| `DISCONNECTED_TURN_MS` | `8000` | Tempo da vez de quem está desconectado |
| `RECONNECT_GRACE_MS` | `90000` | Prazo para voltar. Passado o prazo, a dupla perde por W.O. |
| `TRICK_END_MS` / `HAND_END_MS` | `1700` / `3200` | Pausas para mostrar o fim da vaza e o fim da mão |
| `MAX_CONNECTIONS_PER_IP` | `16` | Limite de conexões simultâneas por IP |
| `TRUST_PROXY` | `0` | Quantos proxies existem na frente do servidor. Define qual entrada do `X-Forwarded-For` é o IP real. |
| `CLIENT_IP_HEADER` | (vazio) | Cabeçalho de IP que o provedor sempre sobrescreve, como `cf-connecting-ip`. Só defina se todo o tráfego passa por ele. |
| `RATE_LIMIT_MULTIPLIER` | `1` | Multiplica os limites de taxa (útil em testes de carga) |
| `BOT_THINK_MS` | `1100` | Tempo médio que um robô "pensa" antes de jogar |
| `VITE_SERVER_URL` | (mesma origem) | Usada no build do cliente quando o front é hospedado separado do servidor |

## Docker

```bash
docker compose up --build
```

Sobe o jogo em **http://localhost:3001** com um Redis ao lado, que guarda o snapshot das mesas.
Um reinício ou deploy do container não derruba as partidas em andamento.

Para usar só a imagem, sem o Compose:

```bash
docker build -t truco-na-resenha .
docker run -p 3001:3001 truco-na-resenha
```

## Colocando no ar

O servidor guarda as mesas na memória e mantém uma conexão WebSocket aberta com cada jogador. Por isso
ele precisa de **um processo que fique ligado**, numa única instância.

### Render (recomendado)

O repositório já traz o `render.yaml`:

1. Entre em [dashboard.render.com](https://dashboard.render.com) com a conta do GitHub.
2. Clique em **New > Blueprint** e escolha este repositório.
3. Confirme. O jogo sobe com HTTPS em um endereço `*.onrender.com`.

Cada push na `main` publica uma versão nova, desde que os testes do GitHub Actions passem.

Limites do plano grátis:

- O serviço dorme após 15 minutos sem tráfego. O primeiro acesso depois disso leva cerca de um minuto.
- O disco é temporário: partidas e mesas abertas se perdem quando o serviço dorme, reinicia ou recebe um deploy.
  Para mantê-las, defina `REDIS_URL` com um Redis externo.

### Por que não a Vercel

A Vercel aceita WebSocket, mas derruba a conexão quando a função atinge a duração máxima (5 minutos no
plano grátis) e pode espalhar os jogadores por instâncias que não dividem memória. Jogadores da mesma mesa
cairiam em servidores diferentes. Para usar a Vercel só com o front, publique o servidor em outro lugar e
defina `VITE_SERVER_URL` no build e `CLIENT_ORIGIN` no servidor.

### Quem consegue entrar na minha partida?

- **Jogar online** é uma fila pública por modalidade: qualquer pessoa no site pode ser sorteada para a sua mesa.
- **Mesa privada** só aceita quem tem o link **e** a senha de 6 dígitos. É a opção para jogar com amigos.
- Uma partida em andamento não aceita gente nova em nenhum dos dois modos.

## Como testar com 4 jogadores

Uma partida online 2x2 precisa de **4 pessoas na fila**. Há algumas formas de juntar quatro.

### 1. Quatro abas no mesmo computador

Abra o jogo em **4 abas** e, em cada uma, escolha um apelido diferente e toque em **JOGAR**.

Cada aba é uma sessão independente. Quando uma aba nova encontra o token de outra aba ainda aberta, o servidor cria uma sessão nova para ela.
Quando o quarto jogador entra, as quatro abas vão para a mesma mesa.
Em cada aba você aparece embaixo, o parceiro em cima e os adversários nas laterais.

> Abas em segundo plano podem ter os timers reduzidos pelo navegador. A partida não depende disso: o tempo de cada jogada é controlado pelo servidor.

### 2. Celulares na mesma rede Wi-Fi

Ao subir, o servidor mostra no terminal o IP na rede local, por exemplo `[truco] Na rede local: http://192.168.0.10:3001`.

- Em **produção** (`npm start` ou Docker), abra esse endereço como está.
- Em **desenvolvimento** (`npm run dev`), use o mesmo IP com a porta do Vite: `http://192.168.0.10:5173`.

Abra o endereço em até 4 celulares ou computadores da mesma rede.
Se não conectar, libere a porta no firewall do Windows.

### 3. Sozinho, contra os robôs do jogo

Toque em **Contra robôs** na tela inicial e escolha o nível. A partida começa na hora.

### 4. Mesa privada (amigos + robôs)

1. Toque em **Mesa privada**.
2. Na mesa criada, toque em **Copiar convite**. O convite leva o link e a senha.
3. Quem abrir o link digita a senha e entra.
4. Complete os lugares vagos com robôs e toque em **COMEÇAR PARTIDA**.

Para testar sozinho, abra o link em outra aba.

### 5. Robôs de teste para a fila online (só para desenvolvimento)

```bash
npm run bots -- 3                              # 3 robôs em http://localhost:3001
npm run bots -- 2 http://192.168.0.10:3001     # 2 robôs, você e mais uma pessoa
npm run bots -- 5 http://localhost:3001 paulista-3v3   # completa uma mesa 3x3
```

Os robôs são uma **ferramenta de desenvolvimento** que roda fora do servidor.
Cada robô se conecta por WebSocket como se fosse um navegador e entra na fila normal.
O servidor e o matchmaking não criam nem simulam jogadores.

## Testes automatizados

```bash
npm test            # testes do servidor e do cliente
npm run typecheck   # checagem de tipos dos 3 pacotes
```

| Suíte | Arquivo | O que cobre |
|---|---|---|
| Cartas | `packages/server/test/cards.test.ts` | Baralho de 40, manilha pela vira, força e ordem dos naipes |
| Resolução | `packages/server/test/resolution.test.ts` | Vencedor da vaza, empates e todas as combinações de resultado da mão |
| Motor | `packages/server/test/match.test.ts` | Truco, seis, nove e doze; aceitar, correr e aumentar; mão de onze, mão de ferro, carta coberta, fim aos 12, tempo esgotado, W.O. |
| Fila | `packages/server/test/matchmaking.test.ts` | Ordem de chegada, sorteio de lugares e duplas |
| Multiplayer | `packages/server/test/multiplayer.test.ts` | Servidor real com **4 clientes Socket.IO** (detalhes abaixo) |
| Robôs | `packages/server/test/bots.test.ts` | Decisões, legalidade em todos os níveis, força relativa e partida completa via WebSocket |
| Sorteio | `packages/server/test/draw.test.ts` | Todas as divisões de times com a mesma chance; ninguém escolhe nem troca de time |
| 3x3 | `packages/server/test/mode3v3.test.ts` | Motor, mão de onze com dois parceiros, privacidade, fila de seis e mesa privada |
| 1x1 | `packages/server/test/mode1v1.test.ts` | Motor e multiplayer do mano a mano |
| Mesas privadas | `packages/server/test/tables.test.ts` | Senha (força e distribuição), regras do lobby, convite, bloqueio, partida e volta ao lobby |
| IP do cliente | `packages/server/test/clientIp.test.ts` | IP real atrás de proxy e limite de conexões que não pode ser burlado |
| Worker | `packages/client/src/workers/worker.test.ts` | Análise de força da mão, síntese de áudio, posições na mesa |

A suíte multiplayer joga partidas completas e verifica:

- **Privacidade:** nenhum cliente recebe cartas de outro jogador.
- **Sinais e falas:** sinais vão só para os parceiros; falas de time não chegam aos adversários.
- **Proteções:** limite de taxa, ações inválidas, ações duplicadas e ações simultâneas.
- **Conexão:** reconexão, troca de aba, tempo esgotado, W.O. por abandono e restauração após reinício do servidor.

## Estrutura

```
truco-na-resenha/
├─ packages/
│  ├─ shared/   cards.ts, rules.ts, catalog.ts, nickname.ts, protocol.ts
│  ├─ server/   engine/ (motor puro), rooms/ (sala + projeção privada), matchmaking/,
│  │            sessions/, security/, persistence/, gateway/, app.ts, index.ts
│  │            test/ (unitários + multiplayer), scripts/dev-bots.ts
│  └─ client/   screens/, components/ (mesa, cartas SVG, overlays), net/, store/,
│               workers/ (Web Worker), audio/, styles/, public/ (PWA)
├─ docs/        REGRAS.md, ARQUITETURA.md
├─ Dockerfile, docker-compose.yml, render.yaml, .env.example
└─ iniciar.bat, iniciar.sh
```

## Aviso

Projeto original. Não usa código, marca, imagens nem assets de outros jogos de truco.
Cartas, ícones e sons são gerados pelo próprio projeto, em SVG e por síntese de áudio.
