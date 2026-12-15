// Registre officiel des entreprises françaises (API publique « Recherche d'entreprises », data.gouv.fr) à partir d'un SIREN.
import { EFFECTIFS, categorieLabel, formeJuridiqueLabel, tvaFromSiren, validSiren } from './legal.js';

export function mapCompany(r) {
  const siege = r.siege || {};
  const finances = r.finances || {};
  const years = Object.keys(finances).sort();
  const last = years.length ? { year: years[years.length - 1], ...finances[years[years.length - 1]] } : null;
  return {
    siren: r.siren,
    name: r.nom_complet || r.nom_raison_sociale || '',
    sigle: r.sigle || '',
    forme: formeJuridiqueLabel(r.nature_juridique),
    naf: r.activite_principale || '',
    created: r.date_creation || '',
    closed: r.date_fermeture || '',
    active: r.etat_administratif !== 'C',
    effectif: EFFECTIFS[r.tranche_effectif_salarie] || '',
    category: categorieLabel(r.categorie_entreprise),
    establishments: { total: r.nombre_etablissements ?? null, open: r.nombre_etablissements_ouverts ?? null },
    siege: { siret: siege.siret || '', address: siege.adresse || '', active: siege.etat_administratif !== 'F' },
    directors: (r.dirigeants || []).slice(0, 10).map((d) => ({ name: [d.prenoms, d.nom].filter(Boolean).join(' ') || d.denomination || '', role: d.qualite || '', legalEntity: d.type_dirigeant === 'personne morale' })),
    revenue: last && last.ca != null ? { year: last.year, ca: last.ca, net: last.resultat_net ?? null } : null,
    ess: !!(r.complements && r.complements.est_ess),
    tva: tvaFromSiren(r.siren),
    url: 'https://annuaire-entreprises.data.gouv.fr/entreprise/' + r.siren,
  };
}

export async function fetchCompany(siren, { fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  if (!validSiren(siren)) throw new Error('SIREN invalide.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`https://recherche-entreprises.api.gouv.fr/search?q=${siren}&per_page=1`, { headers: { accept: 'application/json' }, credentials: 'omit', signal: ctrl.signal });
    if (res.status === 429) throw new Error('trop de requêtes : réessaie dans une minute');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    const hit = (j.results || []).find((r) => r.siren === siren);
    return hit ? mapCompany(hit) : { notFound: true };
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('Registre officiel : délai dépassé.');
    throw new Error('Registre officiel indisponible (' + ((e && e.message) || 'erreur réseau') + ').');
  } finally {
    clearTimeout(timer);
  }
}
