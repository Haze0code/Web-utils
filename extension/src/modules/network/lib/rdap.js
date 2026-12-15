// Enregistrement d'un domaine via RDAP (successeur de WHOIS) : bureau d'enregistrement, dates, statuts.
const prop = (vcard, key) => ((vcard || [])[1] || []).find((x) => x[0] === key);

export function parseRdap(j, now = Date.now()) {
  const ev = (a) => (j.events || []).find((e) => e.eventAction === a);
  const registrarEnt = (j.entities || []).find((e) => (e.roles || []).includes('registrar'));
  const fn = registrarEnt && prop(registrarEnt.vcardArray, 'fn');
  const expires = ev('expiration') && ev('expiration').eventDate;
  return {
    domain: (j.ldhName || '').toLowerCase(),
    registrar: (fn && fn[3]) || '',
    created: (ev('registration') || {}).eventDate || '',
    changed: (ev('last changed') || {}).eventDate || '',
    expires: expires || '',
    daysToExpiry: expires ? Math.floor((Date.parse(expires) - now) / 86400000) : null,
    status: j.status || [],
    nameservers: (j.nameservers || []).map((n) => (n.ldhName || '').toLowerCase()).filter(Boolean),
    dnssec: !!(j.secureDNS && j.secureDNS.delegationSigned),
  };
}

export async function fetchRdap(domain, { fetchImpl = globalThis.fetch, timeoutMs = 10000, now } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl('https://rdap.org/domain/' + encodeURIComponent(domain), { headers: { accept: 'application/rdap+json, application/json' }, credentials: 'omit', signal: ctrl.signal });
    if (res.status === 404) return { notFound: true };
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return parseRdap(await res.json(), now);
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('RDAP : délai dépassé.');
    throw new Error('RDAP indisponible (' + ((e && e.message) || 'erreur réseau') + ').');
  } finally {
    clearTimeout(timer);
  }
}
