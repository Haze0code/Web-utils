# Haze's Web-utils

Extension Chrome (Manifest V3) : une collection d'outils web dans un panneau latéral. Chaque outil analyse la page
ouverte et propose ce qu'il peut en faire.

## Charger l'extension

1. Ouvrir `chrome://extensions` et activer le **Mode développeur**.
2. **Charger l'extension non empaquetée** et choisir le dossier `extension/`.
3. Cliquer sur l'icône Web-utils : le panneau s'ouvre. Pour les pages `file://`, activer « Autoriser l'accès aux URL de fichier » dans les détails de l'extension.

Pas d'étape de build : tout est en JavaScript natif.

## Outils

| Outil | État |
|---|---|
| Scraper | Disponible : sélecteur personnalisé (CSS / XPath, choix visuel dans la page, colonnes au choix) et pagination par motif d'URL ({page}) ; listes, tableaux, JSON-LD, microdata, JSON embarqué, liens, images (y compris en fond CSS), e-mails, défilement automatique (scroll infini, listes virtualisées, zones à défilement interne, « charger plus »), pagination, colonnes normalisées (prix en nombre, dates ISO), export CSV / JSON / presse-papiers ; photos des résultats : vignettes dans le tableau, galerie, visionneuse (ouvrir la photo ou la page liée, copier, retoucher, retrouver dans la page), téléchargement en lot ou en ZIP avec le tableau |

### Scraper : à savoir

- **Défilement** : activé par défaut pour les listes et tableaux. Le panneau fait défiler la page et chaque zone à défilement interne, lit les lignes à chaque étape (indispensable pour les listes virtualisées, qui retirent du DOM ce qui sort de l'écran), clique sur « charger plus » tant que ça fonctionne, puis remet la page à sa position. Durée maximale réglable (60 s par défaut) ; le bouton « Arrêter » interrompt proprement.
- **Images** : `<img>` (lazy-load, `srcset`, `<picture>`), affiches de vidéo et images de fond CSS (`background-image`, `data-bg`).
- **Colonnes** : nommées d'après leur contenu (`prix`, `date`, `titre`, `note`, `disponibilite`, `reservation_url`…). Les liens répétés dans une carte (image, titre) sont fusionnés ; les colonnes rares (badge, lien Spotify…) sont proposées mais décochées.
- **Colonnes normalisées** (option) : `prix_valeur` et `prix_devise` (« À partir de : 1 299,90 € » → 1299.9 EUR), `date_debut`, `date_fin`, `date_heure` (« 10 au 28 décembre 2026 » → 2026-12-10 / 2026-12-28). Sans année dans le texte, la date reste en `MM-JJ` : l'année n'est pas devinée. Les valeurs d'origine sont conservées.
| Trafic | Disponible : capture des requêtes via le débogueur de Chrome (onglet actuel ou tous), en-têtes complets, corps, timings, redirections, WebSocket, iframes ; vues Requêtes / Domaines (tiers) / Endpoints ; filtres ; copie cURL / fetch / Python ; export HAR 1.2 et JSON avec masquage des secrets ; filtres enregistrés, comparaison avec la session précédente, « Simuler dans Mock », messages Server-Sent Events |
| Requêtes | Disponible : constructeur d'appel HTTP (méthode, params, en-têtes, corps JSON / texte / formulaire, auth Bearer / Basic / clé d'API), variables `{{nom}}` et dynamiques, réponse formatée, historique (50), requêtes enregistrées, import cURL, copie cURL / fetch / Python, « Rejouer dans Requêtes » depuis Trafic ; environnements (jeux de variables), tests de réponse (status, time, body, header, JSONPath), comparaison avec la réponse précédente, import / export de collections et environnements Postman |
| Technologies | Disponible : plus de 100 technologies (CMS, e-commerce, frameworks, bibliothèques, analytics et publicité, consentement, serveur, CDN…) avec version, niveau de confiance et preuves ; technologies impliquées ; aperçu des en-têtes de sécurité ; export CSV / JSON |
| Réseau | Disponible : DNS (A, AAAA, CNAME, MX, NS, TXT, SOA, CAA), IP avec réseau d'hébergement (ASN, pays, PTR), enregistrement du domaine (RDAP), SPF / DMARC, certificats et sous-domaines (Certificate Transparency) avec vérification de ceux qui répondent, points d'attention, export JSON / CSV |
| Audit | Disponible : fiche d'entreprise à partir du site : identité (JSON-LD, méta), mentions légales (SIREN / SIRET / TVA validés par leur clé, RCS, capital, directeur de la publication, hébergeur), registre officiel français, contacts et réseaux sociaux, technique (réutilise Technologies), domaine (réutilise Réseau), liste de contrôle, points d'attention, export Markdown / JSON |
| API | Disponible : comprendre l'API d'un site à partir du trafic capturé : endpoints regroupés (chemins `/users/{userId}` appris), paramètres, schémas de requête et de réponse déduits des exemples (types, champs optionnels, formats, énumérations), pagination, limites de débit, cache, protocoles (REST, GraphQL, JSON-RPC, tRPC, SOAP), authentification (Bearer / JWT, clés d'API, cookies, CSRF) ; découverte sans capture (appels déjà faits par la page, adresses d'API trouvées dans le code) ; recherche de documentation (OpenAPI / Swagger, WordPress, OpenID Connect, introspection GraphQL) comparée à l'API réelle ; export OpenAPI 3 (JSON / YAML), collection Postman, types TypeScript, client JavaScript ; code client par endpoint (fetch, axios, Python), comparaison avec la capture précédente, test de robustesse léger (GET) |
| Boîte à outils | Disponible : 25 utilitaires locaux : JWT (décodage, état, vérification HMAC), Base64, URL, JSON (formatage, JSONPath), regex, empreintes (MD5, SHA, HMAC), dates et horodatages, générateurs (UUID v4/v7, mots de passe, jetons), comparateur de textes, calculs CIDR IPv4/IPv6, décodeur de User-Agent, générateur de QR code (L, M, Q, H) ; aussi : conversion JSON / YAML / CSV, mise en forme SQL / HTML / XML / CSS, échappements, cron en français, codes HTTP, droits Unix, code 2FA, création de JWT, clés SSH et RSA, chiffrement AES, empreinte de fichier, texte, liens sans pisteurs, données de test |

