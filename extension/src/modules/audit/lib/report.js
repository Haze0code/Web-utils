// Synthèse : points d'attention, liste de contrôle et fiche texte (Markdown).
import { formatSiren, formatSiret, parseTvaFr } from './legal.js';
import { CATEGORIES } from '../../tech/lib/techs.js';

/** Fusionne les infos légales de plusieurs pages (la première valeur trouvée gagne, avec sa source). */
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

/** Points d'attention : constats factuels à vérifier, pas des conclusions juridiques. */
export function buildFindings(a) {
  const f = [];
  const add = (area, text) => f.push({ area, text });
  if (a.page && !a.page.meta.https) add('Site', 'La page est servie en HTTP, sans chiffrement.');
  const l = a.legal;
  if (l) {
    if (l.invalid.length) add('Légal', 'Numéro(s) invalide(s) affiché(s) sur le site : ' + l.invalid.join(', ') + '.');
    if (l.tva && l.siren && parseTvaFr(l.tva).siren !== l.siren) add('Légal', 'Le numéro de TVA ne correspond pas au SIREN affiché.');
    if (l.siret && l.siren && !l.siret.startsWith(l.siren)) add('Légal', 'Le SIRET ne correspond pas au SIREN affiché.');
  }
  if (a.links && !a.links.legal.length && !(l && l.siren)) add('Légal', 'Aucune page de mentions légales repérée et aucun SIREN trouvé sur le site.');
  if (a.links && !a.links.privacy.length) add('Données', 'Aucune page de politique de confidentialité repérée.');
  if (a.tech) {
    if (a.tech.trackers > 0 && !a.tech.consent.length) add('Données', `${a.tech.trackers} traceur(s) détecté(s) mais aucun outil de consentement reconnu (à vérifier : certains sites utilisent une solution maison).`);
    if (a.tech.security && a.tech.security.headersOk && a.tech.security.present < 3) add('Sécurité', `Seulement ${a.tech.security.present} en-tête(s) de sécurité sur ${a.tech.security.total} (page d'accueil).`);
  }
  const r = a.registry;
  if (r && !r.notFound) {
    if (!r.active) add('Entreprise', 'Le registre indique une entreprise cessée' + (r.closed ? ' le ' + r.closed : '') + '.');
    if (r.created && Date.now() - Date.parse(r.created) < 365 * 86400000) add('Entreprise', 'Entreprise créée il y a moins d\'un an (' + r.created + ').');
  }
  const n = a.network;
  if (n) {
    const rd = n.rdap;
    if (rd && !rd.notFound && rd.daysToExpiry != null && rd.daysToExpiry < 30) add('Domaine', rd.daysToExpiry < 0 ? 'Le nom de domaine semble expiré.' : `Le nom de domaine expire dans ${rd.daysToExpiry} jours.`);
    if (n.email && n.email.receivesMail) {
      if (!n.email.spf.present) add('Domaine', 'Le domaine reçoit du courrier mais n\'a pas de SPF.');
      if (!n.email.dmarc.present) add('Domaine', 'Pas de DMARC : l\'usurpation d\'adresse n\'est pas bloquée.');
    }
    if (n.ct && n.ct.active.length && Math.min(...n.ct.active.map((c) => c.daysLeft)) < 14) add('Domaine', 'Un certificat expire dans moins de 14 jours.');
  }
  return f;
}

/** Liste de contrôle : présence d'éléments attendus (le texte dit toujours « Présent » ou « Absent », jamais la couleur seule). */
export function buildChecklist(a) {
  const l = a.legal || {};
  const c = a.contacts || { emails: [], phones: [], addresses: [] };
  const links = a.links || {};
  const row = (label, present, detail = '') => ({ label, present: !!present, detail });
  return [
    row('Mentions légales', (links.legal || []).length > 0 || l.siren, (links.legal || [])[0] ? links.legal[0].url : ''),
    row('Numéro SIREN valide', l.siren, l.siren ? formatSiren(l.siren) : ''),
    row('Numéro de TVA valide', l.tva, l.tva),
    row('Politique de confidentialité', (links.privacy || []).length > 0),
    row('Conditions générales (CGV / CGU)', (links.terms || []).length > 0),
    row('Moyen de contact (e-mail ou téléphone)', c.emails.length || c.phones.length),
    row('Adresse postale', c.addresses.length, c.addresses[0] || ''),
    row('Page de contact', (links.contact || []).length > 0),
    row('Outil de consentement aux cookies', a.tech && a.tech.consent.length, a.tech ? a.tech.consent.join(', ') : ''),
  ];
}

const line = (k, v) => (v ? `- **${k}** : ${v}\n` : '');

export function toMarkdown(a) {
  const m = a.page ? a.page.meta : {};
  const l = a.legal || {};
  const r = a.registry && !a.registry.notFound ? a.registry : null;
  const c = a.contacts || { emails: [], phones: [], addresses: [], socials: [] };
  let md = `# Fiche : ${(a.org && (a.org.legalName || a.org.name)) || (r && r.name) || m.siteName || a.host}\n\n_Analyse du ${new Date(a.at).toLocaleString('fr-FR')} · ${a.url}_\n\n`;
  md += '## Identité\n' + line('Site', a.host) + line('Titre', m.title) + line('Description', m.description) + line('Langue', m.lang);
  md += '\n## Informations légales (affichées sur le site)\n' + line('SIREN', l.siren && formatSiren(l.siren)) + line('SIRET', l.siret && formatSiret(l.siret)) + line('TVA', l.tva) + line('RCS', l.rcs) + line('Capital', l.capital) + line('Forme', l.forme) + line('Directeur de la publication', l.publisher) + line('Hébergeur', l.host);
  if (r) {
    md += '\n## Registre officiel\n' + line('Dénomination', r.name) + line('Forme juridique', r.forme) + line('Activité (NAF)', r.naf) + line('Création', r.created) + line('État', r.active ? 'Active' : 'Cessée') + line('Effectif', r.effectif) + line('Catégorie', r.category) + line('Siège', r.siege.address) + line('Dirigeants', r.directors.map((d) => `${d.name} (${d.role})`).join(' ; ')) + line('Chiffre d\'affaires', r.revenue && `${new Intl.NumberFormat('fr-FR').format(r.revenue.ca)} € (${r.revenue.year})`) + line('Source', r.url);
  }
  md += '\n## Contacts\n' + line('E-mails', c.emails.map((e) => e.email).join(', ')) + line('Téléphones', c.phones.map((p) => p.phone).join(', ')) + line('Adresses', c.addresses.join(' ; ')) + c.socials.map((s) => `- **${s.network}** : ${s.url}\n`).join('');
  if (a.tech) {
    md += '\n## Technique\n';
    const by = new Map();
    for (const t of a.tech.results.filter((x) => !x.implied)) by.set(t.category, [...(by.get(t.category) || []), t.name + (t.version ? ' ' + t.version : '')]);
    for (const [cat, names] of by) md += line(CATEGORIES[cat], names.join(', '));
  }
  const f = buildFindings(a);
  if (f.length) md += '\n## Points d\'attention\n' + f.map((x) => `- ${x.area} : ${x.text}\n`).join('');
  md += '\n_Constats automatiques tirés d\'indices publics ; ils sont à vérifier et ne constituent pas un avis juridique._\n';
  return md;
}
