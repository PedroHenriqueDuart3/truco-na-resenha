import type { CSSProperties, ReactNode } from 'react';
import { cardLabel, MANILHA_NICKNAME, type Card } from '@truco/shared';
import { CardBack, CardFace } from './CardFace';

export type CardSize = 'xs' | 'sm' | 'md' | 'lg';

interface Props {
  card: Card | null;
  size?: CardSize;
  faceDown?: boolean;
  manilha?: boolean;
  selected?: boolean;
  disabled?: boolean;
  dim?: boolean;
  winner?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
  children?: ReactNode;
  label?: string;
}

export function PlayingCard({ card, size = 'md', faceDown, manilha, selected, disabled, dim, winner, className = '', style, onClick, children, label }: Props) {
  const showBack = faceDown || !card;
  const classes = [
    'pcard',
    `pcard--${size}`,
    selected && 'is-selected',
    disabled && 'is-disabled',
    dim && 'is-dim',
    winner && 'is-winner',
    manilha && !showBack && 'is-manilha',
    onClick && 'is-clickable',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  const aria = label ?? (showBack ? 'Carta virada' : `${cardLabel(card!)}${manilha ? ' (manilha)' : ''}`);
  const content = (
    <>
      {showBack ? <CardBack /> : <CardFace card={card!} />}
      {manilha && !showBack && card && (
        <span className="pcard__badge" title="Manilha">
          {MANILHA_NICKNAME[card.suit].toUpperCase()}
        </span>
      )}
      {children}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={classes} style={style} onClick={onClick} disabled={disabled} aria-label={aria} aria-pressed={selected}>
        {content}
      </button>
    );
  }
  return (
    <div className={classes} style={style} role="img" aria-label={aria}>
      {content}
    </div>
  );
}
