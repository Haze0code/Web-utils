// Classement des outils sur l'accueil, et recherche tolérante (accents, casse, mots-clés).
export const GROUPS = [
  { id: 'page', label: 'Analyser la page', ids: ['report', 'crawl', 'tree', 'tech', 'seo', 'perf', 'a11y', 'security', 'gdpr', 'design', 'jscode', 'audit'] },
  { id: 'extract', label: 'Extraire', ids: ['scraper', 'markdown', 'media', 'videos', 'links', 'forms'] },
  { id: 'net', label: 'Réseau et API', ids: ['traffic', 'requests', 'api', 'graphql', 'sockets', 'mock', 'network'] },
  { id: 'browser', label: 'Navigateur', ids: ['cookies', 'storage', 'capture', 'emulate', 'edit', 'overlay', 'userscripts', 'recorder'] },
  { id: 'time', label: 'Dans le temps', ids: ['watch', 'history', 'archive'] },
  { id: 'tools', label: 'Outils', ids: ['studio', 'toolbox', 'notes', 'settings'] },
];

const KEYWORDS = {
  report: 'pdf synthese global', tech: 'stack wappalyzer framework cms', seo: 'referencement google meta opengraph sitemap robots schema', perf: 'vitesse lcp cls inp web vitals lighthouse poids',
  a11y: 'accessibilite wcag contraste aria alt rgaa', security: 'csp hsts headers secrets cve vulnerabilite', design: 'couleurs polices tokens css palette typographie degrade gradient ombre shadow clamp echelle nuances', audit: 'entreprise siren societe',
  videos: 'telecharger video film clip mp4 hls m3u8 dash mpd flux stream son audio m4a mp3 sous-titres downloader replay',
  tree: 'arborescence plan du site sitemap structure rubriques pages schema organigramme mindmap carte mentale xmind figma mermaid hierarchie',
  studio: 'photo image compresser redimensionner recadrer convertir webp jpg png ico favicon icone logo og open graph partage exif gps metadonnees svg optimiser manifeste tinypng squoosh',
  scraper: 'extraire tableau liste donnees csv photos galerie images telecharger', media: 'images videos telecharger svg lecteur pip image dans l image musique audio youtube spotify', links: 'liens casses 404 redirections', forms: 'formulaire champs remplir hidden',
  traffic: 'reseau requetes har capture', requests: 'postman http curl envoyer', api: 'endpoints openapi swagger graphql schema', sockets: 'websocket sse temps reel messages', mock: 'intercepter bloquer simuler reponse', network: 'dns whois certificats ip sous-domaines',
  cookies: 'session jwt', emulate: 'mobile responsive iphone android reseau lent 3g hors ligne daltonien geolocalisation langue fuseau sombre', userscripts: 'stylus tampermonkey userscript css javascript injecter', edit: 'designmode modifier texte masquer supprimer element', overlay: 'maquette figma pixel perfect grille regle mesurer pipette couleur', recorder: 'playwright puppeteer selenium macro rejouer test e2e', crawl: 'crawler explorer site entier audit pages', jscode: 'source map bundle webpack vite librairies', graphql: 'introspection schema explorer', gdpr: 'rgpd cnil consentement cookies bandeau traceurs', markdown: 'markdown texte article obsidian notion ia', history: 'historique evolution scores', notes: 'notes reperes favoris memo', storage: 'localstorage indexeddb cache service worker', capture: 'screenshot capture ecran annoter video enregistrer filmer mockup cadre telephone pdf', watch: 'surveiller alerte changement notification', archive: 'wayback historique versions', toolbox: 'base64 jwt regex hash uuid cron yaml csv json xml sql formater chmod http totp 2fa rsa ssh aes chiffrer texte compteur slug majuscules liens utm donnees de test qr cidr user agent mot de passe', settings: 'sauvegarde restaurer export import reglages',
};

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const groupOf = (id) => (GROUPS.find((g) => g.ids.includes(id)) || GROUPS[GROUPS.length - 1]).id;

/** Outils correspondant à la requête, les meilleurs en premier. */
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
