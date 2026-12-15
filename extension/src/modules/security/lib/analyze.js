// Sécurité : en-têtes, CSP, contenu de la page, secrets exposés et bibliothèques vulnérables. Fonctions pures.

const hv = (headers, name) => {
  const k = Object.keys(headers || {}).find((x) => x.toLowerCase() === name);
  return k ? String(headers[k]) : null;
};

/** Analyse les directives d'une CSP. */
export function parseCsp(text) {
  const out = {};
  for (const part of String(text || '').split(';')) {
    const [name, ...vals] = part.trim().split(/\s+/);
    if (name && !out[name.toLowerCase()]) out[name.toLowerCase()] = vals;
  }
  return out;
}

export function evaluateCsp(text) {
  const f = [];
  const d = parseCsp(text);
  const script = d['script-src'] || d['default-src'];
  if (!script) f.push({ sev: 'warn', title: 'CSP sans « script-src » ni « default-src »', detail: 'Les scripts ne sont pas restreints.' });
  else {
    const hasNonce = script.some((s) => /^'(nonce|sha(256|384|512))-/.test(s));
    const strict = script.includes("'strict-dynamic'");
    if (script.includes("'unsafe-inline'") && !hasNonce) f.push({ sev: 'warn', title: "« 'unsafe-inline' » dans script-src", detail: 'Les scripts injectés dans la page s\'exécutent : la CSP ne protège plus du XSS.', fix: 'Utiliser des nonces ou des empreintes (hash).' });
    if (script.includes("'unsafe-eval'")) f.push({ sev: 'warn', title: "« 'unsafe-eval' » dans script-src", detail: 'eval() et new Function() restent permis.' });
    if (!strict && script.some((s) => s === '*' || s === 'https:' || s === 'http:' || s === 'data:')) f.push({ sev: 'warn', title: 'Source de scripts trop large', detail: 'script-src autorise ' + script.filter((s) => ['*', 'https:', 'http:', 'data:'].includes(s)).join(', ') + '.' });
  }
  if (!d['object-src'] && !(d['default-src'] || []).includes("'none'")) f.push({ sev: 'info', title: 'Pas de « object-src \'none\' »', detail: 'Les plugins (object, embed) ne sont pas bloqués.' });
  if (!d['base-uri']) f.push({ sev: 'info', title: 'Pas de « base-uri »', detail: 'Une balise <base> injectée pourrait détourner les URL relatives.' });
  if (!d['frame-ancestors']) f.push({ sev: 'info', title: 'Pas de « frame-ancestors »', detail: 'La protection contre l\'intégration dans un cadre repose sur X-Frame-Options.' });
  return f;
}

/** Constats sur les en-têtes de la réponse principale. */
export function analyzeHeaders(headers, https = true) {
  const f = [];
  const csp = hv(headers, 'content-security-policy');
  const hsts = hv(headers, 'strict-transport-security');
  if (!https) f.push({ sev: 'danger', title: 'Site servi en HTTP', detail: 'Tout transite en clair : mots de passe, cookies, contenu.', fix: 'Passer en HTTPS et rediriger HTTP vers HTTPS.' });
  if (https) {
    if (!hsts) f.push({ sev: 'warn', title: 'Pas de HSTS', detail: 'Le premier accès peut être intercepté et rétrogradé en HTTP.', fix: 'Strict-Transport-Security: max-age=31536000; includeSubDomains' });
    else {
      const age = Number((/max-age=(\d+)/i.exec(hsts) || [])[1] || 0);
      if (age < 15552000) f.push({ sev: 'info', title: 'HSTS court', detail: `max-age de ${Math.round(age / 86400)} jours (6 mois minimum recommandés).` });
      else f.push({ sev: 'ok', title: 'HSTS actif', detail: hsts });
    }
  }
  if (!csp) f.push({ sev: 'warn', title: 'Pas de Content-Security-Policy', detail: 'Aucune barrière contre l\'exécution de scripts injectés (XSS).', fix: "Commencer par Content-Security-Policy-Report-Only avec script-src 'self'." });
  else f.push(...evaluateCsp(csp));
  const xfo = hv(headers, 'x-frame-options');
  if (!xfo && !(csp && /frame-ancestors/i.test(csp))) f.push({ sev: 'warn', title: 'Intégration dans un cadre non bloquée', detail: 'La page peut être affichée dans une iframe d\'un autre site (clickjacking).', fix: "X-Frame-Options: DENY ou CSP frame-ancestors 'self'" });
  if (!/nosniff/i.test(hv(headers, 'x-content-type-options') || '')) f.push({ sev: 'info', title: 'Pas de « X-Content-Type-Options: nosniff »' });
  if (!hv(headers, 'referrer-policy')) f.push({ sev: 'info', title: 'Pas de Referrer-Policy', detail: 'Le navigateur applique strict-origin-when-cross-origin par défaut.' });
  if (!hv(headers, 'permissions-policy')) f.push({ sev: 'info', title: 'Pas de Permissions-Policy', detail: 'Caméra, micro, géolocalisation… ne sont pas restreints explicitement.' });
  const server = hv(headers, 'server');
  if (server && /\d/.test(server)) f.push({ sev: 'info', title: 'Version du serveur exposée', detail: 'Server: ' + server });
  const xp = hv(headers, 'x-powered-by');
  if (xp) f.push({ sev: 'info', title: 'Technologie exposée', detail: 'X-Powered-By: ' + xp });
  const acao = hv(headers, 'access-control-allow-origin');
  if (acao === '*' && /true/i.test(hv(headers, 'access-control-allow-credentials') || '')) f.push({ sev: 'danger', title: 'CORS : « * » avec identifiants', detail: 'Configuration invalide et dangereuse.' });
  else if (acao === '*') f.push({ sev: 'info', title: 'CORS ouvert à tous (« * »)', detail: 'Sans danger pour une page publique, à vérifier pour une API.' });
  return f;
}

/** Constats sur le contenu de la page (collecté par collectSecurity). */
export function analyzePage(p) {
  const f = [];
  // Emplacement : élément de la page (sel) et/ou adresse (url).
  const at = (x, label) => ({ sel: x.sel || '', url: x.url || x.src || x.action || x.href || '', label: label || '' });
  if (p.https) {
    const mixed = p.mixed || [];
    const active = mixed.filter((m) => /script|iframe|link|fetch|xmlhttprequest/.test(m.type));
    if (active.length) f.push({ sev: 'danger', title: `${active.length} ressource(s) active(s) en HTTP`, detail: 'Scripts, styles ou cadres chargés sans chiffrement : modifiables en route.', fix: 'Charger ces ressources en HTTPS.', where: active.map((m) => at(m)) });
    const passive = mixed.filter((m) => !active.includes(m));
    if (passive.length) f.push({ sev: 'warn', title: `${passive.length} ressource(s) passive(s) en HTTP (images, médias)`, where: passive.map((m) => at(m)) });
  }
  // Un constat par problème (pas un par formulaire), avec chaque formulaire en emplacement.
  const forms = p.forms || [];
  const plain = forms.filter((x) => /^http:/i.test(x.action));
  const pwPlain = plain.filter((x) => x.password);
  if (pwPlain.length) f.push({ sev: 'danger', title: `${pwPlain.length} formulaire(s) avec mot de passe envoyé(s) en HTTP`, fix: 'Servir la page et l\'adresse d\'envoi en HTTPS.', where: pwPlain.map((x) => at(x, 'Formulaire vers ' + x.action)) });
  if (p.https && plain.length > pwPlain.length) f.push({ sev: 'danger', title: `${plain.length - pwPlain.length} formulaire(s) d'une page HTTPS envoyé(s) en HTTP`, where: plain.filter((x) => !x.password).map((x) => at(x, 'Formulaire vers ' + x.action)) });
  const pwGet = forms.filter((x) => x.password && x.method === 'get');
  if (pwGet.length) f.push({ sev: 'warn', title: 'Mot de passe envoyé par GET', detail: 'Il apparaîtra dans l\'URL, l\'historique et les journaux du serveur.', where: pwGet.map((x) => at(x, 'Formulaire de connexion')) });
  const acOff = forms.filter((x) => x.password && x.autocompleteOff);
  if (acOff.length) f.push({ sev: 'info', title: 'Autocomplétion coupée sur un mot de passe', detail: 'Gêne les gestionnaires de mots de passe sans gain de sécurité.', where: acOff.map((x) => at(x, 'Formulaire')) });
  const noSri = (p.scripts || []).filter((s) => s.external && s.crossSite && !s.integrity);
  if (noSri.length) f.push({ sev: 'info', title: `${noSri.length} script(s) tiers sans SRI`, fix: 'Ajouter integrity="sha384-…" et crossorigin="anonymous" sur les scripts de CDN figés.', where: noSri.map((s) => at(s)), goto: { id: 'jscode', label: 'Analyser ces scripts dans Code JS' } });
  const blank = p.blankLinks || 0;
  if (blank) f.push({ sev: 'info', title: `${blank} lien(s) target="_blank" sans rel="noopener"`, detail: 'Les navigateurs récents l\'appliquent d\'office ; les anciens permettent le tabnabbing.', where: (p.blankSels || []).map((x) => ({ sel: x.sel, url: x.href })) });
  const iframes = (p.iframes || []).filter((i) => i.crossSite && !i.sandbox);
  if (iframes.length) f.push({ sev: 'info', title: `${iframes.length} iframe(s) tierce(s) sans sandbox`, where: iframes.map((i) => at(i)) });
  if (p.inlineHandlers) f.push({ sev: 'info', title: `${p.inlineHandlers} gestionnaire(s) d'événement en ligne (onclick=…)`, detail: 'Empêchent une CSP stricte.', where: (p.handlers || []).map((x) => ({ sel: x.sel, label: x.attr, code: x.code })) });
  return f;
}

// Motifs de secrets, du plus précis au plus général. Trois niveaux :
//   danger : vrai secret serveur (donne un accès : AWS, Stripe sk_, GitHub, clé privée…) -> à révoquer ;
//   warn   : probablement sensible, à vérifier ;
//   info   : clé publique, faite pour être dans le navigateur (Google AIza, Stripe pk_, Supabase anon…).
const SECRETS = [
  [/AKIA[0-9A-Z]{16}/g, 'Clé d\'accès AWS', 'danger', 'Donne accès au compte AWS.'],
  [/sk_live_[0-9a-zA-Z]{20,}/g, 'Clé secrète Stripe (production)', 'danger', 'Permet de débiter et de rembourser.'],
  [/rk_live_[0-9a-zA-Z]{20,}/g, 'Clé restreinte Stripe (production)', 'danger', 'Clé serveur Stripe.'],
  [/sk_test_[0-9a-zA-Z]{20,}/g, 'Clé secrète Stripe (test)', 'warn', 'Mode test seulement, mais ne devrait pas être publique.'],
  [/gh[pousr]_[0-9A-Za-z]{36,}/g, 'Jeton GitHub', 'danger', 'Accès aux dépôts du compte.'],
  [/github_pat_[0-9A-Za-z_]{40,}/g, 'Jeton GitHub (fin)', 'danger', 'Accès aux dépôts du compte.'],
  [/xox[baprs]-[0-9A-Za-z-]{10,}/g, 'Jeton Slack', 'danger', 'Accès à l\'espace Slack.'],
  [/https:\/\/hooks\.slack\.com\/services\/[A-Z0-9/]+/gi, 'Webhook Slack', 'warn', 'Permet de publier dans un salon.'],
  [/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/gi, 'Webhook Discord', 'warn', 'Permet de publier dans un salon.'],
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g, 'Clé privée', 'danger', 'Clé privée (certificat, SSH, signature).'],
  [/sk-ant-[A-Za-z0-9_-]{32,}/g, 'Clé d\'API Anthropic', 'danger', 'Facturée au propriétaire.'],
  [/sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g, 'Clé d\'API OpenAI', 'danger', 'Facturée au propriétaire.'],
  [/SG\.[\w-]{22}\.[\w-]{43}/g, 'Clé SendGrid', 'danger', 'Permet d\'envoyer des e-mails au nom du site.'],
  [/key-[0-9a-f]{32}/g, 'Clé Mailgun', 'warn', 'Permet d\'envoyer des e-mails.'],
  [/(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis|amqp):\/\/[^\s'"<>:]+:[^\s'"<>@]+@[^\s'"<>]+/g, 'Chaîne de connexion à une base de données', 'danger', 'Contient un identifiant et un mot de passe.'],
  [/AIza[0-9A-Za-z_-]{35}/g, 'Clé d\'API Google (publique)', 'info', 'Normale côté navigateur (Maps, YouTube, Firebase…) : elle doit seulement être restreinte par site et par API dans la console Google.'],
  [/pk_(?:live|test)_[0-9a-zA-Z]{20,}/g, 'Clé publiable Stripe', 'info', 'Faite pour le navigateur.'],
  [/pk\.eyJ[\w-]{20,}\.[\w-]{10,}/g, 'Jeton public Mapbox', 'info', 'Fait pour le navigateur ; à restreindre par adresse.'],
  [/https:\/\/[0-9a-f]{32}@[\w.-]*sentry\.io\/\d+/g, 'DSN Sentry', 'info', 'Identifiant public de remontée d\'erreurs.'],
  [/eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g, 'JWT', 'jwt', ''],
];
// Affectations génériques « nom = "valeur" » : seuls les noms de vrais secrets comptent.
const GENERIC = /["']?([\w.-]*(?:password|passwd|pwd|secret|client_secret|private_key|privatekey|api_?key|apikey|access_?token|auth_?token)[\w.-]*)["']?\s*[:=]\s*["']([^"'\s]{8,})["']/gi;
const PLACEHOLDER = /x{5,}|0{8,}|\*{4,}|your|votre|example|exemple|placeholder|dummy|changeme|change_me|test1234|<[^>]+>|\$\{|\{\{|process\.env|undefined|null|true|false/i;
const WORD_ONLY = /^[a-z]+$/i; // « motdepasse », « secret » : un mot seul n'est pas une valeur réelle

export const maskSecret = (s) => (s.length <= 10 ? s.slice(0, 2) + '…' : s.slice(0, 6) + '…' + s.slice(-4));

/** Classe un JWT trouvé dans le code d'après son contenu (sans vérifier la signature). */
export function classifyJwt(token) {
  let p = null;
  try { p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return { sev: 'warn', label: 'JWT dans le code', why: 'Jeton illisible : vérifier ce qu\'il permet.' }; }
  const role = String(p.role || (p.app_metadata && p.app_metadata.role) || '').toLowerCase();
  if (role === 'service_role') return { sev: 'danger', label: 'Clé « service_role » Supabase', why: 'Contourne toutes les règles d\'accès de la base : ne doit jamais être dans le navigateur.' };
  if (role === 'anon' || /supabase/.test(String(p.iss || ''))) return { sev: 'info', label: 'Clé publique Supabase (anon)', why: 'Faite pour le navigateur ; la sécurité repose sur les règles RLS de la base.' };
  if (p.exp && p.exp * 1000 < Date.now()) return { sev: 'info', label: 'JWT expiré dans le code', why: 'Expiré le ' + new Date(p.exp * 1000).toLocaleDateString('fr-FR') + ' : sans danger, sauf s\'il est réutilisable.' };
  if (p.sub || p.email || p.user_id) return { sev: 'warn', label: 'Jeton d\'utilisateur dans le code', why: 'Semble lié à une personne (sub, email) : il ne devrait pas être figé dans le code.' };
  return { sev: 'info', label: 'JWT dans le code', why: 'Sans identité ni rôle sensible : probablement un jeton public.' };
}

/** Ligne (à partir de 1) et extrait masqué autour d'une position. */
function locate(text, index, value) {
  const line = text.slice(0, index).split('\n').length;
  const start = text.lastIndexOf('\n', index) + 1;
  const end = text.indexOf('\n', index);
  let snippet = text.slice(Math.max(start, index - 60), Math.min(end < 0 ? text.length : end, index + value.length + 60));
  snippet = snippet.split(value).join(maskSecret(value)).replace(/[A-Za-z0-9_\-+\/=]{16,}/g, maskSecret).replace(/\s+/g, ' ').trim();
  snippet = snippet.replace(/([\w.-]*(?:key|token|secret|pass|pwd|auth)[\w.-]*["']?\s*[:=]\s*["'])([^"'…]{4,})(["'])/gi, (_, a, v, b) => a + maskSecret(v) + b);
  return { line, snippet };
}

/** Recherche de secrets dans un texte. Renvoie les correspondances masquées (jamais la valeur complète), avec la ligne. */
export function scanSecrets(text, source, { sel = '' } = {}) {
  const out = [];
  const seen = new Set();
  const push = (value, index, label, sev, why) => {
    if (seen.has(value) || PLACEHOLDER.test(value)) return;
    seen.add(value);
    out.push({ label, sev, why, source, sel, preview: maskSecret(value), ...locate(text, index, value) });
  };
  for (const [re, label, sev, why] of SECRETS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) && out.length < 50) {
      if (sev === 'jwt') { const c = classifyJwt(m[0]); push(m[0], m.index, c.label, c.sev, c.why); }
      else push(m[0], m.index, label, sev, why);
    }
  }
  GENERIC.lastIndex = 0;
  let m;
  while ((m = GENERIC.exec(text)) && out.length < 50) {
    const name = m[1], value = m[2];
    if (seen.has(value) || [...seen].some((v) => v.includes(value) || value.includes(v))) continue;
    // Une « clé d'API » dans du code client est le plus souvent publique ; un mot de passe ou un secret ne l'est jamais.
    const strong = /pass|pwd|secret|private/i.test(name);
    if (WORD_ONLY.test(value) || (!strong && !/[A-Za-z]/.test(value))) continue;
    push(value, m.index + m[0].indexOf(value), strong ? `Mot de passe ou secret écrit en dur (« ${name} »)` : `Clé d'API dans le code (« ${name} »)`, strong ? 'warn' : 'info', strong ? 'À vérifier : un secret ne doit pas être envoyé au navigateur.' : 'Souvent une clé publique prévue pour le navigateur ; vérifie qu\'elle est limitée à ce site.');
  }
  return out;
}

// Versions vulnérables connues (CVE publiques, versions corrigées).
const VULNS = [
  { name: 'jQuery', below: '3.5.0', cve: 'CVE-2020-11022 / 11023', what: 'XSS via .html() et méthodes associées' },
  { name: 'jQuery', below: '1.9.0', cve: 'CVE-2012-6708', what: 'XSS via le sélecteur $()' },
  { name: 'jQuery UI', below: '1.13.0', cve: 'CVE-2021-41182 / 41183 / 41184', what: 'XSS dans plusieurs options' },
  { name: 'Lodash', below: '4.17.21', cve: 'CVE-2021-23337 / CVE-2020-8203', what: 'Injection de commande et pollution de prototype' },
  { name: 'Moment.js', below: '2.29.4', cve: 'CVE-2022-31129', what: 'Déni de service par expression régulière' },
  { name: 'Bootstrap', below: '3.4.1', cve: 'CVE-2019-8331', what: 'XSS via tooltip / popover' },
  { name: 'Bootstrap', below: '4.3.1', min: '4.0.0', cve: 'CVE-2019-8331', what: 'XSS via tooltip / popover' },
  { name: 'AngularJS', below: '9999', cve: 'Fin de support (2022)', what: 'Plus aucun correctif de sécurité' },
  { name: 'Vue.js', below: '3.0.0', min: '2.0.0', cve: 'Fin de support (2023)', what: 'Vue 2 ne reçoit plus de correctifs' },
  { name: 'Handlebars', below: '4.7.7', cve: 'CVE-2021-23369', what: 'Exécution de code à distance' },
  { name: 'DOMPurify', below: '2.4.2', cve: 'CVE-2022-25887 et suivantes', what: 'Contournement du nettoyage' },
];

export function cmpVersion(a, b) {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/** techs : [{ name, version }] (résultats du module Technologies). */
export function vulnerableLibs(techs) {
  const f = [];
  for (const t of techs) {
    const hits = VULNS.filter((v) => v.name === t.name && (v.below === '9999' || (t.version && cmpVersion(t.version, v.below) < 0 && (!v.min || cmpVersion(t.version, v.min) >= 0))));
    if (!hits.length) continue;
    const v = hits[0];
    f.push({ sev: v.below === '9999' || v.cve.startsWith('Fin') ? 'warn' : 'danger', title: `${t.name} ${t.version || ''}`.trim() + ' : ' + v.what, detail: v.cve + (v.below !== '9999' ? ' · corrigé en ' + v.below : ''), fix: 'Mettre à jour la bibliothèque.' });
  }
  return f;
}
