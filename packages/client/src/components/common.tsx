import type { ReactNode } from 'react';
import { makeCard } from '@truco/shared';
import { setSoundEnabled } from '../audio/sound';
import { useGame } from '../store/useGame';
import { CardFace } from './cards/CardFace';
import { Icon } from './icons';

const LOGO_CARDS = [makeCard('7', 'ouros'), makeCard('4', 'paus'), makeCard('3', 'copas')];

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`logo ${compact ? 'logo--compact' : ''}`} aria-label="Truco na Resenha">
      <div className="logo__fan" aria-hidden="true">
        {LOGO_CARDS.map((c, i) => (
          <div key={c.id} className="logo__card" style={{ ['--i' as string]: i - 1 }}>
            <CardFace card={c} />
          </div>
        ))}
      </div>
      <div className="logo__word">TRUCO</div>
      <div className="logo__ribbon">na Resenha</div>
    </div>
  );
}

export function Toasts() {
  const toasts = useGame((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast--${t.tone}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose?: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal panel" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function ConnectionPill() {
  const conn = useGame((s) => s.conn);
  const stats = useGame((s) => s.stats);
  const label = conn === 'online' ? 'Conectado' : conn === 'connecting' ? 'Conectando…' : 'Sem conexão';
  return (
    <div className={`conn-pill conn-pill--${conn}`}>
      <span className="conn-pill__dot" />
      {label}
      {conn === 'online' && stats && <span className="conn-pill__stats">· {stats.online} online · {stats.playing} jogando</span>}
    </div>
  );
}

export function OfflineBanner() {
  const conn = useGame((s) => s.conn);
  if (conn === 'online') return null;
  return (
    <div className="offline-banner" role="alert">
      <span className="spinner" /> {conn === 'connecting' ? 'Reconectando…' : 'Conexão perdida — tentando voltar…'}
    </div>
  );
}

export function SoundToggle() {
  const sound = useGame((s) => s.settings.sound);
  const update = useGame((s) => s.updateSettings);
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={sound ? 'Desligar som' : 'Ligar som'}
      title={sound ? 'Som ligado' : 'Som desligado'}
      onClick={() => {
        setSoundEnabled(!sound);
        update({ sound: !sound });
      }}
    >
      <Icon name={sound ? 'soundOn' : 'soundOff'} />
    </button>
  );
}
