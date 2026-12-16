import type { Suit } from '@truco/shared';

/** Naipes desenhados como vetores (caixa 100×100), idênticos em qualquer aparelho. */
export function SuitShape({ suit }: { suit: Suit }) {
  switch (suit) {
    case 'copas':
      return <path d="M50 90 C22 70 4 54 4 32 C4 16 16 5 30 5 C40 5 47 11 50 19 C53 11 60 5 70 5 C84 5 96 16 96 32 C96 54 78 70 50 90 Z" />;
    case 'ouros':
      return <path d="M50 3 L88 50 L50 97 L12 50 Z" />;
    case 'espadas':
      return (
        <path d="M50 4 C78 28 96 42 96 61 C96 75 85 84 73 84 C64 84 57 80 54 73 C55 83 59 91 67 97 L33 97 C41 91 45 83 46 73 C43 80 36 84 27 84 C15 84 4 75 4 61 C4 42 22 28 50 4 Z" />
      );
    case 'paus':
      return (
        <g>
          <circle cx="50" cy="27" r="21" />
          <circle cx="26" cy="58" r="21" />
          <circle cx="74" cy="58" r="21" />
          <path d="M44 50 L56 50 C56 74 60 88 69 97 L31 97 C40 88 44 74 44 50 Z" />
        </g>
      );
  }
}

/** Naipe no meio do texto, do tamanho da letra (o caractere vira emoji em alguns celulares). */
export function SuitMark({ suit }: { suit: Suit }) {
  return (
    <svg viewBox="0 0 100 100" className="ico suit-mark" aria-hidden="true" fill={suit === 'copas' || suit === 'ouros' ? '#ff7a6e' : 'currentColor'}>
      <SuitShape suit={suit} />
    </svg>
  );
}

export function SuitIcon({ suit, size = 16, className }: { suit: Suit; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden="true" fill="currentColor">
      <SuitShape suit={suit} />
    </svg>
  );
}
