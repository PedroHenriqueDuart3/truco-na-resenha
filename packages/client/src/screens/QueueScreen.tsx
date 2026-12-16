import { getBotLevel, getMode, makeCard } from '@truco/shared';
import { CardBack, CardFace } from '../components/cards/CardFace';
import { Icon, LevelBadge } from '../components/icons';
import { leaveQueue } from '../net/actions';
import { useGame } from '../store/useGame';

const FLIP = [makeCard('4', 'paus'), makeCard('7', 'copas'), makeCard('A', 'espadas'), makeCard('7', 'ouros')];

export function QueueScreen() {
  const queue = useGame((s) => s.queue);
  const mode = useGame((s) => s.mode);
  const found = useGame((s) => s.matchFoundAt);
  const profile = useGame((s) => s.profile);
  const botLevel = useGame((s) => s.botLevel);
  const level = getBotLevel(botLevel);
  const info = getMode(mode);
  const needed = queue?.needed ?? info?.players ?? 4;
  const waiting = Math.min(queue?.waiting ?? 1, needed);

  return (
    <main className={`queue ${found ? 'is-found' : ''}`}>
      <div className="queue__shuffle" aria-hidden="true">
        {FLIP.map((c, i) => (
          <div key={c.id} className="queue__card" style={{ ['--i' as string]: i }}>
            <div className="queue__card-inner">
              <div className="queue__card-back">
                <CardBack />
              </div>
              <div className="queue__card-front">
                <CardFace card={c} />
              </div>
            </div>
          </div>
        ))}
      </div>

      {found ? (
        <div className="queue__found">
          <h1>
            {level && <LevelBadge level={level.id} />} {level ? `Robôs ${level.name}` : 'Partida encontrada!'}
          </h1>
          <p>{level ? 'Os robôs estão puxando as cadeiras…' : needed > 2 ? `Sorteando ${needed > 4 ? 'os trios' : 'as duplas'} e embaralhando…` : 'Embaralhando as cartas…'}</p>
        </div>
      ) : (
        <div className="queue__info">
          <h1>
            Procurando jogadores<span className="dots" />
          </h1>
          <p className="queue__mode">{info?.name}</p>
          <div className="queue__seats" aria-label={`${waiting} de ${needed} jogadores`}>
            {Array.from({ length: needed }, (_, i) => (
              <div key={i} className={`queue__seat ${i < waiting ? 'is-filled' : ''}`}>
                {i === 0 ? profile.avatar : <Icon name="user" />}
              </div>
            ))}
          </div>
          <p className="queue__count">
            <strong>{waiting}</strong> de {needed} na mesa
          </p>
          <p className="queue__tip">{needed > 2 ? `${needed > 4 ? 'Os trios são sorteados' : 'As duplas são sorteadas'} quando a mesa enche. Chame os amigos para entrar na mesma modalidade!` : 'Mano a mano: você enfrenta o próximo que entrar na fila 1x1.'}</p>
          <button type="button" className="btn btn--ghost" onClick={() => void leaveQueue()}>
            Cancelar busca
          </button>
        </div>
      )}
    </main>
  );
}
