// Decoding a JWT (without verification unless an HMAC secret is given).
import { b64decodeBytes } from './codec.js';

const dec = (part) => {
  const text = new TextDecoder().decode(b64decodeBytes(part));
  return JSON.parse(text);
};

export function decodeJwt(raw, now = Date.now()) {
  const token = String(raw || '').trim().replace(/^bearer\s+/i, '').replace(/\s+/g, '');
  const parts = token.split('.');
  if (parts.length < 2 || parts.length > 3 || parts.some((p, i) => i < 2 && !p)) throw new Error('A JWT has 3 parts separated by dots (header.payload.signature).');
  let header, payload;
  try {
    header = dec(parts[0]);
    payload = dec(parts[1]);
  } catch {
    throw new Error('Cannot read the JWT: the header or payload is not Base64URL-encoded JSON.');
  }
  const claims = [];
  const sec = (n) => (typeof payload[n] === 'number' ? payload[n] * 1000 : null);
  for (const [k, label] of [['iat', 'Issued at'], ['nbf', 'Valid from'], ['exp', 'Expires on']]) {
    const t = sec(k);
    if (t != null) claims.push({ key: k, label, date: new Date(t).toISOString(), ms: t });
  }
  const exp = sec('exp');
  const nbf = sec('nbf');
  const status = exp != null && exp < now ? 'expired' : nbf != null && nbf > now ? 'not valid yet' : exp != null ? 'valid' : 'no expiry';
  const warnings = [];
  if (String(header.alg || '').toLowerCase() === 'none') warnings.push('Algorithm "none": the token is not signed, it proves nothing.');
  if (parts.length === 2 || !parts[2]) warnings.push('No signature.');
  if (exp == null) warnings.push('No expiry date (exp).');
  return { header, payload, signature: parts[2] || '', alg: header.alg || '', claims, status, secondsLeft: exp != null ? Math.round((exp - now) / 1000) : null, warnings, signingInput: parts[0] + '.' + parts[1] };
}

const HASH = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' };

/** Verifies an HMAC signature (HS256/384/512). Returns true/false, or throws if the algorithm is not supported. */
export async function verifyHmac(decoded, secret) {
  const hash = HASH[decoded.alg];
  if (!hash) throw new Error(`Cannot verify ${decoded.alg || 'this algorithm'}: only HS256, HS384 and HS512 (shared secret) are supported.`);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash }, false, ['verify']);
  let sig;
  try {
    sig = b64decodeBytes(decoded.signature);
  } catch {
    return false;
  }
  return crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(decoded.signingInput));
}
