// Empreinte carbone d'une visite, d'après le modèle Sustainable Web Design (v4).
// Énergie par Go transféré (kWh) : centres de données, réseaux, appareils, en fonctionnement et en fabrication.
export const KWH_PER_GB = { operational: 0.055 + 0.059 + 0.080, embodied: 0.012 + 0.013 + 0.081 };
export const GRIDS = { world: 494, france: 56, eu: 251 }; // gCO2e / kWh (moyennes annuelles publiées)

// Échelle de notation SWD v4 (gCO2e par visite).
const RATINGS = [[0.04, 'A+'], [0.079, 'A'], [0.145, 'B'], [0.209, 'C'], [0.278, 'D'], [0.359, 'E'], [Infinity, 'F']];

/** bytes : octets transférés pendant la visite. */
export function carbon(bytes, grid = GRIDS.world) {
  const gb = bytes / 1e9;
  const kwh = gb * (KWH_PER_GB.operational + KWH_PER_GB.embodied);
  const grams = kwh * grid;
  return { gb, kwh, grams, rating: RATINGS.find(([max]) => grams <= max)[1] };
}

/** Octets transférés d'après les mesures du navigateur (taille compressée si la ressource venait du cache). */
export function visitBytes(p) {
  const res = p.resources.reduce((n, r) => n + (r.transfer || r.encoded || 0), 0);
  return res + (p.nav ? p.nav.transfer || p.nav.decoded || 0 : 0);
}

/** Équivalences parlantes pour 10 000 visites. */
export function equivalents(grams) {
  const kg = (grams * 10000) / 1000;
  return [['Kilomètres en voiture thermique', (kg / 0.193).toFixed(1)], ['Charges de smartphone', Math.round((grams * 10000) / 8.2).toLocaleString('fr-FR')], ['Tasses de café', Math.round(kg / 0.21).toLocaleString('fr-FR')]];
}
