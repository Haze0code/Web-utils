// Identifiants et mentions légales (contexte français) : SIREN / SIRET / TVA avec validation, RCS, capital, forme juridique,
// directeur de la publication, hébergeur. Les numéros ne sont retenus que s'ils sont mathématiquement valides.

const digits = (s) => String(s).replace(/\D/g, '');

/** Clé de Luhn (SIREN, SIRET). */
export function luhn(num) {
  const d = digits(num);
  if (!d) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = +d[d.length - 1 - i];
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export const validSiren = (s) => digits(s).length === 9 && luhn(s);
// Les établissements de La Poste (SIREN 356000000) ont un SIRET qui ne respecte pas Luhn : on les accepte par la somme des chiffres.
export const validSiret = (s) => {
  const d = digits(s);
  if (d.length !== 14) return false;
  if (d.startsWith('356000000')) return d.split('').reduce((a, c) => a + +c, 0) % 5 === 0;
  return luhn(d);
};

export const formatSiren = (s) => digits(s).replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
export const formatSiret = (s) => digits(s).replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, '$1 $2 $3 $4');

/** TVA intracommunautaire française : « FR » + clé (2 chiffres) + SIREN. Renvoie {siren, keyOk} ou null. */
export function parseTvaFr(raw) {
  const m = /^FR\s?([0-9A-Z]{2})\s?(\d{3})\s?(\d{3})\s?(\d{3})$/i.exec(String(raw).trim());
  if (!m) return null;
  const siren = m[2] + m[3] + m[4];
  const key = m[1].toUpperCase();
  const keyOk = /^\d\d$/.test(key) ? +key === (12 + 3 * (+siren % 97)) % 97 : null; // clé alphanumérique (ancien système) : non vérifiable ici
  return { number: 'FR' + key + siren, siren, keyOk, sirenOk: validSiren(siren) };
}

export const tvaFromSiren = (siren) => 'FR' + String((12 + 3 * (+digits(siren) % 97)) % 97).padStart(2, '0') + digits(siren);

const FORMES = [
  [/soci[ée]t[ée] par actions simplifi[ée]e unipersonnelle|\bSASU\b/i, 'SASU'],
  [/soci[ée]t[ée] par actions simplifi[ée]e|\bSAS\b/, 'SAS'],
  [/entreprise unipersonnelle [àa] responsabilit[ée] limit[ée]e|\bEURL\b/i, 'EURL'],
  [/soci[ée]t[ée] [àa] responsabilit[ée] limit[ée]e|\bSARL\b/, 'SARL'],
  [/soci[ée]t[ée] anonyme|\bSA\b(?= au capital)/, 'SA'],
  [/soci[ée]t[ée] civile immobili[èe]re|\bSCI\b/, 'SCI'],
  [/soci[ée]t[ée] en nom collectif|\bSNC\b/, 'SNC'],
  [/association (?:loi|régie par la loi) (?:du )?1(?:er)? juillet 1901|association loi 1901/i, 'Association (loi 1901)'],
  [/micro-?entrepreneur|auto-?entrepreneur|entrepreneur individuel/i, 'Entrepreneur individuel'],
];

const NAME = String.raw`[A-ZÀ-ÖØ-Þ][\p{L}'’.-]+(?:[ \t]+(?:de|du|des|la|le|van|von|d'|di|da)?[ \t]*[A-ZÀ-ÖØ-Þ][\p{L}'’.-]+){0,4}`;

