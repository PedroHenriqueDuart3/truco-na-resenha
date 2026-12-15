import { useState } from 'react';
import { AVATARS, GAME_MODES, NICKNAME_MAX, validateNickname, type Avatar } from '@truco/shared';
import { playSound, unlockAudio } from '../audio/sound';
import { ConnectionPill, Logo, SoundToggle } from '../components/common';
import { saveProfileAndQueue } from '../net/actions';
import { useGame } from '../store/useGame';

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

  const validation = validateNickname(nickname);
  const queued = stats?.queued?.[mode] ?? 0;

  async function play() {
    setTouched(true);
    void unlockAudio();
    if (!validation.ok || busy) return;
    playSound('click');
    setBusy(true);
    await saveProfileAndQueue(validation.value, avatar);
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

        <button type="submit" className="btn btn--big btn--green home__play" disabled={conn !== 'online' || busy}>
          {busy ? 'Entrando…' : 'JOGAR'}
        </button>
        <p className="home__queued">{queued > 0 ? `${queued} ${queued === 1 ? 'pessoa esperando' : 'pessoas esperando'} uma mesa agora` : ' '}</p>

        <div className="home__secondary">
          <button type="button" className="btn btn--ghost btn--small" onClick={() => set({ helpOpen: true })}>
            📖 Como jogar
          </button>
          <SoundToggle />
        </div>
      </form>

      <footer className="home__footer">
        <ConnectionPill />
        <span>Grátis · sem apostas · só diversão</span>
      </footer>
    </main>
  );
}
