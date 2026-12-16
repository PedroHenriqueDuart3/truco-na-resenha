import { useState } from 'react';
import { AVATARS, BOT_LEVELS, GAME_MODES, getMode, NICKNAME_MAX, validateNickname, type Avatar, type BotLevelId, type GameModeId } from '@truco/shared';
import { playSound, unlockAudio } from '../audio/sound';
import { ConnectionPill, Logo, Modal, SoundToggle } from '../components/common';
import { Icon, LevelBadge } from '../components/icons';
import { createTable, dismissInvite, joinTable, saveProfile, saveProfileAndQueue, startBots } from '../net/actions';
import { useGame } from '../store/useGame';

const BOT_MATCH: Record<GameModeId, string> = {
  'paulista-1v1': 'você contra um robô',
  'paulista-2v2': 'você e um robô parceiro contra dois robôs',
  'paulista-3v3': 'você e dois robôs parceiros contra três robôs',
};

/** Escolha do nível dos robôs. */
function BotPicker({ busy, onPick, onClose }: { busy: boolean; onPick: (level: BotLevelId) => void; onClose: () => void }) {
  const mode = useGame((s) => s.mode);
  return (
    <Modal title="Jogar contra robôs" onClose={onClose}>
      <p>
        {getMode(mode)?.name} · {BOT_MATCH[mode]}. Na mesa, todo robô aparece com o selo <Icon name="bot" />.
      </p>
      <div className="bots__list">
        {BOT_LEVELS.map((l) => (
          <button type="button" key={l.id} className={`bots__item tier-${l.tier}`} disabled={busy} onClick={() => onPick(l.id)}>
            <LevelBadge level={l.id} className="bots__badge" />
            <span className="bots__text">
              <strong>{l.name}</strong>
              <small>{l.description}</small>
            </span>
            <span className="bots__tier" aria-label={`Dificuldade ${l.tier} de 7`}>
              {Array.from({ length: 7 }, (_, i) => (
                <i key={i} className={i < l.tier ? 'is-on' : ''} />
              ))}
            </span>
          </button>
        ))}
      </div>
      <button type="button" className="btn btn--ghost btn--small" onClick={onClose}>
        Cancelar
      </button>
    </Modal>
  );
}

