// Variables {{nom}} : définies par l'utilisateur, plus quelques variables dynamiques {{$uuid}}, {{$timestamp}}, {{$isoDate}}.
const TOKEN = /\{\{\s*([\w$.-]+)\s*\}\}/g;

function uuid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

const DYNAMIC = {
  $uuid: () => uuid(),
  $timestamp: () => String(Math.floor(Date.now() / 1000)),
  $isoDate: () => new Date().toISOString(),
};

/** Remplace les variables ; renvoie le texte et la liste des variables sans valeur. */
export function substitute(text, vars = {}) {
  const missing = new Set();
  const out = String(text ?? '').replace(TOKEN, (m, name) => {
    if (Object.prototype.hasOwnProperty.call(vars, name)) return vars[name];
    if (DYNAMIC[name]) return DYNAMIC[name]();
    missing.add(name);
    return m;
  });
  return { text: out, missing: [...missing] };
}

export function varNames(text) {
  return [...new Set([...String(text ?? '').matchAll(TOKEN)].map((m) => m[1]))].filter((n) => !DYNAMIC[n]);
}
