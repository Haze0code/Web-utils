# Haze's Web-utils

Extension Chrome qui réunit 40 outils web dans un panneau latéral : analyser une page, en extraire les données, suivre ses
requêtes, retoucher ses images, télécharger ses vidéos. Interface en français.

## Installer

L'extension n'est pas sur le Chrome Web Store. Il faut Chrome 125 ou plus récent.

1. Télécharge le projet : bouton **Code**, puis **Download ZIP**, et décompresse-le.
2. Ouvre `chrome://extensions` et active le **Mode développeur**, en haut à droite.
3. Clique sur **Charger l'extension non empaquetée** et choisis le dossier `extension/`.
4. Clique sur l'icône Web-utils : le panneau s'ouvre.

Il n'y a rien à compiler : le code est en JavaScript natif, sans dépendance dans l'extension.

## Les outils

`Ctrl+K` ouvre la recherche depuis n'importe quel écran. Sur l'accueil, dépose un fichier ou colle un texte : l'extension propose le bon outil.

### Analyser la page

- **Rapport** : rapport complet de la page en un clic
- **Exploration** : parcourir tout le site et auditer chaque page
- **Arborescence** : plan complet d'un site, en arbre ou en schéma
- **Technologies** : stack, versions et traceurs du site
- **SEO** : balises, titres, données structurées, robots et sitemap
- **Performance** : Core Web Vitals, poids, ressources bloquantes
- **Accessibilité** : contrastes, textes alternatifs, étiquettes, ARIA
- **Sécurité** : en-têtes, CSP, secrets exposés, bibliothèques vulnérables
- **RGPD** : consentement, bannière, traceurs avant accord
- **Design** : couleurs, polices, jetons CSS, dégradés et ombres
- **Code JS** : bundles, bibliothèques, source maps exposées
- **Audit** : fiche d'une entreprise à partir de son site

### Extraire

- **Scraper** : extraire listes, tableaux et données structurées de la page
- **Markdown** : la page en Markdown propre
- **Médias** : lecteur, image dans l'image, images, vidéos, SVG, téléchargement
- **Vidéos** : télécharger les vidéos de la page, ou leur son
- **Liens** : liens cassés, redirections et arborescence
- **Formulaires** : champs, champs cachés, remplissage de test

### Réseau et API

- **Trafic** : capturer et analyser les requêtes réseau
- **Requêtes** : construire et rejouer des appels API
- **API** : endpoints, schémas, authentification, documentation
- **GraphQL** : schéma, explorateur et envoi de requêtes
- **WebSocket / SSE** : messages temps réel en direct, envoi et rejeu
- **Mock** : simuler, bloquer ou ralentir des requêtes
- **Réseau** : DNS, certificats, sous-domaines, IP

### Navigateur

- **Cookies** : lire, modifier, auditer et exporter les cookies
- **Stockage** : localStorage, IndexedDB, caches et service workers
- **Captures** : page entière, élément ou vidéo, avec annotations
- **Émulation** : mobile, réseau lent, langue, position, daltonisme
- **Édition** : modifier le texte, masquer des blocs, remplacer
- **Maquette** : maquette en transparence, grille, règle, pipette
- **Scripts par site** : ton CSS et ton JavaScript appliqués à un site
- **Enregistreur** : enregistrer un parcours, le rejouer, exporter Playwright

### Dans le temps

- **Surveillance** : être prévenu quand une page change
- **Historique** : évolution des scores de chaque site
- **Archives** : versions passées de la page (Wayback Machine)

### Outils

- **Studio image** : compresser, convertir, favicons, image de partage, EXIF
- **Boîte à outils** : convertir, formater, générer, chiffrer, calculer
- **Notes** : notes et repères par site
- **Réglages** : sauvegarder et restaurer les données de l'extension

Le détail de chaque outil et ses limites : [docs/outils.md](docs/outils.md).

## Vie privée et permissions

- Pas de compte, pas de serveur, pas de statistiques d'usage. Les réglages et l'historique restent dans ton navigateur.
- Les outils ne lisent une page que si tu le demandes, ou si tu actives « Analyser automatiquement ». Un petit script présent partout retient seulement le dernier élément visé par un clic droit, pour le menu de l'extension.
- Quelques outils (Réseau, Audit, Archives…) interrogent des services publics comme le DNS, crt.sh ou la Wayback Machine, quand tu les lances.
- L'extension demande des permissions étendues (toutes les pages, débogueur, cookies, téléchargements), car ses outils en ont besoin. Le code est ici pour que tu puisses vérifier ce qu'elle en fait.

## Usage responsable

N'analyse et n'extrais que ce que tu as le droit d'utiliser, et respecte les conditions des sites et les droits d'auteur. L'outil Vidéos ne
contourne aucune protection : il refuse les vidéos chiffrées ou sous DRM, et les services qui interdisent le téléchargement.

## Développer

```
npm install
npm test
```

Ajouter un outil, lancer les tests, structure du code : [docs/developpement.md](docs/developpement.md).
