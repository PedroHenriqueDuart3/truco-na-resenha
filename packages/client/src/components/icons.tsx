/**
 * Ícones do jogo. Nada de emojis na interface: eles mudam de aparência em cada
 * aparelho. (Os avatares são a exceção: fazem parte da identidade do jogador.)
 *
 *  - Ícones de ação: traço, da biblioteca Lucide (licença ISC).
 *  - Sinais e níveis de robô: desenhos próprios do projeto, em SVG.
 */
import type { ReactNode } from 'react';
import { getBotLevel, type BotLevelId, type SignalId } from '@truco/shared';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Copy,
  Crown,
  Dices,
  DoorOpen,
  Gauge,
  Link2,
  Lock,
  Megaphone,
  Menu,
  MessageCircle,
  Plus,
  RefreshCw,
  Share2,
  User,
  Vibrate,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';

const ICONS = {
  arrow: ArrowRight,
  book: BookOpen,
  bot: Bot,
  chat: MessageCircle,
  close: X,
  copy: Copy,
  crown: Crown,
  dice: Dices,
  door: DoorOpen,
  gauge: Gauge,
  link: Link2,
  lock: Lock,
  megaphone: Megaphone,
  menu: Menu,
  offline: WifiOff,
  plus: Plus,
  refresh: RefreshCw,
  share: Share2,
  soundOff: VolumeX,
  soundOn: Volume2,
  user: User,
  vibrate: Vibrate,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** Ícone decorativo: acompanha o tamanho e a cor do texto ao redor. */
export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  const Glyph = ICONS[name];
  return <Glyph className={`ico ${className}`} strokeWidth={2.25} aria-hidden="true" focusable="false" />;
}

