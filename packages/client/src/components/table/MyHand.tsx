import { useEffect, useState } from 'react';
import { isManilha, type PlayerView } from '@truco/shared';
import { playSound } from '../../audio/sound';
import { sendAction } from '../../net/actions';
import { useGame } from '../../store/useGame';
import { analyzeInWorker } from '../../workers/workerClient';
import type { AnalysisResult } from '../../workers/handAnalysis';
import { PlayingCard } from '../cards/PlayingCard';

/** Medidor de força da mão — calculado no Web Worker (Monte Carlo). */
function HandStrength({ view }: { view: PlayerView }) {
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const cards = view.myHand.map((h) => h.card).filter((c): c is NonNullable<typeof c> => !!c);
  const seen = [...view.table, ...(view.lastTrick?.plays ?? [])].map((p) => p.card).filter((c): c is NonNullable<typeof c> => !!c);
  const key = `${view.handNumber}|${cards.map((c) => c.id).join(',')}|${seen.map((c) => c.id).join(',')}`;

  useEffect(() => {
    if (cards.length === 0) {
      setResult(null);
      return;
    }
    let alive = true;
    void analyzeInWorker({ hand: cards, vira: view.vira, seen, opponentCards: cards.length, opponents: view.players.length / 2 }).then((r) => {
      if (alive && r) setResult(r);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!result || cards.length === 0) return null;
  return (
    <div className="strength" title="Estimativa calculada só com as suas cartas e as que já apareceram">
      <span className="strength__label">Mão: {result.label}</span>
      <span className="strength__bar">
        <span style={{ width: `${Math.round(result.strength * 100)}%` }} />
      </span>
    </div>
  );
}

export function MyHand({ view }: { view: PlayerView }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const hints = useGame((s) => s.settings.hints);
  const legal = view.legal;
  const myTurn = legal.play;
  const blind = view.handKind === 'maoDeFerro';

  // Limpa a seleção quando a carta sai da mão ou a mão muda.
  useEffect(() => {
    if (selected && !view.myHand.some((h) => h.id === selected)) setSelected(null);
  }, [view.myHand, selected]);
  useEffect(() => setSelected(null), [view.handNumber]);

  async function play(id: string, covered = false) {
    if (!legal.play || sending) return;
    setSending(true);
    const ok = await sendAction({ type: 'play', cardId: id, covered });
    setSending(false);
    if (ok) setSelected(null);
  }

  function onCard(id: string) {
    playSound('click');
    if (selected === id && myTurn) void play(id);
    else setSelected(id);
  }

  const n = view.myHand.length;
  return (
    <div className={`myhand ${myTurn ? 'is-turn' : ''}`}>
      {myTurn && <div className="myhand__turn">Sua vez!</div>}
      <div className="myhand__cards" key={view.handNumber}>
        {view.myHand.map((h, i) => {
          const center = (n - 1) / 2;
          return (
            <PlayingCard
              key={h.id}
              card={h.card}
              faceDown={blind || !h.card}
              size="lg"
              manilha={!!h.card && isManilha(h.card, view.vira)}
              selected={selected === h.id}
              disabled={sending}
              onClick={() => onCard(h.id)}
              className="myhand__card"
              style={{ ['--i' as string]: i, ['--off' as string]: i - center }}
              label={blind ? `Carta oculta ${i + 1}` : undefined}
            />
          );
        })}
      </div>
      {selected && myTurn && (
        <div className="myhand__actions">
          <button type="button" className="btn btn--green btn--small" onClick={() => void play(selected)} disabled={sending}>
            Jogar
          </button>
          {legal.playCovered && (
            <button type="button" className="btn btn--ghost btn--small" onClick={() => void play(selected, true)} disabled={sending}>
              Jogar coberta
            </button>
          )}
        </div>
      )}
      {selected && !myTurn && view.phase === 'playing' && <div className="myhand__hint">Carta escolhida — jogue quando for sua vez</div>}
      {hints && !blind && <HandStrength view={view} />}
    </div>
  );
}
