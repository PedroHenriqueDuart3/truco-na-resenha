import { useEffect, useState } from 'react';
import { getBotLevel, type PublicPlayer } from '@truco/shared';
import type { SeatPos } from '../../lib/seats';
import { serverNow, useGame, type Bubble } from '../../store/useGame';
import { PlayingCard } from '../cards/PlayingCard';
import { Icon, LevelBadge, SignalIcon } from '../icons';

interface Props {
  player: PublicPlayer;
  pos: SeatPos;
  isMe: boolean;
  isPartner: boolean;
  /** Mesa cheia (3x3): a etiqueta do robô mostra só o escudo do nível. */
  compact?: boolean;
  active: boolean;
  deadline: number | null;
  handKey: number;
}

/** Contagem regressiva do turno exibida como anel ao redor do avatar. */
function TurnRing({ deadline }: { deadline: number }) {
  const [left, setLeft] = useState(() => Math.max(0, deadline - serverNow()));
  const [total] = useState(() => Math.max(1000, deadline - serverNow()));
  useEffect(() => {
    let raf = 0;
    let last = -1;
    const tick = () => {
      const l = Math.max(0, deadline - serverNow());
      // Atualiza no máximo ~10x/s para economizar bateria.
      const q = Math.floor(l / 100);
      if (q !== last) {
        last = q;
        setLeft(l);
      }
      if (l > 0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [deadline]);
  const frac = Math.min(1, left / total);
  const urgent = left < 8000;
  return (
    <>
      <span className={`turn-ring ${urgent ? 'is-urgent' : ''}`} style={{ ['--p' as string]: frac }} aria-hidden="true" />
      {urgent && <span className="turn-secs">{Math.ceil(left / 1000)}</span>}
    </>
  );
}

function SeatBubble({ bubble }: { bubble: Bubble }) {
  if (bubble.kind === 'signal') {
    return (
      <div className={`bubble bubble--signal anim-${bubble.animation}`} role="status">
        {bubble.signalId && <SignalIcon id={bubble.signalId} className="bubble__icon" />}
        <span className="bubble__text">{bubble.text}</span>
        <span className="bubble__lock"><Icon name="lock" /> só você vê</span>
      </div>
    );
  }
  return (
    <div className={`bubble bubble--${bubble.kind} ${bubble.tone ? `tone-${bubble.tone}` : ''}`} role="status">
      {bubble.kind === 'team' && <span className="bubble__lock"><Icon name="lock" /> só o time</span>}
      <span className="bubble__text">{bubble.text}</span>
    </div>
  );
}

export function PlayerSeat({ player, pos, isMe, isPartner, compact, active, deadline, handKey }: Props) {
  const bubble = useGame((s) => s.bubbles.find((b) => b.seat === player.seat));
  const cardsShown = isMe ? 0 : player.cardsInHand;
  const bot = getBotLevel(player.bot);
  const role = isPartner ? 'parceiro' : compact ? 'rival' : 'adversário';
  return (
    <div className={`seat seat--${pos} team-${player.team} ${active ? 'is-active' : ''} ${player.connected ? '' : 'is-offline'}`}>
      <div className="seat__avatar-wrap">
        {active && deadline && <TurnRing key={deadline} deadline={deadline} />}
        <div className="seat__avatar" aria-hidden="true">
          {player.avatar}
        </div>
        {player.isMao && <span className="seat__mao" title="Primeiro a jogar nesta mão">MÃO</span>}
        {bot && (
          <span className="seat__bot" title={`Robô nível ${bot.name}`} aria-label={`Robô nível ${bot.name}`}>
            <Icon name="bot" />
          </span>
        )}
        {!player.connected && (
          <span className="seat__offline" title="Desconectado">
            <Icon name="offline" />
          </span>
        )}
      </div>
      <div className="seat__plate">
        <span className="seat__name">{isMe ? 'Você' : player.nickname}</span>
        <span className="seat__tag">
          {bot && !isMe && <LevelBadge level={bot.id} />}
          {isMe ? player.nickname : role}
        </span>
      </div>
      {cardsShown > 0 && (
        <div className="seat__cards" key={`mao-${handKey}`} aria-label={`${cardsShown} cartas`}>
          {Array.from({ length: cardsShown }, (_, i) => (
            <PlayingCard key={i} card={null} size="xs" className="seat__card" style={{ ['--i' as string]: i, ['--n' as string]: cardsShown }} />
          ))}
        </div>
      )}
      {!player.connected && <span className="seat__status">reconectando…</span>}
      {bubble && <SeatBubble key={`fala-${bubble.id}`} bubble={bubble} />}
    </div>
  );
}