| Cookies | Disponible : lecture (cette page, tout le site, tiers, partitionnés), classement (session, sécurité, mesure d'audience, publicité…), audit des attributs (Secure, HttpOnly, SameSite, préfixes, durée), décodage des JWT, modification, ajout, suppression, import JSON / cookies.txt, export JSON / cookies.txt / en-tête / curl, mise à jour en direct |
| Stockage | Disponible : localStorage et sessionStorage (lecture, modification, suppression, import / export), IndexedDB (bases, tables, échantillons), Cache API, service workers, quota ; jetons et e-mails repérés |
| Sécurité | Disponible : en-têtes (HSTS, CSP analysée directive par directive, X-Frame-Options…), contenu mixte, formulaires, SRI, iframes, secrets exposés dans le code (AWS, Stripe, GitHub, Slack, OpenAI…, valeurs masquées), bibliothèques vulnérables ou obsolètes, security.txt, score |
| SEO | Disponible : titre, description, canonique, robots, langue, Open Graph, Twitter, hreflang, plan des titres, données structurées (JSON-LD, champs manquants), robots.txt (cette page est-elle bloquée ?), sitemaps, aperçus Google et réseaux sociaux, score |
| Performance | Disponible : empreinte carbone par visite (modèle Sustainable Web Design, note de A+ à F), Core Web Vitals de la visite (LCP, CLS, INP, FCP, TTFB), étapes du chargement, poids par type et part des tiers, ressources bloquantes, images trop lourdes ou trop grandes, tâches longues, cascade, export CSV |
| Accessibilité | Disponible : contrôles WCAG automatiques (textes alternatifs, intitulés, étiquettes, contrastes, zoom bloqué, titres, ARIA, clavier, iframes, vidéos), élément encadré dans la page, testeur de contraste |
| Design | Disponible : palette (texte, fonds, bordures), polices, tailles, graisses, interlignes, espacements, rayons, ombres, variables CSS ; export des jetons en CSS, JSON ou configuration Tailwind ; partie « Créer » : dégradé, ombre, taille fluide (clamp), échelle de texte, nuances, avec essai en direct sur un élément de la page |
| Médias | Disponible : lecteur de la vidéo ou de la musique de la page (titre, artiste, pochette, lecture, avance, piste suivante, volume, vitesse, boucle), image dans l'image ; images (srcset, fonds CSS, chargement différé), vidéos, audio, icônes, polices, SVG en ligne ; aperçu, filtres, téléchargement en lot dans Téléchargements/web-utils, liste CSV ; galerie et visionneuse communes avec le Scraper, image actuelle d'une vidéo |
| Vidéos | Disponible : repère les vidéos de la page et de ses cadres (fichiers, flux HLS et DASH), choix de la qualité et de la langue, téléchargement en un seul MP4 ou son seul en M4A, sous-titres ; lecture d'une adresse .m3u8, .mpd ou .mp4 ; diagnostic quand une vidéo ne se télécharge pas |
| Studio image | Disponible : conversion WebP / JPG / PNG par lot, largeur, hauteur ou poids maximum, proportions, recadrage à la main, rotation ; jeu complet de favicons ; image de partage 1200 × 630 ; lecture et retrait des infos cachées (EXIF, GPS) sans perte ; SVG allégé, en PNG, CSS ou composant React ; images fixes d'une vidéo |
| Liens | Disponible : inventaire (internes, externes, sous-domaines, e-mail, ancres, nofollow), vérification des liens cassés et des redirections, ancres sans cible, liens sans texte, arborescence, export CSV |
| Formulaires | Disponible : champs et règles de validation, remplissage avec des données de test fictives, révélation des champs cachés, mise en évidence, « Ouvrir dans Requêtes » (requête préparée, non envoyée) |
| WebSocket / SSE | Disponible : connexions temps réel capturées par Trafic, messages en direct, filtres par type, protocole probable (Socket.IO, GraphQL, STOMP…), export, console pour se connecter et rejouer un message |
| Mock | Disponible : règles par URL (contient, motif, regex), méthode et type : réponse simulée, blocage, erreur réseau, délai, modification des en-têtes envoyés, redirection ; journal et compteurs ; import / export des règles |
| Captures | Disponible : partie visible, page entière ou élément choisi dans la page ; annotations (cadre, flèche, crayon, texte, masquage pixelisé) ; PNG ou presse-papiers ; habillage (cadre de navigateur ou de téléphone, fond, coins arrondis), export PNG, WebP, JPG ou PDF ; enregistrement vidéo d'un onglet, d'une fenêtre ou de l'écran |
| Archives | Disponible : versions de la page ou du domaine dans la Wayback Machine, par année, ouverture d'une version, comparaison du texte avec la page actuelle, archivage de la version actuelle |
| Surveillance | Disponible : alerte vers Discord, Slack ou une adresse au choix ; relecture périodique d'une page (15 min à 1 semaine), zone choisie par sélecteur ou dans la page, notification et historique des changements |
| Rapport | Disponible : Technologies, Sécurité, SEO, Performance et Accessibilité en un clic, rapport HTML autonome imprimable en PDF |
| Émulation | Disponible : appareil (iPhone, Pixel, iPad…, ou sur mesure), réseau lent ou hors ligne, processeur ralenti, position, langue, fuseau horaire, mode sombre ou clair, animations réduites, couleurs forcées, impression, vision daltonienne ou floue, JavaScript coupé |
| Scripts par site | Disponible : ton CSS ajouté à chaque chargement d'un site (et de ses sous-domaines), exemples prêts à l'emploi ; ton JavaScript via chrome.userScripts (à autoriser dans les détails de l'extension) |
| Édition | Disponible : texte de la page modifiable, masquer des éléments en cliquant, n'en garder qu'un, rechercher et remplacer, export du HTML modifié |
| Maquette | Disponible : image de maquette en transparence (opacité, décalage, mode différence), grille de colonnes et ligne de base, règle (taille, marges, espacements, distances), pipette de couleur |
| Enregistreur | Disponible : enregistre clics, saisies, choix et navigation (jamais les mots de passe), relecture pas à pas, édition des étapes, export Playwright (JS, Python) et Puppeteer, scénarios enregistrés |
| Exploration | Disponible : parcourt le site depuis une page et son sitemap (500 pages au plus, à ton rythme), fiche par page, constats globaux (erreurs, doublons, titres, lenteur, profondeur…), export CSV et rapport HTML |
| Code JS | Disponible : scripts de la page, outil de construction, bibliothèques et versions, adresses d'API et secrets dans le code, source maps exposées (fichiers d'origine, paquets npm, téléchargement en ZIP) |
| GraphQL | Disponible : introspection, parcours du schéma, requête générée en un clic avec ses variables, envoi, export SDL, envoi vers Requêtes |
| RGPD | Disponible : gestionnaire de consentement, boutons de la bannière (refus au premier niveau), traceurs et cookies de suivi, liens légaux, test à froid (sans cookies, avant tout choix) |
| Markdown | Disponible : contenu principal, page entière ou sélection en Markdown (titres, listes, tableaux, code, images, liens), avec en-tête YAML |
| Arborescence | Disponible : plan complet d'un site à partir de son sitemap (index imbriqués, .gz) et de ses liens ; arbre à déplier par adresse ou par clics, recherche, titres des pages ; schéma ; pages en erreur, orphelines ou contradictoires ; export en page web, PNG, SVG, CSV, texte, Markdown, carte mentale, Mermaid, JSON et nouveau sitemap.xml |
| Historique | Disponible : évolution des scores SEO, Sécurité, Performance, Accessibilité et RGPD de chaque site, courbes, export CSV |
| Notes | Disponible : notes et repères par site, recherche dans toutes les notes, export Markdown |
| Réglages | Disponible : analyse automatique, sauvegarde et restauration (fusion ou remplacement) des données de l'extension |

L'accueil range les outils par usage et propose une recherche ; **Ctrl+K** ouvre une palette de commandes depuis n'importe quel écran. Raccourci pour ouvrir le panneau : **Alt+Maj+W** (modifiable dans chrome://extensions/shortcuts).

### Analyse automatique

Un réglage « Analyser automatiquement » est sur l'écran d'accueil du panneau, **coupé par défaut**. Coupé, les outils qui lisent la page (Scraper, Technologies, Audit, Réseau, Cookies, Stockage, Sécurité, SEO, Performance, Accessibilité, Design, Médias, Liens, Formulaires) n'analysent rien (ni lecture de la page, ni requête) et pas de pastille sur l'accueil : chacun affiche une carte « Analyser cette page » et attend un clic. Activé, ils se lancent à l'ouverture et à chaque changement d'onglet actif ou d'adresse (un onglet en arrière-plan qui charge, ou un rechargement de la même page, ne remet pas un outil à zéro : « Analyser à nouveau » relance l'analyse).

### Accueil : déposer, coller, favoris

Dépose un fichier ou colle un texte sur l'accueil : l'extension reconnaît le contenu (image, vidéo, JSON, YAML, CSV, cURL, lien, JWT, SQL,
cron, adresse IP…) et propose les outils adaptés, déjà remplis. L'étoile met un outil en favori ; les cinq derniers ouverts restent sous la main.

### Photos : à savoir

- Les images sont lues par le panneau ; si le site refuse, la page ouverte les lit à sa place. Le type réel du fichier décide de l'extension.
- « Version d'origine » essaie l'adresse sans la taille écrite dedans (WordPress, Shopify, Cloudinary, Wikimedia, Next.js, paramètres w / h). Sans
  résultat, l'image affichée est gardée. Une adresse signée n'est jamais modifiée.
- Le ZIP du Scraper contient le tableau en CSV, avec le nom du fichier image en face de chaque ligne.
- Retrait EXIF : les pixels et le profil de couleurs ne changent pas. L'orientation est gardée, sinon la photo s'afficherait couchée.
- GIF animé : seule la première image est convertie. Chrome ne sait pas créer d'AVIF.

### Arborescence : à savoir

- « Rapide » lit seulement le sitemap (50 000 adresses au plus) ; sans sitemap, elle suit les liens de 40 pages. « Complète » visite les pages, 200 par défaut et 2 000 au plus, une requête par page.
- `/a`, `/a/` et les variantes avec pisteurs (`utm_`…) comptent pour une seule page. Les sous-domaines sont listés à part.
- « Par clics » range chaque page sous la première qui y mène depuis le départ. Les liens ajoutés par JavaScript après le chargement ne sont pas vus.
- Les pages orphelines ne sont signalées que si tout le site a été visité.
- Schéma et Mermaid suivent les réglages de niveaux et de pages par rubrique ; les autres exports contiennent tout.

### Vidéos : à savoir

- Image et son sont recopiés tels quels, sans réencodage : c'est rapide et sans perte. L'assembleur (`modules/videos/lib`) lit le MPEG-TS (H.264, AAC) et le MP4 fragmenté, et écrit un MP4 classique. Un format rare est gardé en `.ts`, lisible par VLC.
- Les morceaux passent par un fichier temporaire de l'extension, effacé à la fin : une vidéo de plusieurs Go ne remplit pas la mémoire. Le panneau doit rester ouvert jusqu'au bout.
- Si le site refuse la demande du panneau, la page lit les morceaux à sa place.
- Ne sont pas pris en charge : vidéos chiffrées ou sous DRM, directs, et services qui interdisent le téléchargement (YouTube, Netflix, Prime Video, Disney+…).
- Un flux n'est repéré qu'une fois demandé par le lecteur : lancer la lecture, puis relancer la recherche.

### Diagnostic vidéo : à savoir

Il se lance seul quand une vidéo est illisible, protégée ou en direct, et à la demande (« Diagnostiquer », « Pourquoi ? » sur un téléchargement en échec).

- **Format** : lu dans les premiers octets (MP4, MP4 fragmenté, WebM, HLS, DASH, MPEG-TS…), car l'extension et le type annoncé sont parfois faux.
- **Protection** : clés des listes HLS, `ContentProtection` des flux DASH, boîtes `pssh` et `schm` des fichiers. Systèmes nommés : Widevine, PlayReady, FairPlay, Clear Key, Primetime, Marlin, Verimatrix, WisePlay.
- **Réseau** : 401, 402, 403, 404, 410, 429 (avec le délai demandé), 451, 5xx, absence de réponse, page envoyée à la place de la vidéo.
- **Lien périmé** : date limite lue dans l'adresse (paramètre simple, Akamai, Amazon S3, CloudFront, JWT). Un 403 avec un lien périmé est expliqué comme une expiration.
- L'outil observe et explique. Il ne demande aucune clé ni licence et ne cherche pas à lever une protection. Le rapport copié ne contient ni jeton ni paramètres d'adresse.

### Vidéo, clés et chiffrement : à savoir

- L'enregistrement vidéo utilise le sélecteur de partage de Chrome : aucune permission de plus. Fermer le panneau l'arrête et perd la vidéo.
- Les clés Ed25519 demandent Chrome 137 ; avant, prendre SSH RSA. Rien n'est enregistré : ni clés, ni secrets 2FA, ni mots de passe.
- Fichiers `.wuenc` : « WUE1 », sel (16 octets), vecteur (12), puis AES-256-GCM. Clé tirée du mot de passe par PBKDF2-SHA-256, 600 000 tours.
- Lecteur YAML : usage courant (ancres, blocs, listes en ligne). Les étiquettes personnalisées et clés complexes sont refusées avec le numéro de ligne.

### Où sont les problèmes ?

Dans Sécurité, SEO, Performance, Accessibilité, RGPD, Code JS, Exploration et Rapport, chaque constat qui le peut indique **où** il se trouve. Le bouton « Où ? » liste les emplacements : élément de la page (avec « Voir dans la page », qui fait défiler la page jusqu'à lui et l'encadre en rouge quelques secondes), fichier et numéro de ligne avec un extrait (valeurs sensibles masquées), adresse (« Ouvrir »). Un lien « → » mène à l'outil où approfondir (Code JS, Technologies, Accessibilité, Cookies, Trafic…). Au-delà de cinq constats, un filtre par gravité (Critique, À corriger, Conseil) apparaît. Le rapport HTML reprend ces emplacements, et le module Rapport les montre aussi dans le panneau.

### Secrets : trois niveaux

- **Critique** : vrai secret serveur, qui donne un accès (AWS, Stripe sk_, GitHub, Slack, OpenAI, Anthropic, SendGrid, clé privée, chaîne de connexion à une base, clé Supabase service_role). À révoquer.
- **À corriger** : mot de passe ou secret écrit en dur, jeton lié à un utilisateur, webhook.
- **Conseil** : clé publique faite pour le navigateur (Google AIza, utilisée par YouTube, Maps ou Firebase ; Stripe pk_ ; Mapbox ; DSN Sentry ; Supabase anon ; « apiKey » quelconque). Elle n'a qu'à être restreinte par site dans la console du fournisseur.

Les occurrences d'un même secret sont regroupées, et les valeurs ne sont jamais affichées en entier, ni dans le panneau ni dans les exports.

### Nouveaux outils : à savoir

- **Menu clic droit** (Web-utils) : copier le sélecteur CSS d'un élément, le capturer, scraper le tableau ou la liste sous le curseur, ouvrir un lien dans Requêtes. Un petit script de contenu retient seulement l'élément du dernier clic droit.
- **Image dans l'image** : requestPictureInPicture() exige un geste dans la page ; l'extension passe par le débogueur de Chrome (bannière affichée un instant). Un navigateur ou une règle d'organisation peut la désactiver.
- **Émulation** et **Enregistreur** : l'émulation utilise le débogueur (bannière tant qu'elle est active) ; l'enregistreur réinjecte son écouteur après chaque navigation de l'onglet enregistré.
- **Exploration** : une requête par page, sans cookies par défaut. N'explore que des sites que tu as le droit d'analyser.
- **Permissions ajoutées** dans ce lot : contextMenus, userScripts (et un script de contenu pour le clic droit).

