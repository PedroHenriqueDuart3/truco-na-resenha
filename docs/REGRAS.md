# Regras implementadas — Truco Paulista (manilha variável)

Este documento descreve **exatamente** a variante implementada na engine do servidor
(`packages/server/src/engine`). Cada regra tem teste automatizado correspondente em
`packages/server/test/`.

As opções marcadas como **configurável** ficam em `RulesConfig`
(`packages/shared/src/rules.ts`, objeto `DEFAULT_RULES`).

## Baralho e distribuição

- 40 cartas: 4, 5, 6, 7, Q, J, K, A, 2, 3 de cada naipe (sem 8, 9, 10 e coringas).
- Embaralhamento Fisher–Yates com `crypto.randomInt` (sem viés), feito **no servidor**.
- Cada jogador recebe 3 cartas, uma de cada vez, a partir do "mão". A carta seguinte é a **vira**.
- Primeiro "pé" (quem dá as cartas) é sorteado. O **mão** (primeiro a jogar) é o jogador à
  direita do pé. A cada mão, o pé passa para a direita (sentido anti-horário).

## Força das cartas

Cartas comuns, da mais forte para a mais fraca: **3, 2, A, K, J, Q, 7, 6, 5, 4**.
Cartas comuns de mesmo valor **empatam** (o naipe não desempata).

**Manilhas:** o valor imediatamente acima da vira (após o 3 volta ao 4). Ex.: vira 5 → manilhas são os 6.
Entre manilhas: **paus (zap) > copas > espadas (espadilha) > ouros (pica-fumo)**. Manilhas nunca empatam.

## Vaza

- Cada jogador joga uma carta, na ordem anti-horária, começando por quem venceu a vaza anterior.
- Vence a carta mais forte. Se as maiores cartas forem de **duplas diferentes**, a vaza empata.
  Se as maiores forem de **parceiros**, a dupla vence normalmente.
- **Após um empate**, inicia a próxima vaza quem iniciou a vaza empatada.
  *Configurável:* `tieNextLeader: 'firstTopCard'` (quem jogou primeiro a maior carta).
- **Carta coberta:** a partir da 2ª vaza o jogador da vez pode jogar uma carta virada para baixo.
  Ela perde para qualquer carta aberta e não é revelada a ninguém (só ao dono).
  Não é permitida na 1ª vaza nem na mão de ferro. *Configurável:* `allowCoveredCards`.

## Quem ganha a mão

| Vazas | Resultado |
|---|---|
| Uma dupla vence 2 vazas | Essa dupla |
| Vence a 1ª, empata a 2ª | Quem venceu a 1ª |
| Empata a 1ª, vence a 2ª | Quem venceu a 2ª |
| Empata a 1ª e a 2ª | Quem vencer a 3ª |
| 1 a 1 e empate na 3ª | Quem venceu a 1ª |
| Três empates | Ninguém pontua (*configurável:* `allTiedResult: 'mao'` dá a mão à dupla do "mão") |

Implementação: `resolveHand()` em `engine/resolution.ts`.

## Valor da mão e pedidos

- Mão normal: **1 ponto**. Escada: **TRUCO 3 → SEIS 6 → NOVE 9 → DOZE 12**.
- Só se pede **na própria vez**, antes de jogar a carta.
- Quem responde é a dupla adversária (qualquer um dos dois; vale a primeira resposta recebida pelo servidor):
  - **Aceitar** — a mão passa a valer o valor pedido; o jogo continua com a mesma vez.
  - **Correr** — a mão termina; quem pediu ganha o valor **anterior** (1 no truco, 3 no seis, 6 no nove, 9 no doze).
  - **Aumentar** — equivale a aceitar o valor pedido e pedir o próximo; agora a outra dupla responde.
- Depois de um pedido aceito, **só a dupla que aceitou** pode pedir o próximo aumento.
- Não há aumento além de doze.
- O placar é limitado a 12 (quem passa de 12 fica com 12).

## Mão de onze

Quando **apenas uma** dupla tem 11 pontos:

- Antes de jogar, a dupla com 11 vê as cartas do parceiro (o servidor envia a mão do
  parceiro **somente** a essa dupla e **somente** durante a decisão).
- Qualquer um dos dois decide (vale a primeira decisão):
  - **Jogar** — a mão vale **3 pontos**.
  - **Correr** — os adversários ganham **1 ponto**.
- Na mão de onze **não existe pedido de truco** (o servidor rejeita).
- *Configuráveis:* `maoDeOnze`, `maoDeOnzeValue`, `maoDeOnzeRunPoints`.

## Mão de ferro (11 × 11)

- Todos jogam **às cegas**: ninguém vê as próprias cartas (o servidor envia apenas
  marcadores `x0`, `x1`, `x2`). A carta é revelada ao ser jogada.
