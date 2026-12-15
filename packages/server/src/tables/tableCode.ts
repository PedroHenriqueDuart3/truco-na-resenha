/**
 * Senha de 6 dígitos das mesas privadas.
 *
 * Cada dígito vem de `crypto.randomInt` (via Rng), ou seja, aleatoriedade
 * criptográfica e uniforme. Senhas "fáceis de chutar" são descartadas e uma nova
 * é sorteada (amostragem por rejeição: as senhas aceitas continuam equiprováveis).
 */
import type { Rng } from '../engine/rng';

/** Senhas previsíveis: repetidas, em sequência, espelhadas ou com padrão. */
export function isWeakCode(code: string): boolean {
  if (!/^\d{6}$/.test(code)) return true;
  const d = [...code].map(Number);

  // Passo constante (mod 10): 000000, 111111, 123456, 987654, 135791, 890123…
  const step = (d[1] - d[0] + 10) % 10;
  if (d.every((x, i) => i === 0 || (x - d[i - 1] + 10) % 10 === step)) return true;

  // Dois dígitos ou menos: 121212, 112211, 100100, 900009…
  if (new Set(d).size <= 2) return true;

  // Metade repetida (123123) ou espelhada (123321).
  if (code.slice(0, 3) === code.slice(3)) return true;
  if (code === [...code].reverse().join('')) return true;

  // Três dígitos iguais seguidos (105557, 222914).
  if (/(\d)\1\1/.test(code)) return true;

  // Quatro dígitos seguidos em sequência crescente ou decrescente (912345, 076543).
  for (let i = 0; i + 4 <= 6; i++) {
    const w = d.slice(i, i + 4);
    if (w.every((x, j) => j === 0 || x - w[j - 1] === 1)) return true;
    if (w.every((x, j) => j === 0 || x - w[j - 1] === -1)) return true;
  }
  return false;
}

export function generateTableCode(rng: Rng): string {
  for (;;) {
    const code = rng.int(1_000_000).toString().padStart(6, '0');
    if (!isWeakCode(code)) return code;
  }
}
