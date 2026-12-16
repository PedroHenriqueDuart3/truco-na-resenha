import { useState } from 'react';
import { teamLabel, type PlayerView } from '@truco/shared';
import { playSound } from '../audio/sound';
import { Modal, SoundToggle } from '../components/common';
import { Icon, SignalIcon } from '../components/icons';
import { MyHand } from '../components/table/MyHand';
import { BetOverlay, HandResultBanner, OnzeOverlay } from '../components/table/Overlays';
import { ChatPanel, SignalsPanel } from '../components/table/Panels';
import { PlayerSeat } from '../components/table/PlayerSeat';
import { TeamDraw } from '../components/table/TeamDraw';
import { TrickArea, TrickPips, ViraDeck } from '../components/table/TableCenter';
import { leaveGame, sendAction } from '../net/actions';
import { betName, isSolo, isTrio, relPos, teamWord } from '../lib/seats';
import { useGame } from '../store/useGame';

function Scoreboard({ view }: { view: PlayerView }) {
  const order = [view.myTeam, view.myTeam === 0 ? 1 : 0] as const;
  const solo = isSolo(view.players.length);
  return (
    <div className="score panel" aria-label="Placar">
      {order.map((team) => (
        <div key={team} className={`score__row team-${team}`}>
          <span className="score__dot" />
          <span className="score__name">{team === view.myTeam ? (solo ? 'Você' : 'Nós') : solo ? 'Rival' : 'Eles'}</span>
          <strong className="score__pts" key={view.score[team]}>
            {view.score[team]}
          </strong>
        </div>
      ))}
      <TrickPips view={view} />
    </div>
  );
}

function ValueChip({ view }: { view: PlayerView }) {
  const kind = view.handKind === 'maoDeOnze' ? 'Mão de onze' : view.handKind === 'maoDeFerro' ? 'Mão de ferro' : null;
  return (
    <div className="value-chip panel">
      <span>Mão {view.handNumber}</span>
      <strong key={view.handValue}>vale {view.handValue}</strong>
      {kind && <em>{kind}</em>}
    </div>
  );
}

function GameMenu({ onClose, onLeave }: { onClose: () => void; onLeave: () => void }) {
  const settings = useGame((s) => s.settings);
  const update = useGame((s) => s.updateSettings);
  const set = useGame((s) => s.set);
  return (
    <div className="popover popover--menu panel" role="menu">
      <button type="button" className="menu__item" onClick={() => { set({ helpOpen: true }); onClose(); }}><span><Icon name="book" /> Como jogar</span></button>
      <label className="menu__item menu__toggle">
        <span><Icon name="gauge" /> Força da mão</span>
        <input type="checkbox" checked={settings.hints} onChange={(e) => update({ hints: e.target.checked })} />
      </label>
      <label className="menu__item menu__toggle">
        <span><Icon name="vibrate" /> Vibração</span>
        <input type="checkbox" checked={settings.vibration} onChange={(e) => update({ vibration: e.target.checked })} />
      </label>
      <div className="menu__item menu__toggle">
        <span><Icon name="soundOn" /> Som</span>
        <SoundToggle />
      </div>
      <button type="button" className="menu__item menu__danger" onClick={onLeave}><span><Icon name="door" /> Sair da partida</span></button>
    </div>
  );
}

