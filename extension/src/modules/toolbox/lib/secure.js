// Sécurité : codes 2FA, création de JWT, paires de clés, chiffrement de textes et de fichiers. Tout repose sur Web Crypto.
import { b64decodeBytes, bytesToB64 } from './codec.js';

const enc = new TextEncoder();
const b64u = (b) => bytesToB64(b, { urlSafe: true, pad: false });

// ---------- TOTP (RFC 6238) ----------
export function base32Decode(s) {
  const t = s.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!t || /[^A-Z2-7]/.test(t)) throw new Error('Clé invalide : lettres A à Z et chiffres 2 à 7 seulement.');
  const out = [];
  let buf = 0, bits = 0;
  for (const c of t) { buf = (buf << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); buf &= (1 << bits) - 1; } }
  return Uint8Array.from(out);
}
/** Clé seule ou adresse otpauth:// (celle du QR code). */
export function parseOtp(input) {
  const t = input.trim();
  if (!/^otpauth:/i.test(t)) return { secret: base32Decode(t), digits: 6, period: 30, algo: 'SHA-1', label: '', issuer: '' };
  const u = new URL(t);
  if (!/^\/*totp(\/|$)/i.test(u.host + u.pathname) && !/otpauth:\/\/totp/i.test(t)) throw new Error('Seuls les codes basés sur le temps (totp) sont pris en charge.');
  const q = u.searchParams;
  return { secret: base32Decode(q.get('secret') || ''), digits: Math.min(10, +(q.get('digits') || 6)), period: +(q.get('period') || 30) || 30, algo: (q.get('algorithm') || 'SHA1').toUpperCase().replace(/^SHA-?/, 'SHA-'), label: decodeURIComponent(t.replace(/^otpauth:\/\/totp\/?/i, '').split('?')[0]), issuer: q.get('issuer') || '' };
}
export async function totp(o, now = Date.now()) {
  const counter = Math.floor(now / 1000 / o.period);
  const msg = new DataView(new ArrayBuffer(8));
  msg.setUint32(0, Math.floor(counter / 2 ** 32));
  msg.setUint32(4, counter >>> 0);
  const key = await crypto.subtle.importKey('raw', o.secret, { name: 'HMAC', hash: o.algo }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg.buffer));
  const p = h[h.length - 1] & 15;
  const n = ((h[p] & 127) << 24) | (h[p + 1] << 16) | (h[p + 2] << 8) | h[p + 3];
  return { code: String(n % 10 ** o.digits).padStart(o.digits, '0'), left: o.period - (Math.floor(now / 1000) % o.period) };
}

// ---------- JWT ----------
export async function signJwt(payload, secret, alg = 'HS256') {
  if (!secret) throw new Error('Il faut un secret pour signer.');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('La charge utile doit être un objet JSON.');
  const head = b64u(enc.encode(JSON.stringify({ alg, typ: 'JWT' }))) + '.' + b64u(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-' + alg.slice(2) }, false, ['sign']);
  return head + '.' + b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(head))));
}

// ---------- Clés ----------
const pem = (label, bytes) => `-----BEGIN ${label}-----\n${bytesToB64(bytes).replace(/.{1,64}/g, '$&\n')}-----END ${label}-----\n`;
const concat = (...p) => { const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { out.set(x, i); i += x.length; } return out; };
const u32 = (n) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const str = (v) => { const b = typeof v === 'string' ? enc.encode(v) : v; return concat(u32(b.length), b); };
/** Entier positif au format SSH : octet nul devant si le bit de poids fort est à 1. */
const mpint = (b) => { let i = 0; while (i < b.length - 1 && !b[i]) i++; b = b.subarray(i); return str(b[0] & 128 ? concat(Uint8Array.of(0), b) : b); };

export const KEY_TYPES = [['ed25519', 'SSH Ed25519 (conseillé)'], ['rsa-ssh', 'SSH RSA 4096'], ['rsa', 'RSA 2048 (PEM)'], ['ec', 'ECDSA P-256 (PEM, pour JWT ES256)']];

/** Renvoie { public, private, fingerprint? , files: [nomPublic, nomPrivé] }. */
export async function makeKeys(type, comment = '') {
  const s = crypto.subtle;
  const label = comment.trim().replace(/[\r\n]+/g, ' ');
  const print = async (blob) => 'SHA256:' + bytesToB64(new Uint8Array(await s.digest('SHA-256', blob)), { pad: false });
  if (type === 'ed25519') {
    let pair;
    try { pair = await s.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); } catch { throw new Error('Ce navigateur ne sait pas encore créer de clé Ed25519 (Chrome 137 ou plus récent). Choisis SSH RSA.'); }
    const pub = new Uint8Array(await s.exportKey('raw', pair.publicKey));
    const seed = new Uint8Array(await s.exportKey('pkcs8', pair.privateKey)).slice(-32);
    const blob = concat(str('ssh-ed25519'), str(pub));
    const chk = crypto.getRandomValues(new Uint8Array(4));
    let priv = concat(chk, chk, str('ssh-ed25519'), str(pub), str(concat(seed, pub)), str(label));
    for (let i = 1; priv.length % 8; i++) priv = concat(priv, Uint8Array.of(i));
    const file = concat(enc.encode('openssh-key-v1\0'), str('none'), str('none'), str(''), u32(1), str(blob), str(priv));
    // ssh coupe à 70 caractères ; la dernière ligne doit se terminer par un retour.
    return { public: `ssh-ed25519 ${bytesToB64(blob)}${label ? ' ' + label : ''}\n`, private: `-----BEGIN OPENSSH PRIVATE KEY-----\n${bytesToB64(file).replace(/.{1,70}/g, '$&\n')}-----END OPENSSH PRIVATE KEY-----\n`, fingerprint: await print(blob), files: ['id_ed25519.pub', 'id_ed25519'] };
  }
  if (type === 'ec') {
    const pair = await s.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    return { public: pem('PUBLIC KEY', new Uint8Array(await s.exportKey('spki', pair.publicKey))), private: pem('PRIVATE KEY', new Uint8Array(await s.exportKey('pkcs8', pair.privateKey))), files: ['cle-publique.pem', 'cle-privee.pem'] };
  }
  const ssh = type === 'rsa-ssh';
  const pair = await s.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: ssh ? 4096 : 2048, publicExponent: Uint8Array.of(1, 0, 1), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const priv = pem('PRIVATE KEY', new Uint8Array(await s.exportKey('pkcs8', pair.privateKey)));
  if (!ssh) return { public: pem('PUBLIC KEY', new Uint8Array(await s.exportKey('spki', pair.publicKey))), private: priv, files: ['cle-publique.pem', 'cle-privee.pem'] };
  const jwk = await s.exportKey('jwk', pair.publicKey);
  const blob = concat(str('ssh-rsa'), mpint(b64decodeBytes(jwk.e)), mpint(b64decodeBytes(jwk.n)));
  return { public: `ssh-rsa ${bytesToB64(blob)}${label ? ' ' + label : ''}\n`, private: priv, fingerprint: await print(blob), files: ['id_rsa.pub', 'id_rsa'] };
}

// ---------- Chiffrement par mot de passe : PBKDF2 (600 000 tours) puis AES-256-GCM ----------
// Format : « WUE1 » | sel (16) | vecteur (12) | données chiffrées et authentifiées.
const MAGIC = enc.encode('WUE1');
const ROUNDS = 600000;
async function derive(pass, salt, use) {
  if (!pass) throw new Error('Il faut un mot de passe.');
  const base = await crypto.subtle.importKey('raw', enc.encode(pass.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}
export async function encryptBytes(data, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(pass, salt, 'encrypt');
  return concat(MAGIC, salt, iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, key, data)));
}
export const isEncrypted = (b) => b.length >= 48 && MAGIC.every((x, i) => b[i] === x);
export async function decryptBytes(b, pass) {
  if (!isEncrypted(b)) throw new Error('Ces données n\'ont pas été chiffrées par Web-utils.');
  const key = await derive(pass, b.slice(4, 20), 'decrypt');
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(20, 32), additionalData: MAGIC }, key, b.slice(32))); } catch { throw new Error('Mot de passe incorrect, ou données modifiées.'); }
}
/** Un fichier garde son nom : il est rangé au début des données chiffrées. */
export const packFile = (name, bytes) => { const n = enc.encode(name).slice(0, 65535); return concat(Uint8Array.of(n.length >> 8, n.length & 255), n, bytes); };
export function unpackFile(b) {
  const n = (b[0] << 8) | b[1];
  return { name: new TextDecoder().decode(b.subarray(2, 2 + n)).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'fichier', bytes: b.slice(2 + n) };
}
export const encryptText = async (t, pass) => bytesToB64(await encryptBytes(enc.encode(t), pass));
export const decryptText = async (t, pass) => new TextDecoder().decode(await decryptBytes(b64decodeBytes(t), pass));
