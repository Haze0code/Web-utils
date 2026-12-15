// Summary: points of attention, checklist and text profile (Markdown).
import { formatSiren, formatSiret, parseTvaFr } from './legal.js';
import { CATEGORIES } from '../../tech/lib/techs.js';

/** Merges the legal information of several pages (the first value found wins, with its source). */
export function mergeLegal(perPage) {
  const out = { siren: '', siret: '', tva: '', rcs: '', capital: '', forme: '', publisher: '', host: '', invalid: [], sources: {} };
  for (const { url, legal } of perPage) {
    for (const k of ['siren', 'siret', 'tva', 'rcs', 'capital', 'forme', 'publisher', 'host']) {
      if (!out[k] && legal[k]) {
        out[k] = legal[k];
        out.sources[k] = url;
      }
    }
    for (const i of legal.invalid) if (!out.invalid.includes(i)) out.invalid.push(i);
  }
  return out;
}

export function mergeContacts(perPage) {
  const uniq = (key, items) => {
    const m = new Map();
    items.forEach((x) => m.has(x[key]) || m.set(x[key], x));
    return [...m.values()];
  };
  const all = perPage.flatMap((p) => p.data);
  return {
    emails: uniq('email', all.flatMap((d) => d.emails)).slice(0, 12),
    phones: uniq('phone', all.flatMap((d) => d.phones)).slice(0, 8),
    addresses: [...new Set(all.flatMap((d) => d.addresses))].slice(0, 5),
    socials: uniq('url', all.flatMap((d) => d.socials)),
  };
}

const days = (s) => Math.floor((Date.parse(s) - Date.now()) / 86400000);

/** Points of attention: factual findings to check, not legal conclusions. */
export function buildFindings(a) {
  const f = [];
  const add = (area, text) => f.push({ area, text });
  if (a.page && !a.page.meta.https) add('Site', 'The page is served over HTTP, without encryption.');
  const l = a.legal;
  if (l) {
    if (l.invalid.length) add('Legal', 'Invalid number(s) shown on the site: ' + l.invalid.join(', ') + '.');
    if (l.tva && l.siren && parseTvaFr(l.tva).siren !== l.siren) add('Legal', 'The VAT number does not match the SIREN shown.');
    if (l.siret && l.siren && !l.siret.startsWith(l.siren)) add('Legal', 'The SIRET does not match the SIREN shown.');
  }
  if (a.links && !a.links.legal.length && !(l && l.siren)) add('Legal', 'No legal notice page found and no SIREN found on the site.');
  if (a.links && !a.links.privacy.length) add('Data', 'No privacy policy page found.');
  if (a.tech) {
    if (a.tech.trackers > 0 && !a.tech.consent.length) add('Data', `${a.tech.trackers} tracker(s) detected but no known consent tool (to check: some sites use a custom solution).`);
    if (a.tech.security && a.tech.security.headersOk && a.tech.security.present < 3) add('Security', `Only ${a.tech.security.present} security header(s) out of ${a.tech.security.total} (home page).`);
  }
  const r = a.registry;
  if (r && !r.notFound) {
    if (!r.active) add('Company', 'The registry lists the company as closed' + (r.closed ? ' on ' + r.closed : '') + '.');
    if (r.created && Date.now() - Date.parse(r.created) < 365 * 86400000) add('Company', 'Company created less than a year ago (' + r.created + ').');
  }
  const n = a.network;
  if (n) {
    const rd = n.rdap;
    if (rd && !rd.notFound && rd.daysToExpiry != null && rd.daysToExpiry < 30) add('Domain', rd.daysToExpiry < 0 ? 'The domain name appears to have expired.' : `The domain name expires in ${rd.daysToExpiry} days.`);
    if (n.email && n.email.receivesMail) {
      if (!n.email.spf.present) add('Domain', 'The domain receives mail but has no SPF.');
      if (!n.email.dmarc.present) add('Domain', 'No DMARC: address spoofing is not blocked.');
    }
    if (n.ct && n.ct.active.length && Math.min(...n.ct.active.map((c) => c.daysLeft)) < 14) add('Domain', 'A certificate expires in less than 14 days.');
  }
  return f;
}

