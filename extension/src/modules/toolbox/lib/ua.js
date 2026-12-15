// Décodage d'un User-Agent : navigateur, moteur, système, appareil, robot. Fonction pure.
const BOTS = [[/Googlebot(?:-\w+)?\/?([\d.]*)/i, 'Googlebot'], [/bingbot\/([\d.]+)/i, 'Bingbot'], [/DuckDuckBot\/?([\d.]*)/i, 'DuckDuckBot'], [/YandexBot\/([\d.]+)/i, 'YandexBot'], [/Baiduspider\/?([\d.]*)/i, 'Baiduspider'], [/facebookexternalhit\/([\d.]+)/i, 'Facebook (aperçu de lien)'], [/Twitterbot\/([\d.]+)/i, 'X / Twitter (aperçu)'], [/LinkedInBot\/([\d.]+)/i, 'LinkedIn (aperçu)'], [/Slackbot[-\w]*\s?([\d.]*)/i, 'Slack (aperçu)'], [/Discordbot\/([\d.]+)/i, 'Discord (aperçu)'], [/GPTBot\/([\d.]+)/i, 'GPTBot (OpenAI)'], [/ClaudeBot\/([\d.]+)/i, 'ClaudeBot (Anthropic)'], [/AhrefsBot\/([\d.]+)/i, 'AhrefsBot'], [/SemrushBot\/?([\d.]*)/i, 'SemrushBot'], [/HeadlessChrome\/([\d.]+)/, 'Chrome sans interface (automatisation)'], [/curl\/([\d.]+)/i, 'curl'], [/Wget\/([\d.]+)/i, 'Wget'], [/python-requests\/([\d.]+)/i, 'Python requests'], [/okhttp\/([\d.]+)/i, 'OkHttp'], [/PostmanRuntime\/([\d.]+)/i, 'Postman'], [/axios\/([\d.]+)/i, 'axios'], [/node-fetch|undici/i, 'Node.js'], [/\b(bot|crawler|spider|scraper)\b/i, 'Robot']];

const BROWSERS = [[/Edg(?:e|A|iOS)?\/([\d.]+)/, 'Microsoft Edge'], [/OPR\/([\d.]+)|Opera\/([\d.]+)/, 'Opera'], [/SamsungBrowser\/([\d.]+)/, 'Samsung Internet'], [/YaBrowser\/([\d.]+)/, 'Yandex Browser'], [/Vivaldi\/([\d.]+)/, 'Vivaldi'], [/Brave\/([\d.]+)/, 'Brave'], [/FxiOS\/([\d.]+)/, 'Firefox (iOS)'], [/CriOS\/([\d.]+)/, 'Chrome (iOS)'], [/Firefox\/([\d.]+)/, 'Firefox'], [/Chrome\/([\d.]+)/, 'Chrome'], [/Version\/([\d.]+).*Safari\//, 'Safari'], [/MSIE ([\d.]+)|Trident\/.*rv:([\d.]+)/, 'Internet Explorer']];

function os(ua) {
  let m;
  if ((m = /Windows NT ([\d.]+)/.exec(ua))) return { name: 'Windows', version: { '10.0': '10 ou 11', '6.3': '8.1', '6.2': '8', '6.1': '7', '6.0': 'Vista', '5.1': 'XP' }[m[1]] || m[1] };
  if ((m = /(?:iPhone|iPad|iPod).*? OS ([\d_]+)/.exec(ua))) return { name: /iPad/.test(ua) ? 'iPadOS' : 'iOS', version: m[1].replace(/_/g, '.') };
  if ((m = /Mac OS X ([\d_.]+)/.exec(ua))) return { name: 'macOS', version: m[1].replace(/_/g, '.') };
  if ((m = /Android ([\d.]+)/.exec(ua))) return { name: 'Android', version: m[1] };
  if (/CrOS/.test(ua)) return { name: 'ChromeOS', version: (/CrOS \S+ ([\d.]+)/.exec(ua) || [])[1] || '' };
  if (/Linux/.test(ua)) return { name: 'Linux', version: /Ubuntu/.test(ua) ? 'Ubuntu' : '' };
  return { name: '', version: '' };
}

export function parseUA(ua) {
  const s = String(ua || '').trim();
  const out = { ua: s, browser: '', version: '', engine: '', os: os(s), device: 'Ordinateur', bot: '', model: '' };
  for (const [re, name] of BOTS) { const m = re.exec(s); if (m) { out.bot = name + (m[1] ? ' ' + m[1] : ''); break; } }
  for (const [re, name] of BROWSERS) { const m = re.exec(s); if (m) { out.browser = name; out.version = m[1] || m[2] || ''; break; } }
  out.engine = /Gecko\/\d/.test(s) && /Firefox/.test(s) ? 'Gecko' : /AppleWebKit/.test(s) ? (/Chrome|Chromium|Edg|OPR/.test(s) && !/(iPhone|iPad)/.test(s) ? 'Blink' : 'WebKit') : /Trident/.test(s) ? 'Trident' : '';
  if (/iPad|Tablet|(Android(?!.*Mobile))/.test(s)) out.device = 'Tablette';
  else if (/Mobi|iPhone|Android/.test(s)) out.device = 'Mobile';
  else if (/SmartTV|SMART-TV|Tizen|WebOS|HbbTV/i.test(s)) out.device = 'Télévision';
  const model = /Android [\d.]+; ([^;)]+?)(?: Build|\))/.exec(s);
  if (model && !/^(K|wv|Linux)$/.test(model[1].trim())) out.model = model[1].trim();
  else if (/iPhone/.test(s)) out.model = 'iPhone';
  else if (/iPad/.test(s)) out.model = 'iPad';
  if (out.bot) out.device = 'Robot';
  return out;
}
