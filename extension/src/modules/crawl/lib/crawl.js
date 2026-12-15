// Exploration de site : parcours en largeur des pages d'un même site, fiche par page et constats globaux.

const norm = (u) => { try { const x = new URL(u); x.hash = ''; if (x.pathname !== '/' && x.pathname.endsWith('/')) x.pathname = x.pathname.replace(/\/+$/, '/'); return x.href; } catch { return ''; } };
const SKIP_EXT = /\.(pdf|zip|rar|7z|gz|jpe?g|png|gif|webp|avif|svg|ico|mp4|webm|mp3|wav|docx?|xlsx?|pptx?|exe|dmg|apk|css|js|json|xml|txt|woff2?|ttf)(\?|$)/i;

/** Fiche d'une page à partir de son document HTML. */
export function pageReport(doc, url, meta = {}) {
  const meta1 = (sel) => { const m = doc.querySelector(sel); return m ? (m.getAttribute('content') || '').trim() : ''; };
  const text = (doc.body ? doc.body.textContent : '').replace(/\s+/g, ' ').trim();
  const links = [];
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    if (!href || /^(mailto|tel|javascript|data):/i.test(href) || href.startsWith('#')) continue;
    const abs = norm(new URL(href, url).href);
    if (abs) links.push({ url: abs, nofollow: /nofollow/i.test(a.getAttribute('rel') || '') });
  }
  const imgs = [...doc.querySelectorAll('img')];
  const robots = meta1('meta[name="robots" i]') + ' ' + ((meta.headers || {})['x-robots-tag'] || '');
  return {
    url, status: meta.status ?? 0, ms: meta.ms ?? null, bytes: meta.bytes ?? null, finalUrl: meta.finalUrl || url, redirected: !!meta.redirected, depth: meta.depth ?? 0,
    title: (doc.querySelector('title') || {}).textContent?.trim() || '',
    description: meta1('meta[name="description" i]'),
    h1: [...doc.querySelectorAll('h1')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
    canonical: (doc.querySelector('link[rel="canonical" i]') || { getAttribute: () => '' }).getAttribute('href') || '',
    noindex: /noindex/i.test(robots), lang: doc.documentElement.getAttribute('lang') || '',
    words: text ? text.split(' ').length : 0, images: imgs.length, imgNoAlt: imgs.filter((i) => !i.hasAttribute('alt')).length,
    links: [...new Map(links.map((l) => [l.url, l])).values()],
    contentType: meta.contentType || '',
  };
}

