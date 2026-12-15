// Tests of the fourth batch: located findings ("Where?"), severity levels of secrets, media player.
import { JSDOM } from 'jsdom';
import { scanSecrets, classifyJwt, analyzePage } from '../extension/src/modules/security/lib/analyze.js';
import { collectSecurity } from '../extension/src/modules/security/lib/inpage.js';
import { analyzeSeo, collectSeo } from '../extension/src/modules/seo/lib/seo.js';
import { analyzePerf } from '../extension/src/modules/perf/lib/perf.js';
import { sectionHtml } from '../extension/src/modules/report/lib/html.js';
import { siteIssues } from '../extension/src/modules/crawl/lib/crawl.js';
import { fmtTime, listPlayers, mainPlayer, mediaCommand, pipExpression } from '../extension/src/modules/media/lib/player.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  FAIL  ' + name + (extra ? '  ->  ' + extra : ''))));
const dom = (html, url = 'https://www.exemple.fr/page') => {
  const d = new JSDOM(html, { url, pretendToBeVisual: true });
  for (const k of ['document', 'window', 'location', 'NodeFilter', 'getComputedStyle', 'navigator']) { try { globalThis[k] = d.window[k]; } catch { Object.defineProperty(globalThis, k, { value: d.window[k], configurable: true }); } }
  globalThis.performance.getEntriesByType = () => [];
  return d.window;
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload) => b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(payload) + '.c2lnbmF0dXJlLWZhdXNzZQ';

console.log('Secrets: severity levels');
{
  // What a YouTube page returns: public keys, no secret.
  const K1 = 'AIza' + 'SyF0ntAiNe_rIvIeRe-ChAtEaU_012_qcW8', K2 = 'AIza' + 'SyM0ntAgNe_fOrEt-vAlLeE_3456_zzT1a2';
  const yt = 'ytcfg.set({"INNERTUBE_API_KEY":"' + K1 + '","INNERTUBE_CLIENT_NAME":"WEB","apiKey":"' + K1 + '"});\nvar gapi={apiKey:"' + K2 + '"};';
  const r = scanSecrets(yt, 'https://www.youtube.com/s/desktop/base.js');
  check('YouTube: no critical or "to fix" key', r.length >= 1 && r.every((x) => x.sev === 'info'), JSON.stringify(r.map((x) => [x.label, x.sev])));
  check('public Google key explained', r[0].label === 'Google API key (public)' && /restrict/.test(r[0].why));
  check('the same key is only counted once', r.filter((x) => x.preview === 'AIzaSy…qcW8').length === 1);
  const crit = scanSecrets('const aws="AKIAIOSFODNN7EXAMPLF";\nconst st = "sk_live_' + 'a1B2'.repeat(6) + '";\nconst db="postgres://admin:S3cr3t@db.x.fr:5432/prod";', 'app.js');
  check('real critical secrets', crit.length === 3 && crit.every((x) => x.sev === 'danger'), JSON.stringify(crit.map((x) => [x.label, x.sev])));
  check('line and masked excerpt', crit[0].line === 1 && crit[1].line === 2 && crit[2].line === 3 && !crit.some((x) => /S3cr3t|a1B2a1B2/.test(x.snippet)));
  const gen = scanSecrets('cfg={password:"Hunter2-2024!",apiKey:"k_9f8e7d6c5b4a",secret:"motdepasse",token:"xxxxxxxxxx"}', 'a.js');
  check('generic assignments', gen.length === 2 && gen.find((x) => /password/.test(x.label)).sev === 'warn' && gen.find((x) => /API key in the code/.test(x.label)).sev === 'info', JSON.stringify(gen.map((x) => [x.label, x.sev])));
  check('excerpt: the other values are masked too', !gen.some((x) => /Hunter2-2024|k_9f8e7d6c5b4a/.test(x.snippet)), gen.map((x) => x.snippet).join(' | '));
  check('JWT: Supabase anon = public', classifyJwt(jwt({ role: 'anon', iss: 'supabase' })).sev === 'info');
  check('JWT: service_role = critical', classifyJwt(jwt({ role: 'service_role' })).sev === 'danger');
  check('JWT: user = to fix', classifyJwt(jwt({ sub: '42', email: 'a@b.fr', exp: Date.now() / 1000 + 3600 })).sev === 'warn');
  check('JWT: expired = advice', classifyJwt(jwt({ sub: '42', exp: 1000 })).sev === 'info');
  check('JWT spotted in the code then classified', scanSecrets('const k="' + jwt({ role: 'anon', iss: 'supabase' }) + '"', 'x.js')[0].label === 'Supabase public key (anon)');
}