export function GameScreen() {
  const view = useGame((s) => s.view);
  const [panel, setPanel] = useState<'signals' | 'chat' | 'menu' | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [busyTruco, setBusyTruco] = useState(false);

  if (!view) {
    return (
      <main className="game game--loading">
        <span className="spinner spinner--big" />
        <p>Carregando a mesa…</p>
      </main>
    );
  }

  const solo = isSolo(view.players.length);
  const trio = isTrio(view.players.length);
  const nextBet = view.legal.truco;
  const showTruco = view.handKind === 'normal' && view.phase !== 'finished';
  const toggle = (p: typeof panel) => {
    playSound('click');
    setPanel((cur) => (cur === p ? null : p));
  };

  async function truco() {
    if (!nextBet || busyTruco) return;
    setBusyTruco(true);
    await sendAction({ type: 'truco' });
    setBusyTruco(false);
  }

  return (
    <main className={`game phase-${view.phase} kind-${view.handKind} ${trio ? 'game--trio' : ''}`}>
      <div className="table" aria-label="Mesa">
        <div className="table__rim">
          <div className="table__felt">
            <div className="table__brand" aria-hidden="true">TRUCO na Resenha</div>
            <ViraDeck view={view} />
            <TrickArea view={view} />
          </div>
        </div>
      </div>

      {view.players.map((p) => (
        <PlayerSeat
          key={p.seat}
          player={p}
          pos={relPos(p.seat, view.mySeat, view.players.length)}
          isMe={p.seat === view.mySeat}
          isPartner={p.team === view.myTeam && p.seat !== view.mySeat}
          compact={trio}
          active={view.awaiting.includes(p.seat)}
          deadline={view.deadline}
          handKey={view.handNumber}
        />
      ))}

      <header className="topbar">
        <Scoreboard view={view} />
        <div className="topbar__right">
          <ValueChip view={view} />
          <button type="button" className="icon-btn" aria-label="Menu" onClick={() => toggle('menu')}><Icon name="menu" /></button>
        </div>
      </header>

      <MyHand view={view} />

      <div className="actions">
        {!solo && (
          <button type="button" className={`icon-btn actions__small ${panel === 'signals' ? 'is-on' : ''}`} aria-label={trio ? 'Sinais para os parceiros' : 'Sinais para o parceiro'} onClick={() => toggle('signals')}>
            <SignalIcon id="piscar" />
            <span>Sinais</span>
          </button>
        )}
        <button type="button" className={`icon-btn actions__small ${panel === 'chat' ? 'is-on' : ''}`} aria-label="Falas" onClick={() => toggle('chat')}>
          <Icon name="chat" />
          <span>Falas</span>
        </button>
        {showTruco && (
          <button
            type="button"
            className={`truco-btn ${nextBet ? 'is-ready' : ''}`}
            disabled={!nextBet || busyTruco}
            onClick={() => void truco()}
            aria-label={nextBet ? `Pedir ${betName(nextBet)}` : 'Truco indisponível'}
          >
            {betName(nextBet ?? (view.handValue === 1 ? 3 : Math.min(12, view.handValue + 3)))}!
          </button>
        )}
      </div>

      {panel && <div className="popover-backdrop" onClick={() => setPanel(null)} />}
      {panel === 'signals' && <SignalsPanel trio={trio} onClose={() => setPanel(null)} />}
      {panel === 'chat' && <ChatPanel teamChat={!solo} trio={trio} onClose={() => setPanel(null)} />}
      {panel === 'menu' && <GameMenu onClose={() => setPanel(null)} onLeave={() => { setPanel(null); setConfirmLeave(true); }} />}

      <TeamDraw key={view.roomId} view={view} />
      <BetOverlay view={view} />
      <OnzeOverlay view={view} />
      <HandResultBanner view={view} />

      {view.matchResult && (
        <div className={`match-end team-${view.matchResult.winnerTeam}`}>
          <strong>{view.matchResult.winnerTeam === view.myTeam ? 'VITÓRIA!' : 'DERROTA'}</strong>
          <span>{view.matchResult.reason === 'abandon' ? 'Partida encerrada por abandono' : solo ? `${view.players.find((p) => p.team === view.matchResult!.winnerTeam)?.nickname ?? ''} fez 12 pontos` : `${teamLabel(view.matchResult.winnerTeam, view.players.length)} fez 12 pontos`}</span>
        </div>
      )}

      {confirmLeave && (
        <Modal title="Sair da partida?" onClose={() => setConfirmLeave(false)}>
          <p>{view.phase === 'finished' ? 'A partida já acabou.' : (solo ? 'Se você sair agora, perde a partida por abandono (W.O.).' : `Se você sair agora, ${trio ? 'seu' : 'sua'} ${teamWord(view.players.length)} perde a partida por abandono (W.O.).`) + (useGame.getState().table ? ' Você volta para o lobby da mesa.' : '')}</p>
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmLeave(false)}>Continuar jogando</button>
            <button type="button" className="btn btn--red" onClick={() => void leaveGame()}>Sair</button>
          </div>
        </Modal>
      )}
    </main>
  );
}
