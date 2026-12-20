import { trUi } from '../core/locale.js';
// Tool groups on the home screen, and tolerant search (accents, case, keywords).
export const GROUPS = [
  { id: 'page', label: trUi('Analyze the page', "Analyser la page"), ids: ['report', 'crawl', 'tree', 'tech', 'seo', 'perf', 'a11y', 'security', 'gdpr', 'design', 'jscode', 'audit'] },
  { id: 'extract', label: trUi('Extract', "Extraire"), ids: ['scraper', 'markdown', 'media', 'videos', 'downloads', 'links', 'forms'] },
  { id: 'net', label: trUi('Network and API', "Réseau et API"), ids: ['traffic', 'requests', 'api', 'graphql', 'sockets', 'mock', 'network'] },
  { id: 'browser', label: trUi('Browser', "Navigateur"), ids: ['cookies', 'storage', 'capture', 'emulate', 'edit', 'overlay', 'userscripts', 'recorder'] },
  { id: 'time', label: trUi('Over time', "Dans le temps"), ids: ['watch', 'history', 'archive'] },
  { id: 'tools', label: trUi('Tools', "Outils"), ids: ['url-cleaner', 'studio', 'toolbox', 'notes', 'settings'] },
];

const INTENTS = {
  studio: 'alleger une photo reduire la taille d une image compresser convertir en webp compress a picture resize an image',
  downloads: 'comparer deux fichiers verifier une empreinte trouver les doublons compare two files verify checksum',
  'url-cleaner': 'retirer le suivi nettoyer un lien partager sans tracking remove tracking clean a link',
  videos: 'enregistrer une video recuperer les sous titres save a video download subtitles',
  gdpr: 'refuser les cookies minimum reject cookie banners',
  notes: 'prendre des notes sur un site remember a page',
  markdown: 'copier une page en texte copy page as text'
};

const KEYWORDS = {
  downloads: 'telecharger fichiers downloads queue historique transfert hash sha256 doublons duplicates folder manager',
  report: 'pdf summary overview print', tech: 'stack wappalyzer framework cms', seo: "search engine google meta opengraph sitemap robots schema referencement", perf: "speed lcp cls inp web vitals lighthouse weight vitesse poids",
  a11y: "a11y accessibility wcag contrast aria alt screen reader accessibilite contraste rgaa", security: "csp hsts headers secrets cve vulnerability vulnerabilite", design: "colors fonts tokens css palette typography gradient shadow clamp scale shades couleurs polices typographie degrade ombre echelle nuances", audit: "company siren business france entreprise societe",
  videos: "download video film movie clip mp4 hls m3u8 dash mpd stream sound audio m4a mp3 subtitles downloader replay telecharger flux son sous-titres",
  tree: "site tree map sitemap structure sections pages schema org chart mindmap xmind figma mermaid hierarchy arborescence plan du rubriques organigramme carte mentale hierarchie",
  studio: "photo image compress resize crop convert webp jpg png ico favicon icon logo og open graph share exif gps metadata svg optimize manifest tinypng squoosh compresser redimensionner recadrer convertir icone partage metadonnees optimiser manifeste",
  scraper: "extract table list data csv photos gallery images download extraire tableau liste donnees galerie telecharger", media: "images videos download svg player pip picture in music audio youtube spotify telecharger lecteur image dans l musique", links: "broken links 404 redirects liens casses redirections", forms: "form fields fill hidden formulaire champs remplir",
  traffic: "network requests har capture reseau requetes", requests: "postman http curl send envoyer", api: 'endpoints openapi swagger graphql schema', sockets: 'websocket sse real time messages', mock: 'intercept block simulate response', network: 'dns whois certificates ip subdomains',
  'url-cleaner': 'url links trackers clean affiliate referral source utm fbclid gclid sharing nettoyer nettoyage traceurs affiliation partage',
  cookies: 'session jwt', emulate: "mobile responsive iphone android slow network 3g offline color blind geolocation language timezone dark reseau lent hors ligne daltonien geolocalisation langue fuseau sombre", userscripts: "stylus tampermonkey userscript css javascript inject injecter", edit: "designmode edit text hide delete element modifier texte masquer supprimer", overlay: "mockup figma pixel perfect grid ruler measure eyedropper color maquette grille regle mesurer pipette couleur", recorder: "playwright puppeteer selenium macro replay test e2e rejouer", crawl: "crawler spider whole site audit pages explorer entier", jscode: "source map bundle webpack vite libraries librairies", graphql: 'introspection schema explorer', gdpr: "gdpr cnil ccpa consent cookies banner trackers privacy rgpd consentement bandeau traceurs", markdown: "markdown text article obsidian notion ai texte ia", history: "history trend scores historique evolution", notes: "notes bookmarks favorites memo reperes favoris", storage: 'localstorage indexeddb cache service worker', capture: "screenshot capture screen annotate video record mockup frame phone pdf ecran annoter enregistrer filmer cadre telephone", watch: "monitor watch alert change notification surveiller alerte changement", archive: "wayback history versions historique", toolbox: "base64 jwt regex hash uuid cron yaml csv json xml sql format chmod http totp 2fa rsa ssh aes encrypt text counter slug uppercase links utm test data qr cidr user agent password formater chiffrer texte compteur majuscules liens donnees de mot passe", settings: "backup restore export import settings sauvegarde restaurer reglages",
};

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const groupOf = (id) => (GROUPS.find((g) => g.ids.includes(id)) || GROUPS[GROUPS.length - 1]).id;

/** Tools matching the query, the best first. */
export function searchModules(modules, q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return modules;
  return modules
    .map((m) => {
      const name = norm(m.name), hay = name + ' ' + norm(m.description) + ' ' + (KEYWORDS[m.id] || '') + ' ' + (INTENTS[m.id] || '') + ' ' + m.id;
      if (!words.every((w) => hay.includes(w))) return null;
      const score = words.reduce((s, w) => s + (name.startsWith(w) ? 10 : name.includes(w) ? 5 : 1), 0);
      return { m, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.m);
}