- **Permissions ajoutées** : cookies, downloads (Médias), alarms et notifications (Surveillance), offscreen (lecture des pages surveillées : DOMParser n'existe pas dans le service worker).
- **Débogueur partagé** : Trafic, Mock et Captures (page entière, élément) passent par un seul point d'attache (`background/debug-hub.js`) ; Chrome affiche sa bannière « débogage » tant que l'un des trois est actif. DevTools ouvert sur l'onglet empêche l'attache.
- **Mock** agit à l'étape requête (pas de modification des réponses réelles) et s'arrête si le service worker redémarre ; recharger la page après activation.
- **Requêtes externes** : Archives n'interroge archive.org qu'après un clic, jamais automatiquement ; Sécurité et SEO relisent les scripts du site, /.well-known/security.txt, /robots.txt et le sitemap sans cookies ; Liens envoie une requête par lien vérifié (400 au plus) ; le test de robustesse de l'API envoie 12 variantes GET au plus, à n'utiliser que sur un site qu'on a le droit de tester.
- **Surveillance** relit la page sans cookies et sans exécuter son JavaScript : choisir une zone présente dans le HTML.
- **Secrets** : Sécurité masque les valeurs trouvées ; les exports de Cookies, Stockage et Réglages contiennent les vraies valeurs.
- **Scores** (Sécurité, SEO, Performance, Accessibilité) : indicatifs, calculés à partir des constats (critique −15, à corriger −6, conseil −2).

### Module API : à savoir

- **Trois sources.** Le trafic capturé par le module Trafic (la plus riche : seul lui donne les corps, donc les schémas), l'analyse de la page (appels déjà faits, adresses d'API cherchées dans le code : non confirmées) et la recherche de documentation.
- **Les schémas sont déduits d'exemples** : un champ vu une seule fois peut être optionnel, une énumération repose sur quelques valeurs. Plus il y a d'appels, plus c'est fiable. OpenAPI exporté décrit ce qui a été vu, pas toute l'API.
- **Recherche de documentation : accord demandé.** Une vingtaine de requêtes GET sans cookies vers le site analysé (`/openapi.json`, `/swagger.json`, `/v3/api-docs`…) et, pour GraphQL, une requête de lecture `{ __typename }` puis une introspection. Aucun fuzzing, aucun contournement d'authentification, rien vers un autre service.
- **Aucun secret exporté.** Jetons, mots de passe, cookies, clés et JWT sont masqués dans les exemples, schémas, collections Postman et OpenAPI. L'authentification n'affiche que le type, le nom et, pour un JWT, ses revendications publiques et son expiration.
- **Passerelle vers Requêtes** : « Rejouer dans Requêtes » reprend un appel capturé (avec ses en-têtes) pour le modifier et le renvoyer.

