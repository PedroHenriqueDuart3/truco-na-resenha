// Gera os ícones PNG do PWA (192 e 512) sem dependências externas.
// Desenho procedural: moldura de madeira, feltro verde, duas cartas (♥ e ♣).
// Uso: node scripts/gen-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'client', 'public');

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      // supersampling 3x3 para bordas suaves
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < 3; sy++)
        for (let sx = 0; sx < 3; sx++) {
          const [pr, pg, pb, pa] = pixel((x + (sx + 0.5) / 3) / size, (y + (sy + 0.5) / 3) / size);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? r / a : 0;
      raw[o + 1] = a ? g / a : 0;
      raw[o + 2] = a ? b / a : 0;
      raw[o + 3] = (a / 9) * 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const roundRect = (x, y, x0, y0, x1, y1, r) => {
  const cx = Math.max(x0 + r, Math.min(x, x1 - r));
  const cy = Math.max(y0 + r, Math.min(y, y1 - r));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= x0 && x <= x1 && y >= y0 && y <= y1;
};
const rot = (x, y, cx, cy, deg) => {
  const a = (deg * Math.PI) / 180;
  const dx = x - cx, dy = y - cy;
  return [cx + dx * Math.cos(a) + dy * Math.sin(a), cy - dx * Math.sin(a) + dy * Math.cos(a)];
};
const heart = (x, y) => {
  // coração implícito: (x²+y²-1)³ - x²y³ <= 0
  const X = x * 1.15, Y = -y * 1.15 + 0.15;
  return (X * X + Y * Y - 1) ** 3 - X * X * Y ** 3 <= 0;
};
const club = (x, y) =>
  (x) ** 2 + (y + 0.42) ** 2 < 0.2 || (x + 0.4) ** 2 + (y - 0.12) ** 2 < 0.2 || (x - 0.4) ** 2 + (y - 0.12) ** 2 < 0.2 || (Math.abs(x) < 0.1 + (y - 0.1) * 0.35 && y > 0.05 && y < 0.95);

function pixel(u, v) {
  // fundo (sangria para ícones "maskable")
  if (!roundRect(u, v, 0, 0, 1, 1, 0.22)) return [0, 0, 0, 0];
  let col = [122, 75, 34];
  if (roundRect(u, v, 0.055, 0.055, 0.945, 0.945, 0.18)) {
    const d = Math.hypot(u - 0.5, v - 0.42);
    const t = Math.min(1, d / 0.62);
    col = [42 + (11 - 42) * t, 138 + (69 - 138) * t, 87 + (41 - 87) * t];
  }
  // carta da esquerda (♥)
  {
    const [x, y] = rot(u, v, 0.4, 0.55, -14);
    if (roundRect(x, y, 0.26, 0.3, 0.54, 0.7, 0.03)) {
      col = [251, 245, 230];
      if (heart((x - 0.4) / 0.09, (y - 0.47) / 0.09)) col = [198, 47, 47];
    }
  }
  // carta da direita (♣ — zap)
  {
    const [x, y] = rot(u, v, 0.6, 0.55, 12);
    if (roundRect(x, y, 0.46, 0.3, 0.74, 0.7, 0.03)) {
      col = [251, 245, 230];
      if (club((x - 0.6) / 0.1, (y - 0.47) / 0.1)) col = [31, 29, 26];
    }
  }
  // faixa vermelha inferior
  if (roundRect(u, v, 0.2, 0.75, 0.8, 0.86, 0.03)) col = [232, 72, 62];
  if (roundRect(u, v, 0.3, 0.795, 0.7, 0.815, 0.01)) col = [255, 246, 230];
  return [...col, 1];
}

for (const size of [192, 512]) {
  writeFileSync(join(OUT, `icon-${size}.png`), png(size, pixel));
  console.log(`icon-${size}.png gerado`);
}