console.log('Located findings');
{
  dom('<body><form id="login" action="http://www.exemple.fr/c" method="get"><input type="password"></form><a target="_blank" href="https://x.fr">x</a><div onclick="go()" class="carte">c</div><script src="https://cdn.tiers.com/lib.js"></script><img src="http://www.exemple.fr/i.png"></body>');
  const p = collectSecurity(10000);
  const f = analyzePage(p);
  const byTitle = (re) => f.find((x) => re.test(x.title)) || {};
  check('form: selector and address', byTitle(/password form/).where[0].sel === '#login' && byTitle(/password form/).where[0].url === 'http://www.exemple.fr/c');
  check('located mixed content', document.querySelector(byTitle(/passive/).where[0].sel).tagName === 'IMG' && byTitle(/passive/).where[0].url === 'http://www.exemple.fr/i.png');
  check('inline handler: element and code', document.querySelector(byTitle(/handler/).where[0].sel).className === 'carte' && byTitle(/handler/).where[0].code === 'go()' && byTitle(/handler/).where[0].label === 'onclick');
  check('SRI: link to JS code', byTitle(/SRI/).goto.id === 'jscode' && byTitle(/SRI/).where[0].url === 'https://cdn.tiers.com/lib.js');
  check('located _blank link', byTitle(/_blank/).where[0].url === 'https://x.fr/');
  dom('<html><head><title>Court</title></head><body><h1 id="t">A</h1><h1>B</h1><h4>C</h4><div><img src="/a.png"><img src="/b.png" alt=""></div></body></html>');
  const s = analyzeSeo(collectSeo(), {});
  const st = (re) => s.find((x) => re.test(x.title)) || {};
  check('SEO: multiple H1s, skipped headings, images', st(/H1 headings/).where.map((w) => document.querySelector(w.sel).textContent).join() === 'A,B' && document.querySelector(st(/Skipped/).where[0].sel).tagName === 'H4' && st(/without an alt/).where[0].url === 'https://www.exemple.fr/a.png' && st(/without an alt/).goto.id === 'a11y', JSON.stringify(s.map((x) => [x.title, x.where])));
  check('SEO: short title, excerpt', st(/Title too short/).where[0].code === 'Court');
  const perf = analyzePerf({ url: 'https://x.fr/', lcp: 5000, lcpEl: 'img', lcpSel: '#hero', cls: 0, inp: null, fcp: 1000, nav: { ttfb: 100 }, longTasks: [], dom: 100, dpr: 1, images: [{ sel: '#hero', src: 'https://x.fr/h.jpg', natural: [4000, 2000], shown: [500, 250], aboveFold: true, lazy: false }], resources: [{ url: 'https://x.fr/h.jpg', type: 'img', transfer: 900000 }, { url: 'https://x.fr/a.js', type: 'script', transfer: 10, blocking: 'blocking', duration: 300 }] });
  const pf = (re) => perf.find((x) => re.test(x.title)) || {};
  check('Performance: LCP, blocking, heavy image', pf(/Largest/).where[0].sel === '#hero' && pf(/block rendering/).where[0].url === 'https://x.fr/a.js' && pf(/300 KB/).where[0].sel === '#hero' && pf(/larger than/).where[0].label === '4000 px shown at 500 px');
  const issues = siteIssues([{ url: 'https://x.fr/', status: 200, contentType: 'text/html', title: 'A', h1: ['A'], description: 'd', words: 500, lang: 'fr', depth: 0 }, { url: 'https://x.fr/mort', status: 404, inbound: 3, depth: 1 }]);
  check('Crawler: pages with errors and their link', issues[0].where[0].url === 'https://x.fr/mort' && /404/.test(issues[0].where[0].label));
  const html = sectionHtml({ title: 'T', findings: [{ sev: 'danger', title: 'x', where: [{ url: 'https://a.fr/a.js', line: 12, code: 'k="ab…"' }, { sel: '#f > a' }] }] });
  check('HTML report: locations', html.includes('<a href="https://a.fr/a.js">') && html.includes('line 12') && html.includes('<code>#f &gt; a</code>'));
}

console.log('Media player');
{
  const w = dom('<body><audio src="/son.mp3"></audio><video src="/film.mp4" poster="/p.jpg" width="640" height="360"></video></body>');
  for (const el of document.querySelectorAll('video, audio')) Object.defineProperty(el, 'duration', { value: 120, configurable: true });
  w.HTMLElement.prototype.getBoundingClientRect = function () { return this.tagName === 'VIDEO' ? { width: 640, height: 360 } : { width: 0, height: 0 }; };
  const d = listPlayers();
  check('players listed', d.players.length === 2 && d.players[0].kind === 'audio' && d.players[1].kind === 'video' && d.players[1].poster === 'https://www.exemple.fr/p.jpg' && d.players[1].duration === 120);
  check('main player: the visible video', mainPlayer(d.players).i === 1);
  check('main player: the one playing', mainPlayer([{ i: 0, paused: true, kind: 'video', visible: true, w: 9, h: 9 }, { i: 1, paused: false, ended: false, kind: 'audio' }]).i === 1);
  await mediaCommand(1, 'seek', 42);
  await mediaCommand(1, 'volume', 0.3);
  await mediaCommand(1, 'rate', 1.5);
  await mediaCommand(1, 'loop');
  const v = document.querySelector('video');
  check('commands', v.currentTime === 42 && Math.abs(v.volume - 0.3) < 1e-9 && v.playbackRate === 1.5 && v.loop === true);
  check('missing player', !!(await mediaCommand(9, 'pause')).error);
  let nextClicked = false;
  document.body.insertAdjacentHTML('beforeend', '<button aria-label="Suivant">›</button>');
  const nb = document.querySelector('button');
  Object.defineProperty(nb, 'offsetParent', { get: () => document.body });
  nb.addEventListener('click', () => (nextClicked = true));
  await mediaCommand(1, 'next');
  check('next track: the site\'s button', nextClicked);
  check('time', fmtTime(0) === '0:00' && fmtTime(75) === '1:15' && fmtTime(3725) === '1:02:05' && fmtTime(null) === '–:––');
  let ok = true;
  try { new Function('return ' + pipExpression(1)); } catch { ok = false; }
  check('valid picture-in-picture expression', ok && /requestPictureInPicture/.test(pipExpression(1)) && /media\[1\]/.test(pipExpression(1)));
}

console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
