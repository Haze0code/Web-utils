// GDPR audit: consent manager, banner, trackers loaded and cookies set.

/** Injected: signs of a consent manager, banner buttons, legal links, domains loaded. */
export function collectConsent() {
  const g = window;
  const cmps = [];
  const has = (name, test) => { try { if (test()) cmps.push(name); } catch { /* missing */ } };
  has('IAB TCF (__tcfapi)', () => typeof g.__tcfapi === 'function');
  has('Didomi', () => g.Didomi || document.getElementById('didomi-host'));
  has('OneTrust', () => g.OneTrust || g.OptanonWrapper || document.getElementById('onetrust-banner-sdk'));
  has('Cookiebot', () => g.Cookiebot || document.getElementById('CybotCookiebotDialog'));
  has('Axeptio', () => g.axeptioSDK || g._axcb || document.getElementById('axeptio_overlay'));
  has('tarteaucitron', () => g.tarteaucitron || document.getElementById('tarteaucitronRoot'));
  has('Usercentrics', () => g.UC_UI || document.getElementById('usercentrics-root'));
  has('Quantcast Choice', () => document.querySelector('.qc-cmp2-container'));
  has('CookieYes', () => document.querySelector('.cky-consent-container'));
  has('Complianz', () => document.querySelector('.cmplz-cookiebanner'));
  has('Sirdata', () => document.querySelector('#sd-cmp'));
  has('Klaro', () => g.klaro || document.querySelector('.klaro'));
  const SEL = '#onetrust-banner-sdk,#didomi-notice,#CybotCookiebotDialog,#axeptio_overlay,#tarteaucitronAlertBig,#usercentrics-root,.qc-cmp2-container,.cky-consent-container,.cmplz-cookiebanner,#sd-cmp,.klaro,[id*=cookie i][class*=banner i],[class*=cookie-banner i],[class*=cookie-consent i],[id*=consent i],[class*=consent-banner i],[aria-label*=cookie i],[role=dialog][aria-label*=consent i]';
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 40 && r.height > 20 && s.display !== 'none' && s.visibility !== 'hidden' && !(s.opacity !== '' && +s.opacity === 0); };
  let banner = [...document.querySelectorAll(SEL)].find(visible) || null;
  // Banners in a shadow DOM (Usercentrics…): open roots are checked too.
  const roots = [document, ...[...document.querySelectorAll('*')].filter((e) => e.shadowRoot).map((e) => e.shadowRoot)];
  const buttons = [];
  for (const r of roots) for (const b of r.querySelectorAll('button,a[role=button],[role=button],input[type=button],input[type=submit]')) {
    const t = (b.innerText || b.textContent || b.value || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 60) continue;
    const inBanner = banner ? banner.contains(b) : r !== document || !!b.closest('[class*=cookie i],[id*=cookie i],[class*=consent i],[id*=consent i]');
    if (!inBanner || !visible(b)) continue;
    buttons.push(t);
  }
  const acc = /^(tout )?accepter|j'accepte|accepter( et fermer| tout)?|accept( all)?|agree|ok|d'accord|autoriser/i;
  const rej = /refuser|continuer sans accepter|tout refuser|reject|decline|deny|non merci|je refuse/i;
  const set = /param[eé]tr|personnalis|pr[ée]f[ée]rences|g[ée]rer|r[ée]glages|options|en savoir plus|customi[sz]e|settings/i;
  const links = [...document.querySelectorAll('a[href]')].map((a) => (a.innerText || a.textContent || '').trim().toLowerCase());
  const seenH = new Set();
  const hosts = [];
  for (const e of performance.getEntriesByType('resource')) { let hst = ''; try { hst = new URL(e.name).hostname; } catch { continue; } if (!seenH.has(hst)) { seenH.add(hst); hosts.push({ host: hst, url: e.name }); } }
  return {
    url: location.href, host: location.hostname, cmps, banner: !!banner, bannerText: banner ? (banner.innerText || banner.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 400) : '',
    accept: buttons.filter((t) => acc.test(t) && !rej.test(t)), reject: buttons.filter((t) => rej.test(t)), settings: buttons.filter((t) => set.test(t)),
    privacy: links.some((t) => /confidentialit|donn[ée]es personnelles|privacy|vie priv[ée]e|rgpd/.test(t)), cookiePolicy: links.some((t) => /cookie|traceur/.test(t)), legal: links.some((t) => /mentions l[ée]gales|legal|impressum/.test(t)),
    hosts, docCookies: document.cookie ? document.cookie.split(';').length : 0,
  };
}