export function HomeScreen() {
  const profile = useGame((s) => s.profile);
  const mode = useGame((s) => s.mode);
  const conn = useGame((s) => s.conn);
  const stats = useGame((s) => s.stats);
  const set = useGame((s) => s.set);
  const [nickname, setNickname] = useState(profile.nickname);
  const [avatar, setAvatar] = useState<Avatar>(profile.avatar);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const invite = useGame((s) => s.invite);
  const [code, setCode] = useState('');

  const validation = validateNickname(nickname);
  const queued = stats?.queued?.[mode] ?? 0;

  async function play() {
    setTouched(true);
    void unlockAudio();
    if (!validation.ok || busy) return;
    playSound('click');
    setBusy(true);
    if (invite) {
      if (await saveProfile(validation.value, avatar)) await joinTable(code);
    } else {
      await saveProfileAndQueue(validation.value, avatar);
    }
    setBusy(false);
  }

  async function newTable() {
    setTouched(true);
    void unlockAudio();
    if (!validation.ok || busy) return;
    playSound('click');
    setBusy(true);
    if (await saveProfile(validation.value, avatar)) await createTable();
    setBusy(false);
  }

  function openBots() {
    setTouched(true);
    void unlockAudio();
    if (!validation.ok) return;
    playSound('click');
    setPicker(true);
  }

  async function pickBots(level: BotLevelId) {
    if (!validation.ok || busy) return;
    playSound('click');
    setBusy(true);
    if (await saveProfile(validation.value, avatar)) await startBots(level);
    setBusy(false);
  }

  return (
    <main className="home">
      <div className="home__brand">
        <Logo />
        <p className="home__tagline">Junta a dupla, puxa a cadeira e grita TRUCO!</p>
      </div>

      <form
        className="home__form panel"
        onSubmit={(e) => {
          e.preventDefault();
          void play();
        }}
      >
        <label className="field">
          <span className="field__label">Seu apelido</span>
          <div className="field__row">
            <span className="field__avatar" aria-hidden="true">{avatar}</span>
            <input
              className="field__input"
              value={nickname}
              maxLength={NICKNAME_MAX + 4}
              placeholder="Como te chamam na mesa?"
              autoComplete="nickname"
              enterKeyHint="go"
              onChange={(e) => setNickname(e.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={touched && !validation.ok}
            />
          </div>
          <span className={`field__hint ${touched && !validation.ok ? 'is-error' : ''}`}>
            {touched && !validation.ok ? validation.error : `Até ${NICKNAME_MAX} caracteres. Sem cadastro, sem senha.`}
          </span>
        </label>

        <fieldset className="avatars">
          <legend className="field__label">Avatar</legend>
          <div className="avatars__grid">
            {AVATARS.map((a) => (
              <button
                type="button"
                key={a}
                className={`avatars__item ${a === avatar ? 'is-active' : ''}`}
                aria-pressed={a === avatar}
                aria-label={`Avatar ${a}`}
                onClick={() => {
                  setAvatar(a);
                  playSound('click');
                }}
              >
                {a}
              </button>
            ))}
          </div>
        </fieldset>

        {invite && (
          <div className="invite">
            <h2><Icon name="lock" /> Convite para mesa privada</h2>
            {invite.peek ? (
              <p>
                Mesa de <strong>{invite.peek.hostNickname}</strong> · {getMode(invite.peek.mode)?.name} · {invite.peek.humans}/{invite.peek.seats} pessoas
                {invite.peek.status === 'playing' ? ' · partida em andamento' : ''}
              </p>
            ) : (
              <p>{invite.error ?? 'Buscando a mesa…'}</p>
            )}
            <input
              className="invite__code"
              value={code}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              placeholder="000000"
              aria-label="Senha da mesa (6 números)"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <button type="button" className="invite__dismiss" onClick={dismissInvite}>
              Ignorar convite
            </button>
          </div>
        )}

        {!invite && (
        <fieldset className="modes">
          <legend className="field__label">Modalidade</legend>
          <div className="modes__list">
            {GAME_MODES.map((m) => (
              <button
                type="button"
                key={m.id}
                disabled={!m.enabled}
                className={`modes__item ${m.id === mode ? 'is-active' : ''}`}
                aria-pressed={m.id === mode}
                onClick={() => set({ mode: m.id })}
              >
                <strong>{m.name}</strong>
                <small>{m.description}</small>
              </button>
            ))}
          </div>
        </fieldset>
        )}

        <button
          type="submit"
          className="btn btn--big btn--green home__play"
          disabled={conn !== 'online' || busy || (!!invite && (code.length !== 6 || !invite.peek))}
        >
          {busy ? 'Entrando…' : invite ? 'ENTRAR NA MESA' : 'JOGAR ONLINE'}
        </button>
        {!invite && (
          <div className="home__alt">
            <button type="button" className="btn btn--blue home__alt-btn" disabled={conn !== 'online' || busy} onClick={openBots}>
              <Icon name="bot" /> Contra robôs
            </button>
            <button type="button" className="btn home__alt-btn" disabled={conn !== 'online' || busy} onClick={() => void newTable()}>
              <Icon name="lock" /> Mesa privada
            </button>
          </div>
        )}
        <p className="home__queued">{!invite && queued > 0 ? `${queued} ${queued === 1 ? 'pessoa esperando' : 'pessoas esperando'} uma mesa agora` : ' '}</p>

        <div className="home__secondary">
          <button type="button" className="btn btn--ghost btn--small" onClick={() => set({ helpOpen: true })}>
            <Icon name="book" /> Como jogar
          </button>
          <SoundToggle />
        </div>
      </form>

      {picker && <BotPicker busy={busy} onPick={(l) => void pickBots(l)} onClose={() => setPicker(false)} />}

      <footer className="home__footer">
        <ConnectionPill />
        <span>Grátis · sem apostas · só diversão</span>
      </footer>
    </main>
  );
}
