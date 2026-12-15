// Surveillance : extraction du texte surveillé et description d'un changement. Fonctions pures.

/** Texte des éléments correspondant au sélecteur (CSS ou XPath commençant par / ou ( ), ou tout le texte. */
export function selectText(doc, selector) {
  doc.querySelectorAll('script,style,noscript,template').forEach((e) => e.remove());
  const clean = (t) => String(t || '').replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  if (!selector) return clean(doc.body ? doc.body.textContent : '');
  if (/^[/(]/.test(selector.trim())) {
    const r = doc.evaluate(selector, doc, null, 7, null);
    const out = [];
    for (let i = 0; i < r.snapshotLength; i++) out.push(clean(r.snapshotItem(i).textContent));
    return out.join('\n');
  }
  return [...doc.querySelectorAll(selector)].map((e) => clean(e.textContent)).join('\n');
}

export async function digestText(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** Lignes ajoutées et retirées entre deux versions (comparaison par ensemble de lignes). */
export function extractChange(before, after) {
  const a = String(before || '').split('\n').filter(Boolean), b = String(after || '').split('\n').filter(Boolean);
  const A = new Set(a), B = new Set(b);
  return { added: b.filter((l) => !A.has(l)).slice(0, 30), removed: a.filter((l) => !B.has(l)).slice(0, 30), before: a.length, after: b.length };
}

export const EVERY = [[15, '15 min'], [60, '1 heure'], [360, '6 heures'], [1440, '1 jour'], [10080, '1 semaine']];

/** Corps envoyé au webhook : format Discord ou Slack si l'adresse est reconnue, JSON simple sinon. */
export function webhookBody(it, change) {
  const lines = [...(change.removed || []).slice(0, 5).map((l) => '− ' + l), ...(change.added || []).slice(0, 5).map((l) => '+ ' + l)];
  const text = `Changement détecté : ${it.label || it.url}\n${it.url}\n${lines.join('\n')}`.slice(0, 1900);
  if (/discord(app)?\.com\/api\/webhooks\//.test(it.webhook)) return { content: text };
  if (/hooks\.slack\.com\//.test(it.webhook)) return { text };
  return { event: 'web-utils.change', url: it.url, label: it.label, selector: it.selector, at: new Date(change.at || Date.now()).toISOString(), added: change.added || [], removed: change.removed || [] };
}
