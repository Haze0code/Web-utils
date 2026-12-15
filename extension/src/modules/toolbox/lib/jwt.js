// Décodage d'un JWT (sans vérification sauf si un secret HMAC est fourni).
import { b64decodeBytes } from './codec.js';

const dec = (part) => {
  const text = new TextDecoder().decode(b64decodeBytes(part));
  return JSON.parse(text);
};

export function decodeJwt(raw, now = Date.now()) {
  const token = String(raw || '').trim().replace(/^bearer\s+/i, '').replace(/\s+/g, '');
  const parts = token.split('.');
  if (parts.length < 2 || parts.length > 3 || parts.some((p, i) => i < 2 && !p)) throw new Error('Un JWT comporte 3 parties séparées par des points (en-tête.charge.signature).');
  let header, payload;
  try {
    header = dec(parts[0]);
    payload = dec(parts[1]);
  } catch {
    throw new Error('Impossible de lire le JWT : l\'en-tête ou la charge n\'est pas du JSON en Base64URL.');
  }
  const claims = [];
  const sec = (n) => (typeof payload[n] === 'number' ? payload[n] * 1000 : null);
  for (const [k, label] of [['iat', 'Émis le'], ['nbf', 'Valide à partir du'], ['exp', 'Expire le']]) {
    const t = sec(k);
    if (t != null) claims.push({ key: k, label, date: new Date(t).toISOString(), ms: t });
  }
  const exp = sec('exp');
  const nbf = sec('nbf');
  const status = exp != null && exp < now ? 'expiré' : nbf != null && nbf > now ? 'pas encore valide' : exp != null ? 'valide' : 'sans expiration';
  const warnings = [];
  if (String(header.alg || '').toLowerCase() === 'none') warnings.push('Algorithme « none » : le jeton n\'est pas signé, il ne prouve rien.');
  if (parts.length === 2 || !parts[2]) warnings.push('Aucune signature.');
  if (exp == null) warnings.push('Pas de date d\'expiration (exp).');
  return { header, payload, signature: parts[2] || '', alg: header.alg || '', claims, status, secondsLeft: exp != null ? Math.round((exp - now) / 1000) : null, warnings, signingInput: parts[0] + '.' + parts[1] };
}

const HASH = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' };

/** Vérifie une signature HMAC (HS256/384/512). Renvoie true/false, ou lève si l'algorithme n'est pas pris en charge. */
export async function verifyHmac(decoded, secret) {
  const hash = HASH[decoded.alg];
  if (!hash) throw new Error(`Vérification impossible pour ${decoded.alg || 'cet algorithme'} : seuls HS256, HS384 et HS512 (secret partagé) sont pris en charge.`);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash }, false, ['verify']);
  let sig;
  try {
    sig = b64decodeBytes(decoded.signature);
  } catch {
    return false;
  }
  return crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(decoded.signingInput));
}