/** Checklist: presence of expected elements (the text always says "Present" or "Missing", never color alone). */
export function buildChecklist(a) {
  const l = a.legal || {};
  const c = a.contacts || { emails: [], phones: [], addresses: [] };
  const links = a.links || {};
  const row = (label, present, detail = '') => ({ label, present: !!present, detail });
  return [
    row('Legal notice', (links.legal || []).length > 0 || l.siren, (links.legal || [])[0] ? links.legal[0].url : ''),
    row('Valid SIREN number', l.siren, l.siren ? formatSiren(l.siren) : ''),
    row('Valid VAT number', l.tva, l.tva),
    row('Privacy policy', (links.privacy || []).length > 0),
    row('Terms and conditions', (links.terms || []).length > 0),
    row('Contact method (email or phone)', c.emails.length || c.phones.length),
    row('Postal address', c.addresses.length, c.addresses[0] || ''),
    row('Contact page', (links.contact || []).length > 0),
    row('Cookie consent tool', a.tech && a.tech.consent.length, a.tech ? a.tech.consent.join(', ') : ''),
  ];
}

const line = (k, v) => (v ? `- **${k}**: ${v}\n` : '');

export function toMarkdown(a) {
  const m = a.page ? a.page.meta : {};
  const l = a.legal || {};
  const r = a.registry && !a.registry.notFound ? a.registry : null;
  const c = a.contacts || { emails: [], phones: [], addresses: [], socials: [] };
  let md = `# Profile: ${(a.org && (a.org.legalName || a.org.name)) || (r && r.name) || m.siteName || a.host}\n\n_Analyzed on ${new Date(a.at).toLocaleString('en-GB')} · ${a.url}_\n\n`;
  md += '## Identity\n' + line('Site', a.host) + line('Title', m.title) + line('Description', m.description) + line('Language', m.lang);
  md += '\n## Legal information (shown on the site)\n' + line('SIREN', l.siren && formatSiren(l.siren)) + line('SIRET', l.siret && formatSiret(l.siret)) + line('VAT', l.tva) + line('RCS', l.rcs) + line('Capital', l.capital) + line('Legal form', l.forme) + line('Publication director', l.publisher) + line('Hosting provider', l.host);
  if (r) {
    md += '\n## Official registry\n' + line('Legal name', r.name) + line('Legal form', r.forme) + line('Activity (NAF)', r.naf) + line('Created', r.created) + line('Status', r.active ? 'Active' : 'Closed') + line('Workforce', r.effectif) + line('Category', r.category) + line('Head office', r.siege.address) + line('Directors', r.directors.map((d) => `${d.name} (${d.role})`).join('; ')) + line('Revenue', r.revenue && `${new Intl.NumberFormat('en-GB').format(r.revenue.ca)} € (${r.revenue.year})`) + line('Source', r.url);
  }
  md += '\n## Contacts\n' + line('Emails', c.emails.map((e) => e.email).join(', ')) + line('Phone numbers', c.phones.map((p) => p.phone).join(', ')) + line('Addresses', c.addresses.join('; ')) + c.socials.map((s) => `- **${s.network}**: ${s.url}\n`).join('');
  if (a.tech) {
    md += '\n## Technical\n';
    const by = new Map();
    for (const t of a.tech.results.filter((x) => !x.implied)) by.set(t.category, [...(by.get(t.category) || []), t.name + (t.version ? ' ' + t.version : '')]);
    for (const [cat, names] of by) md += line(CATEGORIES[cat], names.join(', '));
  }
  const f = buildFindings(a);
  if (f.length) md += '\n## Points to watch\n' + f.map((x) => `- ${x.area}: ${x.text}\n`).join('');
  md += '\n_Automatic findings drawn from public clues; they need checking and are not legal advice._\n';
  return md;
}
