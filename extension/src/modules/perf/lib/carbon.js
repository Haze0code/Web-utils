// Carbon footprint of a visit, from the Sustainable Web Design model (v4).
// Energy per GB transferred (kWh): data centers, networks, devices, in operation and in manufacturing.
export const KWH_PER_GB = { operational: 0.055 + 0.059 + 0.080, embodied: 0.012 + 0.013 + 0.081 };
export const GRIDS = { world: 494, france: 56, eu: 251 }; // gCO2e / kWh (published annual averages)

// SWD v4 rating scale (gCO2e per visit).
const RATINGS = [[0.04, 'A+'], [0.079, 'A'], [0.145, 'B'], [0.209, 'C'], [0.278, 'D'], [0.359, 'E'], [Infinity, 'F']];

/** bytes: bytes transferred during the visit. */
export function carbon(bytes, grid = GRIDS.world) {
  const gb = bytes / 1e9;
  const kwh = gb * (KWH_PER_GB.operational + KWH_PER_GB.embodied);
  const grams = kwh * grid;
  return { gb, kwh, grams, rating: RATINGS.find(([max]) => grams <= max)[1] };
}

/** Bytes transferred according to the browser's measurements (compressed size if the resource came from the cache). */
export function visitBytes(p) {
  const res = p.resources.reduce((n, r) => n + (r.transfer || r.encoded || 0), 0);
  return res + (p.nav ? p.nav.transfer || p.nav.decoded || 0 : 0);
}

/** Meaningful equivalents for 10,000 visits. */
export function equivalents(grams) {
  const kg = (grams * 10000) / 1000;
  return [['Kilometers in a petrol car', (kg / 0.193).toFixed(1)], ['Smartphone charges', Math.round((grams * 10000) / 8.2).toLocaleString('en-GB')], ['Cups of coffee', Math.round(kg / 0.21).toLocaleString('en-GB')]];
}
