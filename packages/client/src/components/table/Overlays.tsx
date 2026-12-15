import { useState } from 'react';
import type { PlayerView } from '@truco/shared';
import { sendAction } from '../../net/actions';
import { betName, isTrio, usOrThem, valueLabel } from '../../lib/seats';
import { PlayingCard } from '../cards/PlayingCard';

function useSending() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    await fn();
    setBusy(false);
  };
  return [busy, run] as const;
}

/** Pedido de truco/seis/nove/doze em andamento. */
export function BetOverlay({ view }: { view: PlayerView }) {
  const [busy, run] = useSending();
  const bet = view.bet;
  if (!bet || view.phase !== 'playing') return null;
  const requester = view.players[bet.requesterSeat];
  const mine = bet.requesterTeam === view.myTeam;
  const canRespond = view.legal.respond;
  return (
    <div className={`bet team-${bet.requesterTeam}`} role="alertdialog" aria-label={`Pediram ${betName(bet.value)}`}>
      <div className="bet__stamp" key={bet.value}>
        {betName(bet.value)}!
      </div>
      <p className="bet__who">
        <span className="bet__avatar">{requester.avatar}</span>
        {requester.seat === view.mySeat ? 'Você pediu' : `${requester.nickname} pediu`} · vale {valueLabel(bet.value)}
      </p>
      {canRespond ? (
        <>
          <div className="bet__actions">
            <button type="button" className="btn btn--green" disabled={busy} onClick={() => run(() => sendAction({ type: 'respond', response: 'accept' }))}>
              ACEITAR
            </button>
            <button type="button" className="btn btn--red" disabled={busy} onClick={() => run(() => sendAction({ type: 'respond', response: 'run' }))}>
              CORRER
            </button>
            {view.legal.raiseTo && (
              <button type="button" className="btn" disabled={busy} onClick={() => run(() => sendAction({ type: 'respond', response: 'raise' }))}>
                {betName(view.legal.raiseTo)}!
              </button>
            )}
          </div>
          <p className="bet__hint">Correr entrega {valueLabel(bet.previousValue)} para {usOrThem(bet.requesterTeam, view.myTeam).toLowerCase()}.{view.players.length > 2 && (isTrio(view.players.length) ? ' Seus parceiros também podem responder.' : ' Seu parceiro também pode responder.')}</p>
        </>
      ) : (
        <p className="bet__wait">
          <span className="spinner" /> {mine ? (view.players.length > 2 ? 'Aguardando a resposta dos adversários…' : 'Aguardando a resposta do adversário…') : 'Aguardando a resposta…'}
        </p>
      )}
    </div>
  );
}

/** Decisão da mão de onze (o time com 11 vê as cartas dos parceiros). */
export function OnzeOverlay({ view }: { view: PlayerView }) {
  const [busy, run] = useSending();
  if (view.phase !== 'maoDeOnzeDecision' || view.onzeTeam === null) return null;
  const ours = view.onzeTeam === view.myTeam;
  return (
    <div className={`bet onze team-${view.onzeTeam}`} role="alertdialog" aria-label="Mão de onze">
      <div className="bet__stamp">MÃO DE ONZE</div>
      {ours ? (
        <>
          <p className="bet__who">{view.players.length > 2 ? `Vocês têm 11 pontos. Olhem as cartas ${isTrio(view.players.length) ? 'dos parceiros' : 'do parceiro'} e decidam:` : 'Você tem 11 pontos. Olhe suas cartas e decida:'}</p>
          {view.partnerHands && (
            <div className="onze__partners">
              {view.partnerHands.map((p) => (
                <div key={p.seat} className="onze__partner">
                  <span>Cartas de {view.players[p.seat].nickname}</span>
                  <div className="onze__cards">
                    {p.cards.map((c) => (
                      <PlayingCard key={c.id} card={c} size="sm" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="bet__actions">
            <button type="button" className="btn btn--green" disabled={busy} onClick={() => run(() => sendAction({ type: 'maoDeOnze', decision: 'play' }))}>
              JOGAR (vale 3)
            </button>
            <button type="button" className="btn btn--red" disabled={busy} onClick={() => run(() => sendAction({ type: 'maoDeOnze', decision: 'run' }))}>
              CORRER (+1 deles)
            </button>
          </div>
          <p className="bet__hint">Na mão de onze não existe pedido de truco.</p>
        </>
      ) : (
        <p className="bet__wait">
          <span className="spinner" /> {view.players.length > 2 ? 'Os adversários estão decidindo' : 'O adversário está decidindo'} se joga{view.players.length > 2 ? 'm' : ''} a mão de onze…
        </p>
      )}
    </div>
  );
}

const REASON: Record<string, string> = {
  tricks: '',
  run: 'Correram do pedido',
  maoDeOnzeRun: 'Correram da mão de onze',
  allTied: 'Três empates — ninguém pontua',
};

export function HandResultBanner({ view }: { view: PlayerView }) {
  const r = view.handResult;
  if (view.phase !== 'handEnd' || !r) return null;
  const ours = r.winnerTeam === view.myTeam;
  return (
    <div className={`hand-result ${r.winnerTeam === null ? 'is-tie' : ours ? 'is-ours' : 'is-theirs'} ${r.winnerTeam !== null ? `team-${r.winnerTeam}` : ''}`}>
      <strong>{r.winnerTeam === null ? 'Empate!' : ours ? `Nós +${r.points}` : `Eles +${r.points}`}</strong>
      {REASON[r.reason] && <span>{REASON[r.reason]}</span>}
    </div>
  );
}
