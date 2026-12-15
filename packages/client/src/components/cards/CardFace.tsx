/**
 * Frente da carta em SVG (viewBox 100×140). Design próprio:
 *  - números com distribuição tradicional de naipes;
 *  - Ás com naipe grande;
 *  - figuras (Q, J, K) com moldura e ornamento simples.
 */
import { memo } from 'react';
import { SUIT_COLOR, type Card, type Rank } from '@truco/shared';
import { SuitShape } from './SuitIcon';

/** Posições dos naipes (coluna 1..3, linha 1..7) para cada número. */
const PIPS: Partial<Record<Rank, [number, number][]>> = {
  '2': [[2, 1], [2, 7]],
  '3': [[2, 1], [2, 4], [2, 7]],
  '4': [[1, 1], [3, 1], [1, 7], [3, 7]],
  '5': [[1, 1], [3, 1], [2, 4], [1, 7], [3, 7]],
  '6': [[1, 1], [3, 1], [1, 4], [3, 4], [1, 7], [3, 7]],
  '7': [[1, 1], [3, 1], [2, 2.5], [1, 4], [3, 4], [1, 7], [3, 7]],
};

const COL_X = [0, 32, 50, 68];
const rowY = (r: number) => 34 + (r - 1) * (72 / 6);

function Pip({ suit, x, y, size, flip }: { suit: Card['suit']; x: number; y: number; size: number; flip?: boolean }) {
  const s = size / 100;
  return (
    <g transform={`translate(${x} ${y}) ${flip ? 'rotate(180)' : ''} scale(${s}) translate(-50 -50)`}>
      <SuitShape suit={suit} />
    </g>
  );
}

function Ornament({ rank }: { rank: 'Q' | 'J' | 'K' }) {
  // Pequenos ornamentos: coroa (K), tiara (Q), chapéu com pena (J).
  if (rank === 'K')
    return <path d="M36 50 L40 38 L46 46 L50 34 L54 46 L60 38 L64 50 Z" fill="var(--gold)" stroke="#7a5310" strokeWidth="1.2" />;
  if (rank === 'Q')
    return (
      <g fill="var(--gold)" stroke="#7a5310" strokeWidth="1.2">
        <path d="M38 50 Q50 36 62 50 Z" />
        <circle cx="50" cy="40" r="3" />
      </g>
    );
  return (
    <g stroke="#7a5310" strokeWidth="1.2">
      <path d="M38 50 L62 50 L58 42 L42 42 Z" fill="var(--gold)" />
      <path d="M58 42 Q68 30 64 24 Q60 34 54 40" fill="#e35d4f" />
    </g>
  );
}

export const CardFace = memo(function CardFace({ card }: { card: Card }) {
  const color = SUIT_COLOR[card.suit] === 'red' ? 'var(--card-red)' : 'var(--card-black)';
  const isFace = card.rank === 'Q' || card.rank === 'J' || card.rank === 'K';
  const pips = PIPS[card.rank];
  return (
    <svg viewBox="0 0 100 140" className="card-svg" aria-hidden="true">
      <rect x="1" y="1" width="98" height="138" rx="9" fill="var(--cream)" />
      <rect x="4" y="4" width="92" height="132" rx="7" fill="none" stroke="var(--cream-2)" strokeWidth="1.5" />
      <g fill={color}>
        {/* cantos */}
        <text x="11" y="24" textAnchor="middle" className="card-rank">{card.rank}</text>
        <Pip suit={card.suit} x={11} y={33} size={11} />
        <g transform="rotate(180 50 70)">
          <text x="11" y="24" textAnchor="middle" className="card-rank">{card.rank}</text>
          <Pip suit={card.suit} x={11} y={33} size={11} />
        </g>

        {card.rank === 'A' && <Pip suit={card.suit} x={50} y={70} size={46} />}

        {pips && pips.map(([c, r], i) => <Pip key={i} suit={card.suit} x={COL_X[c]} y={rowY(r)} size={17} flip={r > 4} />)}

        {isFace && (
          <g>
            <rect x="22" y="24" width="56" height="92" rx="6" fill="#f6eedb" stroke={color} strokeWidth="1.6" />
            <rect x="26" y="28" width="48" height="84" rx="4" fill="none" stroke="var(--gold)" strokeWidth="1" strokeDasharray="2 2" />
            <Ornament rank={card.rank as 'Q' | 'J' | 'K'} />
            <text x="50" y="86" textAnchor="middle" className="card-face-letter">{card.rank}</text>
            <Pip suit={card.suit} x={50} y={101} size={13} />
          </g>
        )}
      </g>
    </svg>
  );
});

export const CardBack = memo(function CardBack() {
  return (
    <svg viewBox="0 0 100 140" className="card-svg" aria-hidden="true">
      <defs>
        <pattern id="tr-back" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="12" height="12" fill="#8f1f2d" />
          <rect width="6" height="6" fill="#a82a39" />
        </pattern>
      </defs>
      <rect x="1" y="1" width="98" height="138" rx="9" fill="var(--cream)" />
      <rect x="6" y="6" width="88" height="128" rx="6" fill="url(#tr-back)" />
      <rect x="6" y="6" width="88" height="128" rx="6" fill="none" stroke="var(--gold)" strokeWidth="1.5" />
      <circle cx="50" cy="70" r="20" fill="#5e111b" stroke="var(--gold)" strokeWidth="2" />
      <text x="50" y="78" textAnchor="middle" className="card-back-mono">TR</text>
    </svg>
  );
});
