// Rapport global : document HTML autonome (sans script), imprimable en PDF depuis le navigateur.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const SEV = { danger: 'Critique', warn: 'À corriger', info: 'Conseil', ok: 'OK' };

/** Emplacements d'un constat : adresse (lien), ligne, élément (sélecteur) et extrait. */
function whereHtml(where) {
  const w = (where || []).filter((x) => x && (x.url || x.sel || x.label || x.code)).slice(0, 12);
  if (!w.length) return '';
  const li = w.map((x) => '<li>' + [x.label ? esc(x.label) : '', x.url ? `<a href="${esc(x.url)}">${esc(x.url)}</a>` + (x.line ? ' · ligne ' + esc(x.line) : '') : '', x.sel ? '<code>' + esc(x.sel) + '</code>' : '', x.code ? '<pre>' + esc(x.code) + '</pre>' : ''].filter(Boolean).join(' · ') + '</li>').join('');
  return `<ul class="where">${li}</ul>` + ((where || []).length > 12 ? '<p class="more">… et ' + (where.length - 12) + ' autre(s)</p>' : '');
}

export function sectionHtml(s) {
  if (s.error) return `<section><h2>${esc(s.title)}</h2><p class="err">Analyse impossible : ${esc(s.error)}</p></section>`;
  const items = (s.findings || []).map((f) => `<li class="${esc(f.sev)}"><span class="sev">${esc(SEV[f.sev] || f.sev)}</span><div><b>${esc(f.title)}</b>${f.detail ? `<p>${esc(f.detail).replace(/\n/g, '<br>')}</p>` : ''}${f.fix ? `<p class="fix">${esc(f.fix)}</p>` : ''}${whereHtml(f.where)}</div></li>`).join('');
  const kv = (s.facts || []).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
  return `<section><h2>${esc(s.title)}${s.score != null ? ` <span class="score">${esc(s.score)}/100</span>` : ''}</h2>${kv ? `<table>${kv}</table>` : ''}${items ? `<ul>${items}</ul>` : '<p>Aucun problème relevé.</p>'}</section>`;
}

export function reportHtml({ url, title, at, sections }) {
  const scored = sections.filter((s) => s.score != null && !s.error);
  const avg = scored.length ? Math.round(scored.reduce((n, s) => n + s.score, 0) / scored.length) : null;
  const summary = scored.map((s) => `<div class="card"><b>${esc(s.score)}</b><span>${esc(s.title)}</span></div>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Rapport Web-utils · ${esc(title || url)}</title>
<style>
body{font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:#111;max-width:880px;margin:40px auto;padding:0 24px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;border-bottom:1px solid #ddd;padding-bottom:6px;margin-top:36px}
.meta{color:#666}.cards{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}.card{border:1px solid #ddd;border-radius:8px;padding:10px 14px;min-width:110px}
.card b{display:block;font-size:22px}.card span{color:#666;font-size:12px}.score{font-size:13px;color:#666;font-weight:400}
ul{list-style:none;padding:0}li{display:flex;gap:12px;padding:8px 0;border-bottom:1px solid #eee}li p{margin:2px 0;color:#444;white-space:pre-wrap;word-break:break-word}
.sev{flex:0 0 84px;font-size:12px;font-weight:600}.danger .sev{color:#c62828}.warn .sev{color:#111}.info .sev{color:#777}.fix{color:#555;font-style:italic}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #eee;vertical-align:top}th{width:35%;color:#555;font-weight:500}
.err{color:#c62828}ul.where{margin:6px 0 0;padding-left:16px;list-style:disc;font-size:12px;color:#555}ul.where li{border:0;display:list-item;padding:2px 0}ul.where code{background:#f3f3f3;padding:1px 4px;border-radius:3px;word-break:break-all}ul.where pre{margin:4px 0;background:#f6f6f6;padding:6px;border-radius:4px;white-space:pre-wrap;word-break:break-all}ul.where a{color:#111;word-break:break-all}.more{font-size:12px;color:#777}footer{margin-top:40px;color:#888;font-size:12px}@media print{body{margin:0}section{break-inside:avoid-page}}
</style></head><body>
<h1>Rapport d'analyse</h1><p class="meta">${esc(title)}<br>${esc(url)}<br>Généré le ${esc(at.toLocaleString('fr-FR'))}</p>
<div class="cards">${avg != null ? `<div class="card"><b>${avg}</b><span>Score moyen</span></div>` : ''}${summary}</div>
${sections.map(sectionHtml).join('\n')}
<footer>Rapport généré par l'extension Web-utils. Analyse automatique et passive : à compléter par une revue humaine.</footer>
</body></html>`;
}
