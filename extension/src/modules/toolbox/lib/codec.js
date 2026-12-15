// Base64 (classique et URL-safe), encodage d'URL, découpe d'une URL. Tout en UTF-8.
const enc = new TextEncoder();

export function bytesToB64(bytes, { urlSafe = false, pad = true } = {}) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  let s = btoa(bin);
  if (urlSafe) s = s.replace(/\+/g, '-').replace(/\//g, '_');
  return pad ? s : s.replace(/=+$/, '');
}

export const b64encode = (text, opts) => bytesToB64(enc.encode(text), opts);

/** Décodage tolérant : espaces, retours à la ligne, alphabet URL-safe et « = » manquants acceptés. */
export function b64decodeBytes(input) {
  let s = String(input).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('Caractères invalides pour du Base64.');
  s = s.replace(/=+$/, '');
  if (s.length % 4 === 1) throw new Error('Longueur Base64 invalide.');
  s += '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** { text } si le contenu est de l'UTF-8 valide, sinon { binary: true, size, hex }. */
export function b64decode(input) {
  const bytes = b64decodeBytes(input);
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), size: bytes.length };
  } catch {
    return { binary: true, size: bytes.length, hex: [...bytes.slice(0, 64)].map((b) => b.toString(16).padStart(2, '0')).join(' ') + (bytes.length > 64 ? ' …' : '') };
  }
}

export function urlEncode(text, mode = 'component') {
  return mode === 'full' ? encodeURI(text) : encodeURIComponent(text);
}

export function urlDecode(text) {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    throw new Error('Séquence « % » invalide : la chaîne ne peut pas être décodée.');
  }
}

/** Découpe une URL : { href, parts: [[nom, valeur]], params: [{name, value}] }. */
export function parseUrl(input) {
  let u;
  try {
    u = new URL(input.trim());
  } catch {
    throw new Error('URL invalide (le schéma est requis, par exemple https://…).');
  }
  const parts = [['Schéma', u.protocol.replace(':', '')], ['Utilisateur', u.username], ['Mot de passe', u.password && '••••'], ['Hôte', u.hostname], ['Port', u.port || ''], ['Chemin', u.pathname], ['Fragment', u.hash.replace(/^#/, '')]].filter(([, v]) => v);
  return { href: u.href, parts, params: [...u.searchParams].map(([name, value]) => ({ name, value })) };
}
