// Conversion d'horodatages : secondes / millisecondes / micro / nanosecondes Unix, ISO 8601, dates lisibles.
export const ZONES = ['UTC', 'Europe/Paris', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Asia/Kolkata', 'Australia/Sydney'];

/** Interprète la saisie : renvoie { date, unit } ou lève une erreur. */
export function parseTime(input) {
  const s = String(input || '').trim();
  if (!s) throw new Error('Saisis un horodatage ou une date.');
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    const digits = s.replace(/^-/, '').split('.')[0].length;
    const [ms, unit] = digits <= 11 ? [n * 1000, 'secondes'] : digits <= 14 ? [n, 'millisecondes'] : digits <= 17 ? [n / 1000, 'microsecondes'] : [n / 1e6, 'nanosecondes'];
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) throw new Error('Horodatage hors limites.');
    return { date, unit };
  }
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error('Format non reconnu. Exemples : 1700000000, 1700000000000, 2024-05-17T10:30:00Z, 17 May 2024 10:30.');
  return { date: new Date(t), unit: 'date' };
}

const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
export function relative(date, now = Date.now()) {
  const diff = (date.getTime() - now) / 1000;
  const units = [['year', 31557600], ['month', 2629800], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]];
  for (const [u, s] of units) if (Math.abs(diff) >= s || u === 'second') return rtf.format(Math.round(diff / s), u);
}

export function formatIn(date, zone) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: zone, dateStyle: 'full', timeStyle: 'long' }).format(date);
}

export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - y0) / 86400000 + 1) / 7);
}

export function describe(date, zone = 'UTC', now = Date.now()) {
  return {
    iso: date.toISOString(),
    unixSeconds: Math.floor(date.getTime() / 1000),
    unixMillis: date.getTime(),
    utc: date.toUTCString(),
    zoned: formatIn(date, zone),
    local: formatIn(date, Intl.DateTimeFormat().resolvedOptions().timeZone),
    relative: relative(date, now),
    week: isoWeek(date),
  };
}
