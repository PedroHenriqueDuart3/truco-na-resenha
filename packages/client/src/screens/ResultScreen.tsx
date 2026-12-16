import { useMemo } from 'react';
import { teamLabel } from '@truco/shared';
import { BotMark } from '../components/icons';
import { backToTable, leaveGame, leaveTable, playAgain } from '../net/actions';
import { betName } from '../lib/seats';
import { useGame } from '../store/useGame';

function formatDuration(ms: number) {
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}min ${s.toString().padStart(2, '0')}s`;
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 1.2,
        dur: 2.4 + Math.random() * 1.6,
        color: ['#f4b53f', '#3b8cff', '#ff5a4f', '#3fbf6f', '#fff6e6'][i % 5],
        rot: Math.random() * 360,
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <span
          key={i}
          style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, background: p.color, transform: `rotate(${p.rot}deg)` }}
        />
      ))}
    </div>
  );
}

export function ResultScreen() {
  const view = useGame((s) => s.view);
  const table = useGame((s) => s.table);
  const r = view?.matchResult;
  if (!view || !r) return null;
  const won = r.winnerTeam === view.myTeam;
  const abandoned = r.abandonedSeat !== null ? view.players[r.abandonedSeat] : null;
  const best = [...r.stats].sort((a, b) => b.tricksWon - a.tricksWon)[0];
  const solo = view.players.length === 2;
  const sideName = (team: 0 | 1) => (solo && view.players.find((p) => p.team === team)?.nickname) || teamLabel(team, view.players.length);

  return (
    <main className={`result ${won ? 'is-win' : 'is-loss'} team-${r.winnerTeam}`}>
      {won && <Confetti />}
      <div className="result__card panel">
        <p className="result__kicker">{won ? 'Vitória da resenha!' : 'Não foi dessa vez…'}</p>
        <h1 className="result__title">{won ? (solo ? 'VOCÊ GANHOU!' : 'VOCÊS GANHARAM!') : `${sideName(r.winnerTeam).toUpperCase()} VENCEU`}</h1>
        {r.reason === 'abandon' && abandoned && (
          <p className="result__note">{abandoned.nickname} saiu da partida — vitória por W.O. {solo ? 'de' : view.players.length > 4 ? 'do' : 'da'} {sideName(r.winnerTeam)}.</p>
        )}

        <div className="result__score">
          {([0, 1] as const).map((team) => (
            <div key={team} className={`result__team team-${team} ${team === r.winnerTeam ? 'is-winner' : ''}`}>
              <span className="result__team-name">
                {sideName(team)} {team === view.myTeam && <em>{solo ? '(você)' : '(vocês)'}</em>}
              </span>
              <strong>{r.finalScore[team]}</strong>
              <span className="result__players">
                {view.players
                  .filter((p) => p.team === team)
                  .map((p) => (
                    <span key={p.seat}>
                      {p.avatar} {p.nickname}
                      {p.bot && <BotMark />}
                    </span>
                  ))}
              </span>
            </div>
          ))}
        </div>

        <div className="result__stats">
          <div><span>Mãos jogadas</span><strong>{r.handsPlayed}</strong></div>
          <div><span>Duração</span><strong>{formatDuration(r.durationMs)}</strong></div>
          <div><span>Maior aposta aceita</span><strong>{r.biggestBet > 1 ? betName(r.biggestBet) : '—'}</strong></div>
          <div><span>Rei das vazas</span><strong>{best && best.tricksWon > 0 ? `${view.players[best.seat].avatar} ${view.players[best.seat].nickname}` : '—'}</strong></div>
        </div>

        <table className="result__table">
          <thead>
            <tr><th>Jogador</th><th>Vazas</th><th>Pedidos</th><th>Manilhas</th></tr>
          </thead>
          <tbody>
            {r.stats.map((s) => {
              const p = view.players[s.seat];
              return (
                <tr key={s.seat} className={`team-${p.team}`}>
                  <td><span className="result__dot" />{p.avatar} {p.seat === view.mySeat ? 'Você' : p.nickname}{p.bot && <BotMark />}</td>
                  <td>{s.tricksWon}</td>
                  <td>{s.trucosCalled}</td>
                  <td>{s.manilhasPlayed}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {table ? (
          <div className="result__actions">
            <button type="button" className="btn btn--big btn--green" onClick={() => void backToTable()}>VOLTAR PARA A MESA</button>
            <button type="button" className="btn btn--ghost" onClick={() => void leaveTable()}>SAIR DA MESA</button>
          </div>
        ) : (
        <div className="result__actions">
          <button type="button" className="btn btn--big btn--green" onClick={() => void playAgain()}>{view.players.some((p) => p.bot) && view.players.filter((p) => !p.bot).length === 1 ? 'REVANCHE' : 'JOGAR NOVAMENTE'}</button>
          <button type="button" className="btn btn--ghost" onClick={() => void leaveGame()}>SAIR</button>
        </div>
        )}
      </div>
    </main>
  );
}
