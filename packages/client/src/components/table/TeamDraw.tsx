import { useEffect, useState } from 'react';
import type { PlayerView } from '@truco/shared';
import { isSolo } from '../../lib/seats';
import { BotMark, Icon } from '../icons';

const SHOW_MS = 4500;

/** Mostra o resultado do sorteio dos times no começo da partida. Não bloqueia os toques. */
export function TeamDraw({ view }: { view: PlayerView }) {
  const justStarted = view.handNumber === 1 && view.tricks.length === 0 && view.table.length === 0 && !view.bet;
  const [open, setOpen] = useState(() => justStarted && !isSolo(view.players.length));
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), SHOW_MS);
    return () => clearTimeout(t);
  }, [open]);

  // Alguém já pediu truco: sai da frente.
  if (!open || view.bet || view.phase !== 'playing') return null;
  return (
    <div className="draw panel" role="status">
      <strong className="draw__title with-ico"><Icon name="dice" /> Times sorteados</strong>
      <div className="draw__teams">
        {([0, 1] as const).map((team) => (
          <ul key={team} className={`draw__team team-${team}`}>
            {view.players
              .filter((p) => p.team === team)
              .map((p) => (
                <li key={p.seat}>
                  {p.avatar} {p.seat === view.mySeat ? 'Você' : p.nickname}
                  {p.bot && <BotMark />}
                </li>
              ))}
          </ul>
        ))}
      </div>
    </div>
  );
}
