// Générateurs : UUID v4 / v7, mots de passe, jetons aléatoires. Aléa cryptographique uniquement (crypto.getRandomValues).
export const uuidV4 = () => crypto.randomUUID();

export function uuidV7(now = Date.now()) {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const ts = BigInt(now);
  for (let i = 0; i < 6; i++) b[i] = Number((ts >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Entier uniforme dans [0, max[ sans biais (rejet). */
export function randomInt(max) {
  if (max <= 0 || max > 2 ** 32) throw new Error('Borne invalide.');
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % max;
}

export const SETS = { lower: 'abcdefghijklmnopqrstuvwxyz', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', symbols: '!@#$%^&*()-_=+[]{};:,.?/' };
const AMBIGUOUS = /[0O1lI|`'"]/g;

/** Mot de passe contenant au moins un caractère de chaque jeu choisi. Renvoie { password, bits }. */
export function password({ length = 20, lower = true, upper = true, digits = true, symbols = true, noAmbiguous = false } = {}) {
  const chosen = Object.entries({ lower, upper, digits, symbols }).filter(([, on]) => on).map(([k]) => (noAmbiguous ? SETS[k].replace(AMBIGUOUS, '') : SETS[k]));
  if (!chosen.length) throw new Error('Choisis au moins un type de caractères.');
  if (length < chosen.length || length > 256) throw new Error(`La longueur doit être comprise entre ${chosen.length} et 256.`);
  const pool = chosen.join('');
  const chars = chosen.map((set) => set[randomInt(set.length)]);
  while (chars.length < length) chars.push(pool[randomInt(pool.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return { password: chars.join(''), bits: Math.floor(length * Math.log2(pool.length)) };
}

export function token(bytes = 32, format = 'hex') {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  if (format === 'hex') return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  const s = btoa(String.fromCharCode(...b));
  return format === 'base64url' ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
}
