/**
 * Validação de apelidos — usada no cliente (feedback imediato) e no servidor (autoridade).
 */

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 16;

/** Letras (com acentos), números, espaço e alguns símbolos simples. */
const ALLOWED = /^[\p{L}\p{N} _.\-]+$/u;

/**
 * Lista curta de termos ofensivos (raízes). A comparação é feita sobre o texto
 * normalizado (sem acentos, sem separadores e com "leet speak" revertido).
 */
const BLOCKED_ROOTS = [
  'porra', 'caralh', 'buceta', 'boceta', 'xoxota', 'piroca', 'cuzao', 'cuzinho', 'arrombad',
  'filhodaputa', 'viado', 'sapatao', 'traveco', 'crioulo', 'retardad', 'mongoloide', 'vagabund',
  'merda', 'bosta', 'foder', 'fodase', 'punheta', 'nazi', 'hitler', 'estupr', 'pedofil',
  'fuck', 'shit', 'bitch', 'nigger', 'nigga', 'faggot', 'whore', 'pussy',
];

/** Palavras curtas/ambíguas: bloqueadas só quando aparecem como palavra inteira. */
const BLOCKED_WORDS = [
  'puta', 'puto', 'putinha', 'pinto', 'rola', 'cu', 'fdp', 'pqp', 'vtnc', 'tnc', 'bicha', 'macaco', 'vadia',
  'piranha', 'corno', 'babaca', 'otario', 'foda', 'cunt', 'dick', 'cock',
];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's' };

function normalizeForFilter(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[0-9@$]/g, (c) => LEET[c] ?? c)
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1');
}

export type NicknameResult = { ok: true; value: string } | { ok: false; error: string };

export function validateNickname(input: unknown): NicknameResult {
  if (typeof input !== 'string') return { ok: false, error: 'Apelido inválido.' };
  const value = input.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (value.length < NICKNAME_MIN) return { ok: false, error: `Use pelo menos ${NICKNAME_MIN} caracteres.` };
  if ([...value].length > NICKNAME_MAX) return { ok: false, error: `Use no máximo ${NICKNAME_MAX} caracteres.` };
  if (!ALLOWED.test(value)) return { ok: false, error: 'Use apenas letras, números, espaço, ponto, hífen ou _.' };
  if (!/\p{L}/u.test(value)) return { ok: false, error: 'O apelido precisa ter pelo menos uma letra.' };
  const normalized = normalizeForFilter(value);
  const words = value.split(/[\s_.\-]+/).map(normalizeForFilter).filter(Boolean);
  const blocked =
    BLOCKED_ROOTS.some((root) => normalized.includes(root.replace(/(.)\1+/g, '$1'))) ||
    words.some((w) => BLOCKED_WORDS.some((b) => b.replace(/(.)\1+/g, '$1') === w));
  if (blocked) return { ok: false, error: 'Esse apelido não é permitido. Escolha outro.' };
  return { ok: true, value };
}