### Boîte à outils : à savoir

- Tout se passe dans le panneau : aucune requête réseau, aucune donnée n'est envoyée ni enregistrée (seul le dernier outil ouvert est mémorisé).
- Décoder un JWT n'est pas le vérifier : la signature n'est contrôlée que pour HS256, HS384 et HS512, avec le secret saisi. Les algorithmes à clé publique (RS256, ES256…) ne sont pas vérifiés.
- L'exécution des regex est confiée à un Worker avec un délai de 1,5 s : un motif à retour arrière catastrophique est interrompu au lieu de figer le panneau.
- MD5 n'existe pas dans WebCrypto, il est calculé par une implémentation interne (vérifiée sur les vecteurs de la RFC 1321). À réserver à la compatibilité, comme SHA-1.
- Les mots de passe et jetons viennent de `crypto.getRandomValues`, sans biais de modulo.
- JSONPath couvre le sous-ensemble courant (`$ . .. [] * [a,b] [i:j:k] [?()]` avec comparaisons, `&&`, `||`, `!`) ; pas de fonctions de script.

### Module Audit : à savoir

- L'audit télécharge jusqu'à 5 pages du site (mentions légales, contact, à propos, CGV) et sonde `robots.txt`, le sitemap et `security.txt`. Ce sont des requêtes vers le site audité, sans cookies.
- Après un accord (écran de consentement, retirable), il interroge `recherche-entreprises.api.gouv.fr` avec le SIREN trouvé sur le site, plus les services du module Réseau avec le nom de domaine. Aucune URL complète ni cookie n'est envoyé.
- Un numéro n'est retenu que s'il est valide (clé de Luhn, clé de TVA) ; les numéros invalides sont signalés. Le registre est celui des entreprises françaises : les sites étrangers n'auront pas de fiche.
- Les points d'attention sont des constats automatiques (HTTP, absence de politique de confidentialité, traceurs sans outil de consentement reconnu, en-têtes de sécurité, SPF/DMARC, expirations…), à vérifier : ce n'est pas un avis juridique.
- La fiche peut citer les dirigeants publiés au registre (nom et fonction) : à utiliser dans le respect du RGPD.