- Vale 1 ponto, sem truco. Quem vencer, vence a partida.
- *Configurável:* `maoDeFerro`.

## Fim da partida

- Vence a dupla que chegar a **12 pontos**.
- **Abandono:** quem sai da partida (botão Sair) ou não reconecta dentro da janela
  (`RECONNECT_GRACE_MS`, padrão 90 s) faz sua dupla perder por **W.O.** A tela de
  resultado informa claramente o motivo.

## Tempo e jogadas automáticas

- Cada ação tem prazo (`TURN_TIMEOUT_MS`, padrão 30 s); se o jogador aguardado estiver
  desconectado, o prazo é curto (`DISCONNECTED_TURN_MS`, padrão 8 s) para a mesa não travar.
- Ao estourar o prazo o servidor age pelo jogador de forma conservadora:
  joga a **carta mais fraca**, **corre** de pedidos e **corre** da mão de onze.

## Sinais entre parceiros

Sinais são mensagens de comunicação **predefinidas** (IDs de um catálogo fechado), entregues pelo
servidor **somente ao parceiro**. O servidor não lê nem transmite cartas no sinal; o jogador decide o
que quer comunicar (inclusive blefar). Os adversários não recebem nenhum evento.

| Gesto | Significado combinado |
|---|---|
| Piscada | Zap (manilha de paus) |
| Levantar a sobrancelha | Copas (manilha de copas) |
| Língua na bochecha | Espadas (manilha de espadas) |
| Língua pra fora | Pica-fumo (manilha de ouros) |
| Careta | Estou com cartas fracas |
| Sorrir | Estou confiante |
| Cara de dúvida | Preciso de ajuda |
| Acenar | Pronto para aumentar |

O robô parceiro usa a mesma tabela: no começo da mão ele avisa a **maior** manilha que tem; sem manilha,
sorri se a mão é boa ou faz careta se é fraca.

Para alterar, edite `SIGNALS` em `packages/shared/src/catalog.ts` (cliente e servidor usam o mesmo catálogo).

## Sorteio dos times

Em toda partida o servidor sorteia os lugares, com Fisher–Yates e `crypto.randomInt`. Todas as divisões têm
a mesma chance: 3 duplas possíveis no 2x2 e 10 trios possíveis no 3x3. Isso vale para a fila online, para a
mesa privada e para as partidas contra robôs. Ninguém escolhe nem troca de time, e cada nova partida da mesa
privada tem um novo sorteio.

## Modalidade 3x3 (trios)

As mesmas regras do 2x2 valem com 6 jogadores. Onde este documento diz "dupla", leia "trio":

- São 18 cartas na mão dos jogadores e 1 vira. Cada vaza tem 6 cartas.
- Os times sentam intercalados: assentos pares contra ímpares.
- Qualquer um dos três adversários responde a um pedido (vale a primeira resposta).
- Na **mão de onze**, cada jogador do trio com 11 vê as cartas dos **dois** parceiros, só durante a decisão.
- **Sinais** e **falas de time** chegam aos dois parceiros.
- A fila 3x3 é separada das outras.

## Modalidade 1x1 (mano a mano)

As mesmas regras valem com 2 jogadores, um contra o outro:

- Cada jogador recebe 3 cartas e o "mão" alterna a cada mão, como no 2x2.
- Cada vaza tem 2 cartas. Se as duas tiverem a mesma força, a vaza empata.
- Na **mão de onze**, o jogador com 11 pontos decide sozinho, vendo só as próprias cartas, porque não há parceiro.
- A **mão de ferro**, o truco e as cartas cobertas funcionam como no 2x2.
- **Sinais** e **falas de dupla** não existem nessa modalidade, e o servidor recusa os dois. As falas para a mesa continuam disponíveis.
- A fila 1x1 é separada da fila 2x2.

## Robôs

Os robôs seguem exatamente as mesmas regras e passam pela mesma validação do servidor que uma pessoa.
Eles só conhecem o que um jogador naquele lugar veria.

| Nível | Como joga |
|---|---|
| Bronze | Joga cartas a esmo com frequência, aceita pedido com mão ruim e quase nunca pede truco. |
| Ouro | Conhece o básico, mas pede truco "no escuro" e corre com facilidade. |
| Platina | Economiza cartas (ganha com a menor carta suficiente) e lembra o que já saiu. |
| Diamante | Escolhe cada carta por simulação e leva o placar em conta. |
| Mestre | Lê os pedidos dos adversários e blefa depois da primeira vaza. |
| Elite | Como o Mestre, com mais simulações e quase sem erros. |
| Desafiante | Sem ruído nem descuido: o máximo de simulações a cada decisão. |