// Common tracker domains (advertising, non-exempt analytics, session recording).
export const TRACKERS = [
  ['google-analytics.com', 'Google Analytics', 'analytics'], ['googletagmanager.com', 'Google Tag Manager', 'tag'], ['doubleclick.net', 'Google Ads (DoubleClick)', 'ads'], ['googlesyndication.com', 'Google AdSense', 'ads'], ['googleadservices.com', 'Google Ads', 'ads'],
  ['connect.facebook.net', 'Meta Pixel', 'ads'], ['facebook.com', 'Meta', 'ads'], ['analytics.tiktok.com', 'TikTok Pixel', 'ads'], ['snap.licdn.com', 'LinkedIn Insight', 'ads'], ['px.ads.linkedin.com', 'LinkedIn Ads', 'ads'],
  ['bat.bing.com', 'Microsoft Ads', 'ads'], ['clarity.ms', 'Microsoft Clarity', 'session'], ['hotjar.com', 'Hotjar', 'session'], ['fullstory.com', 'FullStory', 'session'], ['mouseflow.com', 'Mouseflow', 'session'], ['contentsquare.net', 'Contentsquare', 'session'],
  ['criteo.com', 'Criteo', 'ads'], ['criteo.net', 'Criteo', 'ads'], ['taboola.com', 'Taboola', 'ads'], ['outbrain.com', 'Outbrain', 'ads'], ['adnxs.com', 'Xandr', 'ads'], ['amazon-adsystem.com', 'Amazon Ads', 'ads'],
  ['scorecardresearch.com', 'Comscore', 'analytics'], ['quantserve.com', 'Quantcast', 'ads'], ['mixpanel.com', 'Mixpanel', 'analytics'], ['segment.io', 'Segment', 'analytics'], ['segment.com', 'Segment', 'analytics'], ['amplitude.com', 'Amplitude', 'analytics'],
  ['hs-scripts.com', 'HubSpot', 'analytics'], ['hs-analytics.net', 'HubSpot', 'analytics'], ['ct.pinterest.com', 'Pinterest Tag', 'ads'], ['ads-twitter.com', 'X (Twitter) Ads', 'ads'], ['analytics.twitter.com', 'X (Twitter)', 'ads'], ['mc.yandex.ru', 'Yandex Metrica', 'analytics'],
  ['adsrvr.org', 'The Trade Desk', 'ads'], ['rubiconproject.com', 'Magnite', 'ads'], ['pubmatic.com', 'PubMatic', 'ads'], ['smartadserver.com', 'Equativ', 'ads'], ['teads.tv', 'Teads', 'ads'], ['sentry.io', 'Sentry', 'tech'],
];

export function trackersFrom(hosts) {
  const out = new Map();
  for (const entry of hosts) { const hst = typeof entry === 'string' ? entry : entry.host; for (const [dom, name, kind] of TRACKERS) if (hst === dom || hst.endsWith('.' + dom)) { if (!out.has(name)) out.set(name, { name, kind, host: hst, url: typeof entry === 'string' ? '' : entry.url }); break; } }
  return [...out.values()].filter((t) => t.kind !== 'tech');
}

/** Findings. cookies: the site's cookies (with category), cold: true if the page has just been reloaded without cookies. */
export function analyzeConsent(p, cookies, { cold = false } = {}) {
  const f = [];
  const trackers = trackersFrom(p.hosts);
  const trackCookies = cookies.filter((c) => c.category === 'ads' || c.category === 'analytics');
  if ((trackers.length || trackCookies.length) && !p.cmps.length && !p.banner) f.push({ sev: 'danger', title: 'Trackers without a consent manager', detail: [...trackers.map((t) => t.name), ...trackCookies.map((c) => 'cookie ' + c.name)].slice(0, 10).join(', '), fix: 'Collect consent before setting any non-exempt tracker.' });
  if (p.banner || p.cmps.length) {
    if (!p.reject.length && p.accept.length) f.push({ sev: 'warn', title: 'No "Reject" button on the first level', detail: 'Buttons seen: ' + [...p.accept, ...p.settings].join(', '), fix: 'The CNIL (French authority) requires refusing to be as easy as accepting (same level, same visibility).' });
    if (!p.accept.length && !p.reject.length && p.banner) f.push({ sev: 'info', title: 'Banner buttons not recognized', detail: p.bannerText.slice(0, 200) });
  }
  if (cold && trackers.length) f.push({ sev: 'danger', title: `${trackers.length} tracker(s) loaded before any choice`, fix: 'Block these scripts until the visitor has accepted.', where: trackers.map((t) => ({ label: t.name, url: t.url || 'https://' + t.host })), goto: { id: 'traffic', label: 'See the requests in Traffic' } });
  if (cold && trackCookies.length) f.push({ sev: 'danger', title: `${trackCookies.length} tracking cookie(s) set before any choice`, where: trackCookies.map((c) => ({ label: c.name + ' (' + c.domain + ')' })), goto: { id: 'cookies', label: 'See in Cookies' } });
  if (!cold && trackers.length) f.push({ sev: 'info', title: `${trackers.length} tracker(s) loaded on the page`, fix: 'Run the "cold test" to find out whether they load before consent.', where: trackers.map((t) => ({ label: t.name, url: t.url || 'https://' + t.host })) });
  const long = cookies.filter((c) => (c.category === 'ads' || c.category === 'analytics') && !c.session && c.expirationDate && (c.expirationDate * 1000 - Date.now()) / 86400000 > 395);
  if (long.length) f.push({ sev: 'warn', title: `${long.length} tracking cookie(s) kept for more than 13 months`, detail: long.map((c) => c.name).join(', ') });
  if (!p.privacy) f.push({ sev: 'warn', title: 'No link to a privacy policy', fix: 'Visible link, usually in the footer.' });
  if (!p.legal) f.push({ sev: 'info', title: 'No link to a legal notice' });
  if (!p.cookiePolicy && (trackers.length || trackCookies.length)) f.push({ sev: 'info', title: 'No "cookies" or "tracker settings" page found' });
  const order = ['danger', 'warn', 'info'];
  return { findings: f.sort((a, b) => order.indexOf(a.sev) - order.indexOf(b.sev)), trackers, trackCookies };
}
