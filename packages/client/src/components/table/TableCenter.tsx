import { isManilha, manilhaRankFor, RANK_NAME, type PlayerView, type TablePlay } from '@truco/shared';
import { relPos } from '../../lib/seats';
import { PlayingCard } from '../cards/PlayingCard';

/** Cartas jogadas na vaza atual (ou a vaza recém-terminada, com destaque da vencedora). */
export function TrickArea({ view }: { view: PlayerView }) {
  const finished = view.phase === 'trickEnd' && view.lastTrick;
  const plays: TablePlay[] = finished ? view.lastTrick!.plays : view.table;
  const winnerSeat = finished ? view.lastTrick!.winnerSeat : null;
  const tied = finished && winnerSeat === null;
  const trickIndex = finished ? view.tricks.length - 1 : view.tricks.length;
  const collectTo = winnerSeat !== null ? relPos(winnerSeat, view.mySeat, view.players.length) : 'none';

  return (
    <div className={`trick ${finished ? `is-done collect-${collectTo}` : ''}`} aria-label="Cartas na mesa">
      {plays.map((p, order) => {
        const pos = relPos(p.seat, view.mySeat, view.players.length);
        const manilha = !!p.card && !p.covered && isManilha(p.card, view.vira);
        return (
          <div
            key={`${view.handNumber}-${trickIndex}-${p.seat}`}
            className={`trick__slot trick__slot--${pos}`}
            style={{ ['--order' as string]: order }}
          >
            <PlayingCard
              card={p.covered ? null : p.card}
              faceDown={p.covered}
              size="md"
              manilha={manilha}
              winner={finished ? p.seat === winnerSeat : false}
              dim={!!finished && !tied && p.seat !== winnerSeat}
              className="trick__card"
            />
            {p.covered && <span className="trick__covered">coberta</span>}
          </div>
        );
      })}
      {tied && <div className="trick__tie">EMPATOU!</div>}
    </div>
  );
}

export function ViraDeck({ view }: { view: PlayerView }) {
  const manilha = manilhaRankFor(view.vira);
  return (
    <div className="vira" aria-label={`Vira: ${view.vira.rank}. Manilha: ${RANK_NAME[manilha]}`}>
      <div className="vira__stack" key={view.handNumber}>
        <PlayingCard card={view.vira} size="sm" className="vira__card" />
        <PlayingCard card={null} size="sm" className="vira__deck" />
      </div>
      <div className="vira__label">
        <small>Vira</small>
        <span>
          Manilha <strong>{manilha}</strong>
        </span>
      </div>
    </div>
  );
}

export function TrickPips({ view }: { view: PlayerView }) {
  return (
    <div className="pips" aria-label="Resultado das vazas">
      {[0, 1, 2].map((i) => {
        const t = view.tricks[i];
        const cls = !t ? 'is-empty' : t.winnerTeam === null ? 'is-tie' : `team-${t.winnerTeam} is-won`;
        return <span key={i} className={`pips__dot ${cls}`} title={!t ? `${i + 1}ª vaza` : t.winnerTeam === null ? 'Empate' : t.winnerTeam === view.myTeam ? 'Nossa' : 'Deles'} />;
      })}
    </div>
  );
}
