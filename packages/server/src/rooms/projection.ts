/**
 * Projeção do estado completo da partida para a visão de UM jogador.
 *
 * Esta é a barreira de privacidade: a visão contém apenas
 *  - as cartas do próprio jogador (ou placeholders ocultos na mão de ferro),
 *  - a contagem de cartas dos demais,
 *  - as cartas já abertas na mesa,
 *  - as cartas dos parceiros SOMENTE na decisão da mão de onze (regra oficial).
 * Nunca o baralho, a mão dos adversários, nem cartas cobertas de terceiros.
 */
import type { Avatar, BotLevelId, GameModeId, HandCard, PlayerView, TablePlay } from '@truco/shared';
import type { TrucoMatch } from '../engine/TrucoMatch';
import { teamOf, type PlayedCard, type Seat } from '../engine/types';

export interface SeatPlayer {
  playerId: string;
  nickname: string;
  avatar: Avatar;
  connected: boolean;
  /** Nível do robô (assentos controlados pelo servidor). Ausente/null = pessoa. */
  bot?: BotLevelId | null;
}

export interface ProjectionContext {
  roomId: string;
  mode: GameModeId;
  players: SeatPlayer[];
  deadline: number | null;
  now: number;
}

function projectPlays(plays: readonly PlayedCard[], viewer: Seat): TablePlay[] {
  return plays.map((p) => ({
    seat: p.seat,
    covered: p.covered,
    card: p.covered && p.seat !== viewer ? null : { ...p.card },
  }));
}

export function projectView(match: TrucoMatch, seat: Seat, ctx: ProjectionContext): PlayerView {
  const s = match.state;
  const r = s.round;
  const myTeam = teamOf(seat);
  const partners = s.round.hands.map((_, i) => i).filter((i) => i !== seat && teamOf(i) === myTeam);

  const myHand: HandCard[] =
    r.kind === 'maoDeFerro'
      ? r.hands[seat].map((_, i) => ({ id: `x${i}`, card: null }))
      : r.hands[seat].map((c) => ({ id: c.id, card: { ...c } }));

  const showPartner = s.phase === 'maoDeOnzeDecision' && r.onzeTeam === myTeam && partners.length > 0;

  const lastTrick =
    s.phase === 'trickEnd' && r.tricks.length > 0
      ? (() => {
          const t = r.tricks[r.tricks.length - 1];
          return { plays: projectPlays(t.plays, seat), winnerSeat: t.winnerSeat, winnerTeam: t.winnerTeam };
        })()
      : null;

  const matchResult =
    s.phase === 'finished' && s.winner !== null
      ? {
          winnerTeam: s.winner,
          reason: s.finishReason ?? 'points',
          abandonedSeat: s.abandonedSeat,
          finalScore: [s.score[0], s.score[1]] as [number, number],
          handsPlayed: r.number,
          handsWon: [s.handsWon[0], s.handsWon[1]] as [number, number],
          biggestBet: s.biggestBet,
          durationMs: (s.finishedAt ?? ctx.now) - s.startedAt,
          stats: s.stats.map((st, i) => ({ seat: i, ...st })),
        }
      : null;

  return {
    roomId: ctx.roomId,
    mode: ctx.mode,
    version: s.version,
    serverTime: ctx.now,
    mySeat: seat,
    myTeam,
    players: ctx.players.map((p, i) => ({
      seat: i,
      playerId: p.playerId,
      nickname: p.nickname,
      avatar: p.avatar,
      team: teamOf(i),
      connected: p.connected,
      bot: p.bot ?? null,
      cardsInHand: r.hands[i].length,
      isDealer: r.dealer === i,
      isMao: r.mao === i,
    })),
    score: [s.score[0], s.score[1]],
    targetScore: s.rules.targetScore,
    phase: s.phase,
    handNumber: r.number,
    handKind: r.kind,
    onzeTeam: r.onzeTeam,
    vira: { ...r.vira },
    handValue: r.value,
    bet: r.bet ? { ...r.bet } : null,
    turn: s.phase === 'playing' ? r.turn : null,
    awaiting: match.awaitingSeats(),
    deadline: ctx.deadline,
    myHand,
    partnerHands: showPartner ? partners.map((p) => ({ seat: p, cards: r.hands[p].map((c) => ({ ...c })) })) : null,
    table: s.phase === 'trickEnd' ? [] : projectPlays(r.current.plays, seat),
    tricks: r.tricks.map((t) => ({ winnerTeam: t.winnerTeam, winnerSeat: t.winnerSeat })),
    lastTrick,
    handResult: r.result ? { ...r.result } : null,
    legal: match.legalActions(seat),
    matchResult,
    events: s.events.slice(-12).map((e) => ({ ...e })),
  };
}
