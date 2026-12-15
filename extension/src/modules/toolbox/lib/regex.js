// Testeur d'expressions régulières. L'exécution se fait dans un Worker avec délai maximal : un motif pathologique
// (retour arrière catastrophique) ne peut pas figer le panneau.
export const FLAGS = [['g', 'global'], ['i', 'insensible à la casse'], ['m', 'multiligne'], ['s', 'point = saut de ligne'], ['u', 'unicode']];

export function runRegex({ pattern, flags = '', text = '', replacement = null, maxMatches = 500 }) {
  let re;
  try {
    re = new RegExp(pattern, [...new Set(flags)].join(''));
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).replace(/^Invalid regular expression: /, '') };
  }
  const global = re.global || re.sticky;
  const matches = [];
  let m;
  let truncated = false;
  re.lastIndex = 0;
  while ((m = re.exec(text))) {
    if (matches.length >= maxMatches) {
      truncated = true;
      break;
    }
    matches.push({ index: m.index, end: m.index + m[0].length, text: m[0], groups: m.slice(1).map((g) => (g === undefined ? null : g)), named: m.groups ? { ...m.groups } : {} });
    if (!global) break;
    if (m[0] === '') re.lastIndex++;
  }
  const out = { ok: true, matches, truncated };
  if (replacement != null) {
    try {
      out.replaced = text.replace(new RegExp(pattern, re.flags), replacement);
    } catch (e) {
      out.replaceError = String((e && e.message) || e);
    }
  }
  return out;
}

/** Exécute runRegex dans un Worker ; au-delà du délai, le Worker est tué. */
export function runRegexSafe(args, { timeoutMs = 1500 } = {}) {
  return new Promise((resolve) => {
    let worker;
    try {
      worker = new Worker(new URL('./regex-worker.js', import.meta.url), { type: 'module' });
    } catch {
      return resolve(runRegex(args)); // Worker indisponible : exécution directe (sans protection)
    }
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ ok: false, timeout: true, error: 'Délai dépassé : ce motif semble provoquer un retour arrière catastrophique (par exemple des quantificateurs imbriqués comme (a+)+).' });
    }, timeoutMs);
    worker.onmessage = (e) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      clearTimeout(timer);
      worker.terminate();
      resolve({ ok: false, error: e.message || 'Erreur dans le moteur d\'expressions régulières.' });
    };
    worker.postMessage(args);
  });
}
