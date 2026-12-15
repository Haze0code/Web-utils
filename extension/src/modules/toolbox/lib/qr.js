// Générateur de QR code (norme ISO/IEC 18004) écrit pour ce projet : mode octet (UTF-8), correction
// d'erreurs L, M, Q ou H, versions 1 à 25, choix automatique du meilleur masque. Fonctions pures.

// ---------- Corps de Galois GF(256), polynôme 0x11D ----------
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsGenerator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= mul(g[j], EXP[i]); }
    g = next;
  }
  return g;
}

export function rsEncode(data, n) {
  const gen = rsGenerator(n);
  const res = new Array(n).fill(0);
  for (const d of data) {
    const factor = d ^ res.shift();
    res.push(0);
    for (let i = 0; i < n; i++) res[i] ^= mul(gen[i + 1], factor);
  }
  return res;
}

// ---------- Tables de la norme : codewords de correction par bloc et nombre de blocs (index = version) ----------
const ECC_PER_BLOCK = {
  L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26],
  M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28],
  Q: [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30],
  H: [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30],
};
const NUM_BLOCKS = {
  L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12],
  M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21],
  Q: [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29],
  H: [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35],
};
/** Nombre de modules disponibles pour les données et la correction. */
function rawModules(v) {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
  return r;
}
const totalCodewords = (v) => Math.floor(rawModules(v) / 8);
const FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };

function alignmentPositions(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2;
  const size = 17 + 4 * v;
  const step = v === 32 ? 26 : Math.ceil((size - 13) / (n - 1) / 2) * 2;
  const out = [6];
  for (let p = size - 7; out.length < n; p -= step) out.splice(1, 0, p);
  return out;
}

const dataCapacity = (v, lvl) => totalCodewords(v) - ECC_PER_BLOCK[lvl][v] * NUM_BLOCKS[lvl][v];

function bchFormat(data) {
  let d = data << 10;
  for (let i = 14; i >= 10; i--) if (d & (1 << i)) d ^= 0x537 << (i - 10);
  return ((data << 10) | d) ^ 0x5412;
}

function bchVersion(v) {
  let d = v << 12;
  for (let i = 17; i >= 12; i--) if (d & (1 << i)) d ^= 0x1f25 << (i - 12);
  return (v << 12) | d;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** Renvoie { size, version, level, mask, modules: boolean[][] }. */
export function makeQr(text, level = 'M') {
  const bytes = new TextEncoder().encode(String(text));
  let version = 0;
  for (let v = 1; v <= 25; v++) {
    const countBits = v < 10 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 <= dataCapacity(v, level) * 8) { version = v; break; }
  }
  if (!version) throw new Error(`Texte trop long pour un QR code (niveau ${level}) : ${bytes.length} octets.`);
  const v = version;
  const size = 17 + 4 * v;
  // Flux de bits : mode octet, longueur, données, terminateur, bourrage.
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const cap = dataCapacity(v, level) * 8;
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0; data.length < cap / 8; pad++) data.push(pad % 2 ? 0x11 : 0xec);
  // Blocs, correction d'erreurs, entrelacement.
  const ecLen = ECC_PER_BLOCK[level][v], nb = NUM_BLOCKS[level][v], total = totalCodewords(v);
  const shortBlocks = nb - (total % nb), shortLen = Math.floor(total / nb);
  const blocks = [];
  let k = 0;
  for (let i = 0; i < nb; i++) { const len = shortLen - ecLen + (i < shortBlocks ? 0 : 1); const d = data.slice(k, k + len); k += len; blocks.push({ d, e: rsEncode(d, ecLen) }); }
  const final = [];
  for (let i = 0; i <= shortLen - ecLen; i++) for (const b of blocks) if (i < b.d.length) final.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) final.push(b.e[i]);
  // Matrice : motifs fixes.
  const m = Array.from({ length: size }, () => new Array(size).fill(null));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (r, c, val) => { m[r][c] = val; reserved[r][c] = true; };
  const finder = (r0, c0) => { for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) { const rr = r0 + r, cc = c0 + c; if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue; const on = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)); set(rr, cc, on); } };
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const al = alignmentPositions(v);
  for (const r of al) for (const c of al) {
    if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  set(size - 8, 8, true); // module sombre
  for (let i = 0; i < 9; i++) { if (!reserved[8][i]) reserved[8][i] = true; if (!reserved[i][8]) reserved[i][8] = true; }
  for (let i = 0; i < 8; i++) { reserved[8][size - 1 - i] = true; reserved[size - 1 - i][8] = true; }
  if (v >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { reserved[i][size - 11 + j] = true; reserved[size - 11 + j][i] = true; }
  // Placement en zigzag.
  const dataBits = [];
  for (const cw of final) for (let i = 7; i >= 0; i--) dataBits.push((cw >>> i) & 1);
  let bi = 0, up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let n = 0; n < size; n++) {
      const r = up ? size - 1 - n : n;
      for (let c = col; c > col - 2; c--) if (!reserved[r][c]) m[r][c] = !!dataBits[bi++];
    }
    up = !up;
  }
  // Essai des 8 masques, garde le moins pénalisé.
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const g = m.map((row, r) => row.map((val, c) => (reserved[r][c] ? val : val !== MASKS[mask](r, c))));
    drawFormat(g, size, level, mask, v);
    const p = penalty(g);
    if (!best || p < best.p) best = { p, g, mask };
  }
  return { size, version: v, level, mask: best.mask, modules: best.g };
}

