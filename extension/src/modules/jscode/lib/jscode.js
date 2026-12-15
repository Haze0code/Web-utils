// Code JavaScript d'un site : outillage de construction, bibliothèques embarquées, source maps. Fonctions pures.

/** Injecté : scripts et feuilles de style de la page, avec les tailles connues du navigateur. */
export function collectScripts() {
  const sizes = {};
  for (const e of performance.getEntriesByType('resource')) sizes[e.name] = { transfer: e.transferSize, decoded: e.decodedBodySize };
  const scripts = [...document.scripts].map((s) => ({ src: s.src || '', inline: !s.src, length: s.src ? 0 : s.textContent.length, type: s.type || 'classic', async: s.async, defer: s.defer, module: s.type === 'module', ...(sizes[s.src] || {}) }));
  for (const [url, sz] of Object.entries(sizes)) if (/\.m?js(\?|$)/.test(url) && !scripts.some((s) => s.src === url)) scripts.push({ src: url, inline: false, dynamic: true, ...sz });
  const styles = [...document.querySelectorAll('link[rel=stylesheet][href]')].map((l) => ({ src: l.href, ...(sizes[l.href] || {}) }));
  return { url: location.href, scripts, styles, nextData: !!document.getElementById('__NEXT_DATA__'), nuxt: !!window.__NUXT__ };
}

