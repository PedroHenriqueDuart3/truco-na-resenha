import { useState } from 'react';
import { BOT_LEVELS, getBotLevel, getMode, TEAM_NAMES, tablePath, type BotLevelId, type PrivateTableView, type TableSeatView } from '@truco/shared';
import { playSound } from '../audio/sound';
import { Logo } from '../components/common';
import { leaveTable, tableBot, tableKick, tableNewCode, tableSeat, tableShuffle, tableStart } from '../net/actions';
import { useGame } from '../store/useGame';

/** Copia texto com a API moderna e, sem ela (http na rede local), pelo método antigo. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* tenta o método antigo */
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

const formatCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

function InviteCard({ table, isHost }: { table: PrivateTableView; isHost: boolean }) {
  const toast = useGame((s) => s.toast);
  const link = `${location.origin}${tablePath(table.id)}`;
  const invite = `Bora jogar truco na minha mesa! 🃏\n${link}\nSenha: ${table.code}`;

  async function copy(text: string, what: string) {
    playSound('click');
    toast((await copyText(text)) ? `${what} copiado!` : 'Não deu para copiar. Copie manualmente.', 'success', 1800);
  }

  async function share() {
    playSound('click');
    try {
      await navigator.share({ title: 'Truco na Resenha', text: invite });
    } catch {
      /* cancelado */
    }
  }

  return (
    <section className="lobby__invite panel" aria-label="Convite">
      <div className="lobby__code">
        <span className="lobby__label">Senha da mesa</span>
        <strong aria-label={`Senha ${table.code.split('').join(' ')}`}>{formatCode(table.code)}</strong>
      </div>
      <div className="lobby__link">
        <span className="lobby__label">Link do convite</span>
        <code>{link}</code>
      </div>
      <div className="lobby__invite-actions">
        <button type="button" className="btn btn--green btn--small" onClick={() => void copy(invite, 'Convite')}>
          📋 Copiar convite
        </button>
        {'share' in navigator && (
          <button type="button" className="btn btn--blue btn--small" onClick={() => void share()}>
            📤 Compartilhar
          </button>
        )}
        <button type="button" className="btn btn--ghost btn--small" onClick={() => void copy(link, 'Link')}>
          🔗 Só o link
        </button>
      </div>
      <p className="lobby__hint">Mande o link e a senha para quem você quer chamar. Sem a senha, ninguém entra.</p>
      {table.locked && <p className="lobby__warn">Muitas senhas erradas: novas entradas estão bloqueadas.{isHost ? ' Gere uma nova senha.' : ''}</p>}
      {isHost && (
        <button type="button" className="lobby__newcode" onClick={() => void tableNewCode()}>
          🔄 Gerar nova senha
        </button>
      )}
    </section>
  );
}

function BotSelect({ value, onChange, allowRemove }: { value: BotLevelId | ''; onChange: (v: BotLevelId | null) => void; allowRemove: boolean }) {
  return (
    <select
      className="lobby__select"
      value={value}
      aria-label="Nível do robô"
      onChange={(e) => onChange(e.target.value === 'remove' ? null : (e.target.value as BotLevelId))}
    >
      {!value && <option value="">🤖 Pôr robô…</option>}
      {BOT_LEVELS.map((l) => (
        <option key={l.id} value={l.id}>
          {l.emoji} {l.name}
        </option>
      ))}
      {allowRemove && <option value="remove">✖ Tirar robô</option>}
    </select>
  );
}

function SeatCard({ seat, table, isHost }: { seat: TableSeatView; table: PrivateTableView; isHost: boolean }) {
  const mine = seat.seat === table.mySeat;
  const bot = getBotLevel(seat.bot);
  const lobby = table.status === 'lobby';
  return (
    <div className={`lobby__seat team-${seat.team} kind-${seat.kind} ${mine ? 'is-me' : ''} ${seat.connected ? '' : 'is-offline'}`}>
      <div className="lobby__avatar" aria-hidden="true">
        {seat.kind === 'empty' ? '＋' : seat.avatar}
        {bot && <span className="lobby__badge">🤖</span>}
      </div>
      <div className="lobby__who">
        <strong>{seat.kind === 'empty' ? 'Lugar vago' : mine ? `${seat.nickname} (você)` : seat.nickname}</strong>
        <small>
          {seat.isHost && '👑 anfitrião · '}
          {bot ? `robô ${bot.name}` : seat.kind === 'human' ? (seat.connected ? 'pronto' : 'desconectado') : 'esperando alguém'}
        </small>
      </div>
      {lobby && (
        <div className="lobby__seat-actions">
          {seat.kind === 'empty' && !mine && (
            <button type="button" className="btn btn--ghost btn--small" onClick={() => void tableSeat(seat.seat)}>
              Sentar aqui
            </button>
          )}
          {isHost && seat.kind !== 'human' && <BotSelect value={seat.bot ?? ''} allowRemove={seat.kind === 'bot'} onChange={(l) => void tableBot(seat.seat, l)} />}
          {isHost && seat.kind === 'human' && !mine && (
            <button type="button" className="btn btn--ghost btn--small lobby__kick" onClick={() => void tableKick(seat.seat)}>
              Remover
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function LobbyScreen() {
  const table = useGame((s) => s.table);
  const playerId = useGame((s) => s.playerId);
  const [busy, setBusy] = useState(false);
  if (!table) return null;

  const isHost = table.hostPlayerId === playerId;
  const solo = table.seats.length === 2;
  const host = table.seats.find((s) => s.isHost);
  const full = table.seats.every((s) => s.kind !== 'empty');
  const teams = solo ? [[table.seats[0]], [table.seats[1]]] : [[table.seats[0], table.seats[2]], [table.seats[1], table.seats[3]]];

  async function start() {
    setBusy(true);
    await tableStart();
    setBusy(false);
  }

  return (
    <main className="lobby">
      <header className="lobby__head">
        <Logo compact />
        <div>
          <h1>🔒 Mesa privada</h1>
          <p>{getMode(table.mode)?.name} · até 12 pontos</p>
        </div>
      </header>

      <InviteCard table={table} isHost={isHost} />

      <section className="lobby__teams" aria-label="Lugares">
        {teams.map((list, team) => (
          <div key={team} className={`lobby__team team-${team}`}>
            <h2>{solo ? `Lado ${team === 0 ? 'Azul' : 'Vermelho'}` : TEAM_NAMES[team]}</h2>
            {list.map((s) => (
              <SeatCard key={s.seat} seat={s} table={table} isHost={isHost} />
            ))}
          </div>
        ))}
      </section>

      <footer className="lobby__foot">
        {table.status === 'playing' ? (
          <p className="lobby__wait">
            <span className="spinner" /> Partida em andamento…
          </p>
        ) : isHost ? (
          <>
            {!solo && (
              <button type="button" className="btn btn--ghost" onClick={() => void tableShuffle()}>
                🎲 Sortear lugares
              </button>
            )}
            <button type="button" className="btn btn--big btn--green" disabled={!full || busy} onClick={() => void start()}>
              {full ? 'COMEÇAR PARTIDA' : 'ESPERANDO A MESA ENCHER'}
            </button>
          </>
        ) : (
          <p className="lobby__wait">
            <span className="spinner" /> Esperando {host?.nickname ?? 'o anfitrião'} começar a partida…
          </p>
        )}
        <button type="button" className="btn btn--ghost btn--small" onClick={() => void leaveTable()}>
          🚪 Sair da mesa
        </button>
      </footer>
    </main>
  );
}