function drawFormat(g, size, level, mask, v) {
  const f = bchFormat((FORMAT_BITS[level] << 3) | mask);
  const bit = (i) => !!((f >>> i) & 1);
  // Première copie, autour du repère en haut à gauche.
  for (let i = 0; i <= 5; i++) g[i][8] = bit(i);
  g[7][8] = bit(6);
  g[8][8] = bit(7);
  g[8][7] = bit(8);
  for (let i = 9; i < 15; i++) g[8][14 - i] = bit(i);
  // Seconde copie : ligne 8 à droite, colonne 8 en bas.
  for (let i = 0; i < 8; i++) g[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) g[size - 15 + i][8] = bit(i);
  g[size - 8][8] = true; // module toujours sombre
  if (v >= 7) {
    const vb = bchVersion(v);
    for (let i = 0; i < 18; i++) { const b = !!((vb >>> i) & 1); const a = Math.floor(i / 3), c = (i % 3) + size - 11; g[a][c] = b; g[c][a] = b; }
  }
}

function penalty(g) {
  const n = g.length;
  let p = 0;
  // Règle 1 : suites de 5 modules identiques ou plus (lignes et colonnes).
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) {
    let run = 1;
    for (let j = 1; j < n; j++) {
      const a = pass ? g[j][i] : g[i][j], b = pass ? g[j - 1][i] : g[i][j - 1];
      if (a === b) { run++; if (j === n - 1 && run >= 5) p += run - 2; }
      else { if (run >= 5) p += run - 2; run = 1; }
    }
  }
  // Règle 2 : blocs 2×2.
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) { const v = g[r][c]; if (v === g[r][c + 1] && v === g[r + 1][c] && v === g[r + 1][c + 1]) p += 3; }
  // Règle 3 : motifs ressemblant aux repères.
  const pat = [true, false, true, true, true, false, true];
  for (let r = 0; r < n; r++) for (let c = 0; c < n - 6; c++) {
    for (const vert of [false, true]) {
      let ok = true;
      for (let k = 0; k < 7 && ok; k++) ok = (vert ? g[c + k][r] : g[r][c + k]) === pat[k];
      if (!ok) continue;
      const light = (a, b) => { for (let k = a; k < b; k++) { if (k < 0 || k >= n) continue; if (vert ? g[k][r] : g[r][k]) return false; } return true; };
      if (light(c - 4, c) || light(c + 7, c + 11)) p += 40;
    }
  }
  // Règle 4 : équilibre sombre / clair.
  const dark = g.reduce((s, row) => s + row.filter(Boolean).length, 0);
  p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}

/** SVG avec zone de silence de 4 modules. */
export function qrSvg(qr, { scale = 8, dark = '#000000', light = '#ffffff' } = {}) {
  const q = 4, s = qr.size + q * 2;
  let path = '';
  qr.modules.forEach((row, r) => row.forEach((on, c) => { if (on) path += `M${c + q},${r + q}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s * scale}" height="${s * scale}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/><path d="${path}" fill="${dark}"/></svg>`;
}