/** Parcours. opts : max, concurrency, delay, fetchImpl, parse(html) -> Document, onPage(page, stats), signal, seeds[]. */
export async function crawl(start, { max = 50, concurrency = 3, delay = 300, fetchImpl = globalThis.fetch, parse, onPage = () => {}, signal, seeds = [], lateSeeds = [], accept = () => true, credentials = 'omit' } = {}) {
  const origin = new URL(start).origin;
  const queue = [{ url: norm(start), depth: 0, from: '' }, ...seeds.map((u) => ({ url: norm(u), depth: 1, from: 'sitemap' }))].filter((x) => x.url);
  const seen = new Set(queue.map((x) => x.url));
  // Adresses à visiter seulement quand plus aucun lien n'est en attente (pages du sitemap que rien ne relie).
  const late = lateSeeds.map(norm).filter(Boolean);
  const takeLate = () => { while (late.length) { const u = late.shift(); if (!seen.has(u) && !SKIP_EXT.test(u)) { seen.add(u); queue.push({ url: u, depth: 1, from: 'sitemap' }); return true; } } return false; };
  const pages = [];
  const inbound = new Map();
  let active = 0;
  const next = () => queue.shift();
  const worker = async () => {
    while (pages.length + active < max && !(signal && signal.aborted)) {
      // File vide : on attend les pages en cours, qui peuvent en ajouter d'autres.
      if (!queue.length && !active) takeLate();
      if (!queue.length) { if (!active) break; await new Promise((r) => setTimeout(r, 50)); continue; }
      const item = next();
      active++;
      const t0 = Date.now();
      let page;
      try {
        const r = await fetchImpl(item.url, { credentials, redirect: 'follow', signal });
        const type = r.headers.get('content-type') || '';
        const headers = Object.fromEntries([...r.headers.entries()].map(([k, v]) => [k.toLowerCase(), v]));
        const html = /html/i.test(type) ? await r.text() : '';
        const meta = { status: r.status, ms: Date.now() - t0, bytes: html.length || +(r.headers.get('content-length') || 0), finalUrl: r.url || item.url, redirected: !!r.redirected || (r.url && norm(r.url) !== item.url), depth: item.depth, headers, contentType: type };
        page = html ? pageReport(parse(html), r.url || item.url, meta) : { url: item.url, ...meta, title: '', description: '', h1: [], links: [], words: 0, images: 0, imgNoAlt: 0, noindex: false, lang: '', canonical: '' };
        page.url = item.url;
        page.headers = item.depth === 0 ? headers : undefined;
      } catch (e) {
        page = { url: item.url, status: 0, error: e && e.name === 'AbortError' ? 'arrêté' : 'inaccessible', depth: item.depth, links: [], h1: [], title: '', description: '', words: 0 };
      }
      pages.push(page);
      active--;
      for (const l of page.links || []) {
        if (!inbound.has(l.url)) inbound.set(l.url, new Set());
        inbound.get(l.url).add(item.url);
        if (seen.has(l.url) || SKIP_EXT.test(l.url)) continue;
        let u;
        try { u = new URL(l.url); } catch { continue; }
        if (u.origin !== origin || !accept(l.url)) continue;
        seen.add(l.url);
        queue.push({ url: l.url, depth: item.depth + 1, from: item.url });
      }
      onPage(page, { done: pages.length, queued: queue.length, max });
      if (delay) await new Promise((r) => setTimeout(r, delay));
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  for (const p of pages) p.inbound = inbound.has(p.url) ? inbound.get(p.url).size : 0;
  return { pages, pending: queue.length + late.filter((u) => !seen.has(u)).length, origin };
}

/** Constats sur l'ensemble du site. */
export function siteIssues(pages) {
  const html = pages.filter((p) => p.status >= 200 && p.status < 300 && (p.contentType || 'html').includes('html'));
  const f = [];
  const add = (sev, title, list, fmt = (p) => p.url) => list.length && f.push({ sev, title: `${title} (${list.length})`, urls: list.map((p) => p.url), where: list.map((p) => { const txt = fmt(p); return { url: p.finalUrl && p.redirected ? p.url : p.url, label: txt === p.url ? '' : txt.replace(p.url, '').trim() }; }) });
  const byStatus = (min, max) => pages.filter((p) => p.status >= min && p.status <= max);
  const broken = byStatus(400, 599);
  add('danger', 'Pages en erreur', broken, (p) => `${p.status}  ${p.url}  ← ${p.inbound || 0} lien(s)`);
  add('warn', 'Pages inaccessibles', pages.filter((p) => p.status === 0), (p) => p.url + (p.error ? ' (' + p.error + ')' : ''));
  add('info', 'Pages redirigées', pages.filter((p) => p.redirected && p.finalUrl && p.finalUrl !== p.url), (p) => p.url + ' → ' + p.finalUrl);
  const dup = (key) => { const m = new Map(); for (const p of html) { const k = (p[key] || '').trim().toLowerCase(); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(p); } return [...m.values()].filter((l) => l.length > 1); };
  const dt = dup('title');
  if (dt.length) f.push({ sev: 'warn', title: `Titres en double (${dt.reduce((n, l) => n + l.length, 0)} pages)`, detail: dt.slice(0, 6).map((l) => `« ${l[0].title} » : ${l.length} pages`).join('\n'), where: dt.flatMap((l) => l.map((p) => ({ url: p.url, label: '« ' + p.title + ' »' }))) });
  const dd = dup('description');
  if (dd.length) f.push({ sev: 'info', title: `Descriptions en double (${dd.reduce((n, l) => n + l.length, 0)} pages)`, where: dd.flatMap((l) => l.map((p) => ({ url: p.url, label: '« ' + p.description.slice(0, 50) + ' »' }))) });
  add('warn', 'Pages sans titre', html.filter((p) => !p.title));
  add('info', 'Pages sans meta description', html.filter((p) => !p.description));
  add('warn', 'Pages sans H1', html.filter((p) => !p.h1.length));
  add('info', 'Pages avec plusieurs H1', html.filter((p) => p.h1.length > 1));
  add('info', 'Pages exclues des moteurs (noindex)', html.filter((p) => p.noindex));
  add('warn', 'Pages lentes (> 1,5 s)', html.filter((p) => p.ms > 1500), (p) => `${(p.ms / 1000).toFixed(1)} s  ${p.url}`);
  add('info', 'Pages lourdes (HTML > 500 Ko)', html.filter((p) => p.bytes > 500_000), (p) => `${Math.round(p.bytes / 1024)} Ko  ${p.url}`);
  add('info', 'Peu de texte (< 150 mots)', html.filter((p) => p.words < 150), (p) => `${p.words} mots  ${p.url}`);
  add('info', 'Pages profondes (plus de 3 clics)', html.filter((p) => p.depth > 3), (p) => `niveau ${p.depth}  ${p.url}`);
  const noAlt = html.reduce((n, p) => n + (p.imgNoAlt || 0), 0);
  if (noAlt) f.push({ sev: 'warn', title: `${noAlt} image(s) sans texte alternatif`, where: html.filter((p) => p.imgNoAlt).sort((a, b) => b.imgNoAlt - a.imgNoAlt).map((p) => ({ url: p.url, label: p.imgNoAlt + ' image(s)' })) });
  add('info', 'Langue non déclarée', html.filter((p) => !p.lang));
  add('info', 'Pages HTTP (non chiffrées)', pages.filter((p) => /^http:/.test(p.url)));
  const order = ['danger', 'warn', 'info'];
  return f.sort((a, b) => order.indexOf(a.sev) - order.indexOf(b.sev));
}

export function summary(pages) {
  const ok = pages.filter((p) => p.status >= 200 && p.status < 300);
  const ms = ok.map((p) => p.ms).filter((x) => x != null).sort((a, b) => a - b);
  return { total: pages.length, ok: ok.length, errors: pages.filter((p) => p.status >= 400 || p.status === 0).length, median: ms.length ? ms[Math.floor(ms.length / 2)] : null, maxDepth: Math.max(0, ...pages.map((p) => p.depth || 0)) };
}

export const toRows = (pages) => pages.map((p) => ({ URL: p.url, Statut: p.status || p.error || '', Temps_ms: p.ms ?? '', Taille: p.bytes ?? '', Niveau: p.depth, Liens_entrants: p.inbound ?? '', Titre: p.title, Description: p.description, H1: (p.h1 || []).join(' | '), Mots: p.words, Images_sans_alt: p.imgNoAlt ?? '', Noindex: p.noindex ? 'oui' : '', Canonique: p.canonical, Redirection: p.redirected ? p.finalUrl : '' }));