### Module Réseau : à savoir

- Un navigateur ne peut pas faire de requêtes DNS ni lire un certificat TLS : le module interroge des services publics. **Le nom de domaine** (jamais l'URL complète ni les cookies) est envoyé à Cloudflare DNS (Google DNS en secours), crt.sh et rdap.org. Un écran de consentement s'affiche à la première utilisation ; l'accord se retire depuis « Services interrogés ».
- Les certificats affichés sont ceux émis pour le domaine (journaux publics), pas forcément celui servi à l'instant. crt.sh est souvent lent ou saturé : l'erreur est signalée et on peut réessayer.
- Les sous-domaines viennent des certificats : ceux sans certificat public n'apparaissent pas, et certains noms listés peuvent ne plus exister (d'où « Vérifier lesquels répondent », limité à 80 noms).
- L'ASN et le pays viennent des enregistrements DNS de Team Cymru, via le même résolveur : aucun service supplémentaire.

### Module Technologies : à savoir

- L'analyse lit le code et les variables globales de l'onglet (injection dans le monde « MAIN ») et fait une requête vers l'URL de la page, sans cookies, pour lire les en-têtes du serveur (le corps n'est pas téléchargé).
- La base d'empreintes est dans `extension/src/modules/tech/lib/techs.js` : ajouter une technologie = ajouter une entrée (le premier groupe capturant d'une regex est la version).
- Les cookies HttpOnly et les `Set-Cookie` ne sont pas visibles : certaines détections côté serveur peuvent manquer.