/** Extrait les informations légales d'un texte (lignes séparées par \n). Renvoie les valeurs valides et les numéros invalides. */
export function extractLegal(text) {
  const t = String(text || '');
  const out = { siren: '', siret: '', tva: '', rcs: '', capital: '', forme: '', publisher: '', host: '', invalid: [] };

  for (const m of t.matchAll(/SIRET\s*(?:n[°o]\s*)?:?\s*((?:\d[\s.]?){14})\b/gi)) {
    if (validSiret(m[1])) {
      out.siret = digits(m[1]);
      break;
    }
    out.invalid.push('SIRET ' + digits(m[1]));
  }
  for (const m of t.matchAll(/SIREN\s*(?:n[°o]\s*)?:?\s*((?:\d[\s.]?){9})\b/gi)) {
    if (validSiren(m[1])) {
      out.siren = digits(m[1]);
      break;
    }
    out.invalid.push('SIREN ' + digits(m[1]));
  }
  const rcs = /R\.?C\.?S\.?\s+([A-ZÀ-Ö][\p{L}' -]{1,30}?)\s*(?:[AB]\s*)?((?:\d[\s.]?){9})\b/u.exec(t);
  if (rcs) {
    if (validSiren(rcs[2])) {
      out.rcs = `RCS ${rcs[1].trim()} ${formatSiren(rcs[2])}`;
      if (!out.siren) out.siren = digits(rcs[2]);
    } else out.invalid.push('RCS ' + digits(rcs[2]));
  }
  if (!out.siren && out.siret) out.siren = out.siret.slice(0, 9);

  const tva = /\bFR\s?[0-9A-Z]{2}\s?\d{3}\s?\d{3}\s?\d{3}\b/i.exec(t);
  if (tva) {
    const p = parseTvaFr(tva[0]);
    if (p && p.sirenOk && p.keyOk !== false) out.tva = p.number;
    else out.invalid.push('TVA ' + tva[0].replace(/\s+/g, ' '));
  }

  const cap = /capital\s+(?:social\s+)?(?:de|d'un montant de|:)?\s*([\d][\d\s.,]*\d)\s*(?:€|euros?|EUR)/i.exec(t);
  if (cap) out.capital = cap[1].replace(/\s+/g, ' ').trim() + ' €';
  for (const [re, label] of FORMES) {
    if (re.test(t)) {
      out.forme = label;
      break;
    }
  }
  // Libellé insensible à la casse, puis un nom propre (majuscules initiales) sur la même ligne.
  const label = /directeur(?:rice)?\s+(?:de\s+la\s+)?(?:publication|r[ée]daction)\s*(?::|est|-|–)?\s*(?:M\.|Mme|Monsieur|Madame)?\s*/i.exec(t);
  if (label) {
    const name = new RegExp('^(' + NAME + ')', 'u').exec(t.slice(label.index + label[0].length));
    if (name) out.publisher = name[1].trim();
  }
  const host = /(?:h[ée]bergeur|h[ée]berg[ée]e?s?\s+(?:par|chez)|h[ée]bergement)\s*(?:du site)?\s*:?\s*([^\n]{2,90})/i.exec(t);
  if (host) out.host = host[1].replace(/\s+/g, ' ').replace(/[.;,]\s*$/, '').trim();
  return out;
}

// ---------- Tables du registre ----------
export const EFFECTIFS = { '00': '0 salarié', '01': '1 ou 2', '02': '3 à 5', '03': '6 à 9', '11': '10 à 19', '12': '20 à 49', '21': '50 à 99', '22': '100 à 199', '31': '200 à 249', '32': '250 à 499', '41': '500 à 999', '42': '1 000 à 1 999', '51': '2 000 à 4 999', '52': '5 000 à 9 999', '53': '10 000 et plus', NN: 'Non employeur ou inconnu' };
const CATEGORIES = { PME: 'PME', ETI: 'ETI', GE: 'Grande entreprise' };
export const categorieLabel = (c) => CATEGORIES[c] || c || '';

export function formeJuridiqueLabel(code) {
  const c = String(code || '');
  const exact = { 1000: 'Entrepreneur individuel', 5498: 'EURL', 5499: 'SARL', 5710: 'SAS', 5720: 'SASU', 6540: 'SCI' }[c];
  if (exact) return exact;
  if (/^5[56]/.test(c)) return 'Société anonyme (SA)';
  if (/^65/.test(c)) return 'Société civile';
  if (/^92/.test(c)) return 'Association';
  return c ? `Code ${c}` : '';
}
