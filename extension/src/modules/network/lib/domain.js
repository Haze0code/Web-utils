// Normalisation d'un nom de domaine saisi (URL, hôte, majuscules, IDN) et domaine enregistrable.
export { registrableDomain } from '../../traffic/lib/analysis.js';

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** Renvoie l'hôte en minuscules (punycode), ou '' si la saisie n'est pas un nom de domaine. */
export function normalizeDomain(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  let host;
  try {
    host = new URL(s).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
  if (!host || host.length > 253 || host.includes(':') || isIp(host)) return '';
  const labels = host.split('.');
  return labels.length >= 2 && labels.every((l) => LABEL.test(l)) ? host : '';
}

export const isIp = (s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) || (s.includes(':') && /^[0-9a-f:.]+$/i.test(s));