### Module Requêtes : à savoir

- Les appels partent du panneau avec la permission d'hôte de l'extension : CORS ne s'applique pas.
- `fetch` interdit certains en-têtes (Cookie, Origin, Referer, User-Agent, Sec-*) : ils sont ignorés et le panneau le signale. L'option « Envoyer les cookies du navigateur » ajoute les cookies du site.
- Les en-têtes `Set-Cookie` de la réponse ne sont pas lisibles par `fetch`.
- Historique et requêtes enregistrées, identifiants compris, sont stockés en clair dans `chrome.storage.local`. Les corps de réponse ne sont pas conservés.

### Module Trafic : à savoir

- Il utilise `chrome.debugger` : Chrome affiche une bannière « débogage en cours » pendant la capture. Fermer la bannière met la capture en pause.
- Un seul débogueur peut être attaché à un onglet : si les DevTools de cet onglet sont ouvertes, Chrome refuse l'attachement et le panneau l'indique.
- Les données restent dans IndexedDB sur la machine (permission `unlimitedStorage`) ; rétention : 10 000 requêtes par session, 3 sessions. Chrome 125 minimum.
- Les corps ne sont gardés que pour les types textuels, jusqu'à 1 Mo. Les exports masquent par défaut cookies, jetons et clés d'API, mais pas les secrets présents dans un corps.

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
