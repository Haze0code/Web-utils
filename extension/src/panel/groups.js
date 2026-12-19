// Tool groups on the home screen, and tolerant search (accents, case, keywords).
export const GROUPS = [
  { id: 'page', label: 'Analyze the page', ids: ['report', 'crawl', 'tree', 'tech', 'seo', 'perf', 'a11y', 'security', 'gdpr', 'design', 'jscode', 'audit'] },
  { id: 'extract', label: 'Extract', ids: ['scraper', 'markdown', 'media', 'videos', 'downloads', 'links', 'forms'] },
  { id: 'net', label: 'Network and API', ids: ['traffic', 'requests', 'api', 'graphql', 'sockets', 'mock', 'network'] },
  { id: 'browser', label: 'Browser', ids: ['cookies', 'storage', 'capture', 'emulate', 'edit', 'overlay', 'userscripts', 'recorder'] },
  { id: 'time', label: 'Over time', ids: ['watch', 'history', 'archive'] },
  { id: 'tools', label: 'Tools', ids: ['url-cleaner', 'studio', 'toolbox', 'notes', 'settings'] },
];

const KEYWORDS = {
  downloads: 'telecharger fichiers downloads queue historique transfert hash sha256 doublons duplicates folder manager',
  report: 'pdf summary overview print', tech: 'stack wappalyzer framework cms', seo: 'search engine google meta opengraph sitemap robots schema', perf: 'speed lcp cls inp web vitals lighthouse weight',
  a11y: 'a11y accessibility wcag contrast aria alt screen reader', security: 'csp hsts headers secrets cve vulnerability', design: 'colors fonts tokens css palette typography gradient shadow clamp scale shades', audit: 'company siren business france',
  videos: 'download video film movie clip mp4 hls m3u8 dash mpd stream sound audio m4a mp3 subtitles downloader replay telecharger',
  tree: 'site tree map sitemap structure sections pages schema org chart mindmap xmind figma mermaid hierarchy arborescence',
  studio: 'photo image compress resize crop convert webp jpg png ico favicon icon logo og open graph share exif gps metadata svg optimize manifest tinypng squoosh',
  scraper: 'extract table list data csv photos gallery images download', media: 'images videos download svg player pip picture in picture music audio youtube spotify', links: 'broken links 404 redirects', forms: 'form fields fill hidden',
  traffic: 'network requests har capture', requests: 'postman http curl send', api: 'endpoints openapi swagger graphql schema', sockets: 'websocket sse real time messages', mock: 'intercept block simulate response', network: 'dns whois certificates ip subdomains',
  'url-cleaner': 'url links trackers clean affiliate referral source utm fbclid gclid sharing',
  cookies: 'session jwt', emulate: 'mobile responsive iphone android slow network 3g offline color blind geolocation language timezone dark', userscripts: 'stylus tampermonkey userscript css javascript inject', edit: 'designmode edit text hide delete element', overlay: 'mockup figma pixel perfect grid ruler measure eyedropper color', recorder: 'playwright puppeteer selenium macro replay test e2e', crawl: 'crawler spider whole site audit pages', jscode: 'source map bundle webpack vite libraries', graphql: 'introspection schema explorer', gdpr: 'gdpr cnil ccpa consent cookies banner trackers privacy rgpd', markdown: 'markdown text article obsidian notion ai', history: 'history trend scores', notes: 'notes bookmarks favorites memo', storage: 'localstorage indexeddb cache service worker', capture: 'screenshot capture screen annotate video record mockup frame phone pdf', watch: 'monitor watch alert change notification', archive: 'wayback history versions', toolbox: 'base64 jwt regex hash uuid cron yaml csv json xml sql format chmod http totp 2fa rsa ssh aes encrypt text counter slug uppercase links utm test data qr cidr user agent password', settings: 'backup restore export import settings',
};

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const groupOf = (id) => (GROUPS.find((g) => g.ids.includes(id)) || GROUPS[GROUPS.length - 1]).id;

/** Tools matching the query, the best first. */
export function searchModules(modules, q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return modules;
  return modules
    .map((m) => {
      const name = norm(m.name), hay = name + ' ' + norm(m.description) + ' ' + (KEYWORDS[m.id] || '') + ' ' + m.id;
      if (!words.every((w) => hay.includes(w))) return null;
      const score = words.reduce((s, w) => s + (name.startsWith(w) ? 10 : name.includes(w) ? 5 : 1), 0);
      return { m, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.m);
}