const BUNDLERS = [
  [/__webpack_require__|webpackChunk|webpackJsonp/, 'webpack'],
  [/\/_next\/static\//, 'Next.js (webpack / Turbopack)'],
  [/import\.meta\.(env|hot|url)|\/assets\/[\w-]+-[\w-]{8}\.js/, 'Vite / Rollup'],
  [/parcelRequire|\$parcel\$/, 'Parcel'],
  [/__turbopack_/, 'Turbopack'],
  [/System\.register\(/, 'SystemJS'],
  [/define\.amd|requirejs/, 'AMD / RequireJS'],
  [/__esbuild|esbuild/, 'esbuild'],
];

/** Bannières de licence et motifs de bibliothèques courantes, avec version quand elle est écrite. */
const LIBS = [
  [/\/\*[!*]?\s*@?(?:license\s+)?([A-Za-z][\w.\- ]{1,40}?)\s+v?(\d+\.\d+\.\d+[\w.-]*)/g, null],
  [/react-dom\.production\.min\.js|"react-dom"|ReactDOM/, 'React DOM'],
  [/__VUE__|Vue\.version|vue\.runtime/, 'Vue'],
  [/ng-version|@angular\/core/, 'Angular'],
  [/svelte-[\w]{6}|SvelteComponent/, 'Svelte'],
  [/jQuery\.fn\.jquery|jquery:"(\d[\d.]+)/, 'jQuery'],
  [/lodash\.js|__lodash_hash_undefined__/, 'Lodash'],
  [/moment\.version|momentProperties/, 'Moment.js'],
  [/axios\/(\d[\d.]+)|"axios"/, 'axios'],
  [/core-js@?(\d[\d.]*)|__core-js_shared__/, 'core-js'],
  [/regeneratorRuntime/, 'regenerator-runtime'],
  [/Sentry\.init|@sentry\//, 'Sentry'],
  [/firebase|firebaseapp\.com/, 'Firebase'],
  [/stripe\.com\/v3|Stripe\(/, 'Stripe.js'],
  [/gtag\(|googletagmanager/, 'Google Tag'],
  [/THREE\.REVISION|three\.module/, 'three.js'],
  [/gsap|TweenMax/, 'GSAP'],
  [/Chart\.register|chart\.js/, 'Chart.js'],
  [/d3-selection|d3\.version/, 'D3'],
  [/zone\.js|Zone\.__symbol__/, 'zone.js'],
  [/tailwindcss/, 'Tailwind CSS'],
];

export function analyzeBundle(text, url = '') {
  const t = String(text || '');
  const lines = t.split('\n');
  const avg = t.length / Math.max(1, lines.length);
  const bundlers = [...new Set(BUNDLERS.filter(([re]) => re.test(t) || re.test(url)).map(([, n]) => n))];
  const libs = new Map();
  for (const [re, name] of LIBS) {
    if (name) { const m = re.exec(t); if (m) libs.set(name, libs.get(name) || (m[1] && /^\d/.test(m[1]) ? m[1] : '')); continue; }
    re.lastIndex = 0;
    let m, n = 0;
    while ((m = re.exec(t)) && n++ < 40) { const nm = m[1].trim(); if (nm.length > 1 && !/^(Copyright|license|MIT|Apache|BSD|The|Released)$/i.test(nm)) libs.set(nm, m[2]); }
  }
  const map = (/[#@]\s*sourceMappingURL=([^\s'"*]+)/.exec(t.slice(-2000)) || /[#@]\s*sourceMappingURL=([^\s'"*]+)/.exec(t) || [])[1] || '';
  return { url, size: t.length, lines: lines.length, minified: avg > 300, bundlers, libs: [...libs.entries()].map(([name, version]) => ({ name, version })), mapRef: map };
}

/** Adresse de la source map : en-tête SourceMap / X-SourceMap, commentaire, ou fichier .map voisin (deviné). */
export function mapUrlFor(scriptUrl, info, headers = {}) {
  const hd = headers['sourcemap'] || headers['x-sourcemap'];
  const ref = hd || info.mapRef;
  if (ref && ref.startsWith('data:')) return { url: ref, inline: true };
  if (ref) { try { return { url: new URL(ref, scriptUrl).href, declared: true }; } catch { /* référence invalide */ } }
  return { url: scriptUrl.replace(/(\?.*)?$/, '.map$1'), guessed: true };
}

/** Décode une source map (JSON ou data: base64). */
export function readMap(text) {
  let t = String(text || '').trim();
  if (t.startsWith('data:')) { const b = t.split(',')[1] || ''; t = /;base64/.test(t.split(',')[0]) ? new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0))) : decodeURIComponent(b); }
  if (t.startsWith(')]}')) t = t.slice(t.indexOf('\n') + 1);
  const m = JSON.parse(t);
  if (!m || (!Array.isArray(m.sources) && !Array.isArray(m.sections))) throw new Error('pas une source map');
  return m;
}

/** Chemin lisible d'une source (webpack:///./src/x.js -> src/x.js). */
export const cleanPath = (p) => String(p || '').replace(/^webpack:\/\/[^/]*\//, '').replace(/^\w+:\/\/\/?/, '').replace(/^(\.\.?\/)+/, '').replace(/\?[\w=&]*$/, '') || '(sans nom)';

export function mapFiles(map) {
  const maps = map.sections ? map.sections.map((s) => s.map).filter(Boolean) : [map];
  const out = [];
  for (const m of maps) (m.sources || []).forEach((src, i) => out.push({ path: cleanPath((m.sourceRoot ? m.sourceRoot.replace(/\/?$/, '/') : '') + src), content: m.sourcesContent ? m.sourcesContent[i] : null }));
  const packages = {};
  for (const f of out) { const m = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(f.path); if (m) packages[m[1]] = (packages[m[1]] || 0) + 1; }
  const own = out.filter((f) => !/node_modules|^\(webpack\)|^webpack\/|vite\/|^\x00/.test(f.path));
  return { files: out, own, packages: Object.entries(packages).sort((a, b) => b[1] - a[1]), withContent: out.filter((f) => f.content != null).length };
}

/** Arbre de dossiers pour l'affichage : [{ name, path, children, file }]. */
export function fileTree(files) {
  const root = { name: '', children: new Map() };
  for (const f of files) {
    let node = root;
    const parts = f.path.split('/').filter(Boolean);
    parts.forEach((p, i) => {
      if (!node.children.has(p)) node.children.set(p, { name: p, children: new Map(), file: i === parts.length - 1 ? f : null });
      node = node.children.get(p);
    });
  }
  return root;
}
