# Développement

[Retour au README](../README.md)

## Ajouter un outil

1. Écrire un module dans `extension/src/modules/<nom>/` qui exporte `mount(el, ctx)` (et, au choix, `peek(ctx)` pour le badge du lanceur).
2. L'ajouter à `extension/src/core/registry.js`.

## Tests

```powershell
npm install
npm test
```

`npm test` exécute deux séries. `tests/run.mjs` charge des pages de test (`tests/fixtures/`) dans jsdom, injecte les détecteurs du scraper comme le fait
l'extension, puis vérifie ce qui est proposé. `tests/scraper-more.mjs` vérifie le scraper sur une page réelle (Accor Arena), le parsing des prix et dates et le défilement. `tests/api.mjs` vérifie l'inférence de schémas, les chemins paramétrés, le modèle d'API sur un trafic simulé (REST paginé, GraphQL, JWT), la découverte et les exports sans fuite de secret. `tests/toolbox.mjs` vérifie dix des onze outils (vecteurs officiels pour MD5, SHA, HMAC et JWT). `tests/audit.mjs` vérifie validation SIREN/TVA, extraction légale et contacts, registre (réponse réelle de l'API prise comme modèle) et synthèse. `tests/network.mjs` vérifie DNS, SPF/DMARC, ASN, RDAP et certificats avec un réseau simulé. `tests/tech.mjs` vérifie la cohérence de la base d'empreintes et le moteur de détection. `tests/requests.mjs` vérifie variables, import cURL et envoi (fetch simulé). `tests/tools2.mjs` vérifie émulation, scripts par site, édition, maquette, enregistreur (exports Playwright et Puppeteer, relecture), exploration, code JS (bundles, source maps, ZIP), GraphQL, RGPD, Markdown, historique, notes, carbone, QR code (relu par le décodeur indépendant jsQR) et menu clic droit. `tests/tools3.mjs` vérifie les emplacements des constats, les niveaux des secrets (cas d'une page YouTube) et le lecteur média. `tests/tools.mjs` vérifie les nouveaux outils (cookies, stockage, sécurité, SEO, performance, accessibilité, design, médias, liens, formulaires, archives, moteur Mock avec débogueur partagé, surveillance, WebSocket, rapport, sauvegarde, tests et Postman de Requêtes, clients et robustesse d'API, comparaison de sessions, User-Agent, sélecteur du scraper, recherche de l'accueil). `tests/traffic.mjs` rejoue de faux événements du débogueur (CDP) sur une fausse base IndexedDB : processeur, gestionnaire de capture, analyse, HAR, extraits de code.

Pour essayer le panneau sans charger l'extension, le banc d'essai simule les API `chrome.*` autour d'une page cible :

```powershell
node tests/harness/server.mjs
```

puis ouvrir http://localhost:5173/tests/harness/outer.html. Le bouton « Simuler du trafic » rejoue des requêtes réalistes dans le module Trafic. Le banc simule aussi cookies, captures d'écran, téléchargements, alarmes et le domaine Fetch du débogueur.

**Non vérifié dans un vrai Chrome** : le comportement réel de `chrome.debugger` (Trafic, Mock, Captures), de `chrome.cookies`, `chrome.downloads`, des alarmes, des notifications, du document hors écran, du service worker et de l'ouverture du panneau n'a été testé qu'avec des simulations.

`tests/diagnose.mjs` couvre le diagnostic vidéo, et vérifie qu'aucune clé n'est jamais demandée.
`tests/videos.mjs` couvre la lecture des flux, la découpe et l'assemblage, sur des morceaux fabriqués dans le test.
`tests/tree.mjs` couvre l'arborescence sur un site fictif en mémoire (sitemaps, clés, arbres, constats, exports).
`tests/tools4.mjs` couvre les photos du Scraper, le Studio image, la reconnaissance de l'accueil, les nouveaux utilitaires (vecteurs officiels
RFC 6238 pour le 2FA, clés relues par Node), les générateurs Design et le PDF des captures.

## Structure

```
extension/
  manifest.json
  src/
    background/     service worker ; debug-hub.js (débogueur partagé), mock.js, shots.js (captures), watch.js (surveillance), emulate.js, recorder.js, sitestyles.js, menus.js, media.js (image dans l'image) ; traffic/ : capture CDP, traitement, IndexedDB
    offscreen/      document hors écran (lecture HTML des pages surveillées)
    content/        ctx.js : élément du dernier clic droit (menu contextuel)
    assets/         icônes de l'extension
    core/           registre des modules, accès à la page, exports, helpers DOM, ui.js (briques communes), picker.js (choix d'un élément)
    panel/          lanceur d'outils (panneau latéral), groupes et recherche, palette Ctrl+K
    modules/
      scraper/
        detectors/  scripts injectés dans la page (listes, tableaux, structuré, éléments, pagination, défilement)
        enrich.js   colonnes normalisées (prix, dates)
        runner.js   extraction sur une ou plusieurs pages
        ui.js       interface du scraper
      requests/
        lib/        variables, cURL, brouillon, envoi, stockage
        ui.js       interface du module
      tech/
        lib/        base d'empreintes, moteur de détection, collecte
        ui.js       interface du module
      network/
        lib/        DNS-over-HTTPS, IP/ASN, RDAP, certificats (CT)
        ui.js       interface du module
      api/
        lib/        schémas (infer), chemins, modèle d'API, GraphQL, authentification, découverte, OpenAPI / Postman / TypeScript
        ui.js       interface du module
      audit/
        lib/        extraction, validation légale, registre, sondes, synthèse
        ui.js       interface du module
      toolbox/
        lib/        codec, jwt, json, regex, hash, time, gen, diff, cidr, ua
        ui.js       interface des onze outils
      cookies/ storage/ security/ seo/ perf/ a11y/ design/ media/ links/ forms/
      sockets/ mock/ capture/ archive/ watch/ report/ settings/ emulate/ userscripts/
      edit/ overlay/ recorder/ crawl/ jscode/ graphql/ gdpr/ markdown/ history/ notes/
                    un dossier par outil : lib/ (logique pure ou fonctions injectées) + ui.js
      traffic/
        lib/        analyse, HAR, cURL (logique pure)
        client.js   commandes vers le service worker, lecture IndexedDB
        ui.js       interface du module
tests/              tests jsdom, pages de test, banc d'essai
```
