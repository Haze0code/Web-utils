// Normalization of a typed domain name (URL, host, capitals, IDN) and registrable domain.
export { registrableDomain } from '../../traffic/lib/analysis.js';

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** Returns the host in lower case (punycode), or '' if the input is not a domain name. */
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
