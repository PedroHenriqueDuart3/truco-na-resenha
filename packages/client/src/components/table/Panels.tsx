import { useState } from 'react';
import { PUBLIC_MESSAGES, SIGNALS, TEAM_MESSAGES } from '@truco/shared';
import { sendChat, sendSignal } from '../../net/actions';
import { SuitMark } from '../cards/SuitIcon';
import { Icon, SignalIcon } from '../icons';

/** Painel de sinais privados (só o parceiro recebe). */
export function SignalsPanel({ onClose, trio = false }: { onClose: () => void; trio?: boolean }) {
  return (
    <div className="popover popover--signals panel" role="dialog" aria-label={trio ? 'Sinais para os parceiros' : 'Sinais para o parceiro'}>
      <header className="popover__head">
        <strong className="with-ico">
          <SignalIcon id="piscar" /> Sinais
        </strong>
        <small>{trio ? 'Só os seus parceiros veem' : 'Só o seu parceiro vê'}</small>
      </header>
      <div className="signals__grid">
        {SIGNALS.map((s) => (
          <button
            type="button"
            key={s.id}
            className="signals__item"
            onClick={() => {
              void sendSignal(s.id);
              onClose();
            }}
          >
            <SignalIcon id={s.id} className="signals__icon" />
            <span className="signals__name">{s.gesture}</span>
            <span className="signals__meaning">
              {s.meaning} {s.suit && <SuitMark suit={s.suit} />}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Falas predefinidas: para a mesa toda ou só para a dupla. */
export function ChatPanel({ onClose, teamChat = true, trio = false }: { onClose: () => void; teamChat?: boolean; trio?: boolean }) {
  const [tab, setTab] = useState<'public' | 'team'>('public');
  const list = tab === 'public' || !teamChat ? PUBLIC_MESSAGES : TEAM_MESSAGES;
  return (
    <div className="popover popover--chat panel" role="dialog" aria-label="Falas">
      <div className="chat__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'public'} className={tab === 'public' ? 'is-active' : ''} onClick={() => setTab('public')}>
          <Icon name="megaphone" /> Mesa
        </button>
        {teamChat && (
          <button type="button" role="tab" aria-selected={tab === 'team'} className={tab === 'team' ? 'is-active' : ''} onClick={() => setTab('team')}>
            <Icon name="lock" /> {trio ? 'Trio' : 'Dupla'}
          </button>
        )}
      </div>
      <div className="chat__list">
        {list.map((m) => (
          <button
            type="button"
            key={m.id}
            className={`chat__item ${m.tone ? `tone-${m.tone}` : ''}`}
            onClick={() => {
              void sendChat(tab, m.id);
              onClose();
            }}
          >
            {m.text}
          </button>
        ))}
      </div>
    </div>
  );
}
