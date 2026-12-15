// Base64 (classic and URL-safe), URL encoding, URL splitting. All in UTF-8.
const enc = new TextEncoder();

export function bytesToB64(bytes, { urlSafe = false, pad = true } = {}) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  let s = btoa(bin);
  if (urlSafe) s = s.replace(/\+/g, '-').replace(/\//g, '_');
  return pad ? s : s.replace(/=+$/, '');
}

export const b64encode = (text, opts) => bytesToB64(enc.encode(text), opts);

/** Tolerant decoding: spaces, line breaks, URL-safe alphabet and missing "=" are accepted. */
export function b64decodeBytes(input) {
  let s = String(input).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('Invalid characters for Base64.');
  s = s.replace(/=+$/, '');
  if (s.length % 4 === 1) throw new Error('Invalid Base64 length.');
  s += '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** { text } if the content is valid UTF-8, otherwise { binary: true, size, hex }. */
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
    throw new Error('Invalid "%" sequence: the string cannot be decoded.');
  }
}

/** Splits a URL: { href, parts: [[name, value]], params: [{name, value}] }. */
export function parseUrl(input) {
  let u;
  try {
    u = new URL(input.trim());
  } catch {
    throw new Error('Invalid URL (the scheme is required, for example https://…).');
  }
  const parts = [['Schema', u.protocol.replace(':', '')], ['Username', u.username], ['Password', u.password && '••••'], ['Host', u.hostname], ['Port', u.port || ''], ['Path', u.pathname], ['Fragment', u.hash.replace(/^#/, '')]].filter(([, v]) => v);
  return { href: u.href, parts, params: [...u.searchParams].map(([name, value]) => ({ name, value })) };
}