/** Marca de robô ao lado de um nome (sempre com texto para leitores de tela). */
export function BotMark() {
  return (
    <span className="bot-mark" role="img" aria-label="robô" title="Robô">
      <Icon name="bot" />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Sinais                                                              */
/* ------------------------------------------------------------------ */

const INK = '#3a2205';
const line = { fill: 'none', stroke: INK, strokeWidth: 2.1, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const Eye = ({ x, y = 13.5 }: { x: number; y?: number }) => <ellipse cx={x} cy={y} rx={1.7} ry={2.1} fill={INK} />;

function Face({ children }: { children: ReactNode }) {
  return (
    <>
      <circle cx="16" cy="16.4" r="14" fill="#c47f16" />
      <circle cx="16" cy="15.6" r="13.6" fill="#ffc650" />
      <ellipse cx="12" cy="7.2" rx="6" ry="2.8" fill="#fff" opacity="0.35" transform="rotate(-18 12 7.2)" />
      {children}
    </>
  );
}

/** Mão aberta: dedos e palma com contorno escuro. */
function Hand() {
  const shape = 'M11.4 18V8.4M15.6 17V5.6M19.9 17V6.6M24 18.5v-8M11.6 22.5 6.6 17M13.5 17.5h8.4v4.2a4.2 4.2 0 0 1-8.4 0z';
  const base = { strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <>
      <path d={shape} fill="#c47f16" stroke="#c47f16" strokeWidth="6.4" {...base} />
      <path d={shape} fill="#ffc650" stroke="#ffc650" strokeWidth="3.8" {...base} />
      <path d="M4.2 8.6q.6-3 3.2-4.4M2 5.8q.8-2.6 2.8-4" fill="none" stroke="#ffe3a3" strokeWidth="1.6" strokeLinecap="round" />
    </>
  );
}

const SIGNAL_ART: Record<SignalId, ReactNode> = {
  piscar: (
    <Face>
      <Eye x={11} />
      <path d="M18.4 14.2q2.6-2.8 5.2 0" {...line} />
      <path d="M10 19.4q6 5.6 12 0" {...line} />
    </Face>
  ),
  sobrancelha: (
    <Face>
      <path d="M8.2 10.8h5.4M18.4 8.2q2.8-2.4 5.4.2" {...line} />
      <Eye x={11} y={15} />
      <Eye x={21} y={13.6} />
      <path d="M11.6 22.2 20.6 20.6" {...line} />
    </Face>
  ),
  careta: (
    <Face>
      <path d="m8.6 11 4 2.4-4 2.4M23.4 11l-4 2.4 4 2.4" {...line} />
      <path d="m9.4 22.4 2.2-2.2 2.2 2.2 2.2-2.2 2.2 2.2 2.2-2.2 2.2 2.2" {...line} />
    </Face>
  ),
  bochecha: (
    // A língua empurra a bochecha, que estufa para fora do contorno do rosto.
    <g transform="translate(-1.6 0)">
      <circle cx="27.6" cy="20.2" r="5.9" fill="#c47f16" />
      <Face>
        <Eye x={10.4} y={12.4} />
        <Eye x={20.6} y={12.4} />
        <path d="M8.8 20.6q4.4 1.8 9-.2" {...line} />
      </Face>
      <circle cx="27.4" cy="19.6" r="5.5" fill="#ffc650" />
      <ellipse cx="27.6" cy="19.6" rx="3.5" ry="3.2" fill="#ff8f6b" opacity="0.75" />
      <path d="M21.8 15.8q-2.2 3.8 0 7.6" {...line} />
    </g>
  ),
  lingua: (
    <Face>
      <Eye x={11} y={12.8} />
      <Eye x={21} y={12.8} />
      <path d="M13.4 19.6h6v3.6a3 3 0 0 1-6 0z" fill="#ff6a5c" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M9.4 18.2q6.6 3 13.2 0" {...line} />
    </Face>
  ),
  sorriso: (
    <Face>
      <path d="M8.4 14q2.6-3.2 5.2 0M18.4 14q2.6-3.2 5.2 0" {...line} />
      <path d="M9.2 18.2h13.6q-.8 6.6-6.8 6.6t-6.8-6.6z" fill="#fff" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
    </Face>
  ),
  duvida: (
    <>
      <Face>
        <path d="M7.8 10.4q2.6-1.8 5.2-.4" {...line} />
        <Eye x={10.8} y={14.6} />
        <Eye x={19.4} y={14.6} />
        <path d="M11.4 22.4q3-2.4 7.2-.8" {...line} />
      </Face>
      <circle cx="25" cy="7" r="6.6" fill="#17408a" />
      <circle cx="25" cy="6.7" r="5.9" fill="#3b8cff" />
      <path d="M23 5.5a2 2 0 1 1 2.9 1.8q-.9.5-.9 1.3" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="25" cy="10.4" r=".95" fill="#fff" />
    </>
  ),
  aceno: <Hand />,
};

export function SignalIcon({ id, className = '' }: { id: SignalId; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={`ico ${className}`} aria-hidden="true" focusable="false">
      {SIGNAL_ART[id]}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Níveis dos robôs                                                    */
/* ------------------------------------------------------------------ */

const chevrons = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const y = 12.6 + (n - 1) * 1.9 - i * 3.8;
    return `M7.8 ${y}l4.2-3 4.2 3`;
  }).join('');

const stroke = (d: string, color: string, width = 2) => <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />;

const LEVEL_ART: Record<BotLevelId, { rim: string; body: string; mark: ReactNode }> = {
  bronze: { rim: '#7a4318', body: '#d18a4a', mark: stroke(chevrons(1), '#fff1e0') },
  ouro: { rim: '#95600c', body: '#f4b53f', mark: stroke(chevrons(2), '#4a2c02') },
  platina: { rim: '#4f6476', body: '#b8cad8', mark: stroke(chevrons(3), '#22343f', 1.8) },
  diamante: {
    rim: '#17639a',
    body: '#4cb8f0',
    mark: (
      <>
        <path d="M8.7 7.2h6.6l2.2 3.2L12 17l-5.5-6.6z" fill="#e9f9ff" />
        {stroke('M6.8 10.4h10.4M9.9 10.4 12 16.2l2.1-5.8L12 7.4z', '#17639a', 0.9)}
      </>
    ),
  },
  mestre: { rim: '#4a2a96', body: '#9a74f2', mark: <path d="m6.6 8.2 2.9 2.6L12 6.6l2.5 4.2 2.9-2.6-1.1 7.6H7.7z" fill="#ffe08a" stroke="#4a2a96" strokeWidth="0.7" strokeLinejoin="round" /> },
  elite: {
    rim: '#861a13',
    body: '#f25a4c',
    mark: (
      <>
        {stroke('m7.6 6.8 7.4 8.4M16.4 6.8 9 15.2', '#fff4ec', 1.9)}
        {stroke('m13.2 16.2 3-2.6M10.8 16.2l-3-2.6', '#ffd476', 1.7)}
      </>
    ),
  },
  desafiante: {
    rim: '#ffc650',
    body: '#2b1620',
    mark: (
      <>
        <path d="M12.4 4.8c.5 3 4.5 4.6 4.5 8.4a4.9 4.9 0 0 1-9.8 0c0-2 1-3.2 2-4.2.1 1.2.6 1.9 1.3 2.2-.2-2.4.4-4.8 2-6.4z" fill="#ff5a4f" />
        <path d="M12.2 11c.3 1.5 2.1 2 2.1 3.9a2.3 2.3 0 0 1-4.6 0c0-1.6 1.7-2.2 2.5-3.9z" fill="#ffd476" />
      </>
    ),
  },
};

/** Escudo do nível do robô. */
export function LevelBadge({ level, className = '' }: { level: BotLevelId; className?: string }) {
  const art = LEVEL_ART[level];
  return (
    <svg viewBox="0 0 24 24" className={`ico ${className}`} role="img" aria-label={`Nível ${getBotLevel(level)?.name ?? level}`} focusable="false">
      <path d="M12 .8 21.6 4v7.6c0 6-4 9.8-9.6 11.8C6.4 21.4 2.4 17.6 2.4 11.6V4z" fill={art.rim} />
      <path d="M12 2.7 19.9 5.3v6.3c0 4.9-3.2 8-7.9 9.8-4.7-1.8-7.9-4.9-7.9-9.8V5.3z" fill={art.body} />
      <path d="M12 2.7 4.1 5.3v6.3c0 4.9 3.2 8 7.9 9.8z" fill="#fff" opacity="0.14" />
      {art.mark}
    </svg>
  );
}
