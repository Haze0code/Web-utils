// Base d'empreintes des technologies. Écrite pour ce projet (pas de copie d'une base tierce).
//
// Chaque entrée : { n: nom, c: catégorie, site?, implies?: [noms] } + signaux (tous facultatifs) :
//   headers: { 'nom-en-tête': /regex/ }   en-têtes de la réponse de la page
//   cookies: { 'nom': /regex/ }           cookies lisibles par la page (non HttpOnly)
//   meta:    { 'nom': /regex/ }           <meta name|property="nom" content="…">
//   js:      { 'chemin.global': /regex/ | true }   variables globales de la page (valeur texte ou simple présence)
//   src:     [/regex/]                    URL des scripts, feuilles de style et iframes
//   html:    [/regex/]                    code HTML de la page
//   dom:     ['sélecteur' | ['sélecteur', 'attribut', /regex/?]]
// Convention : le PREMIER groupe capturant d'une regex est la version. Utiliser (?: ) pour tout le reste.
export const CATEGORIES = {
  cms: 'CMS et créateurs de site',
  ecommerce: 'E-commerce',
  jsfw: 'Frameworks JavaScript',
  lib: 'Bibliothèques JavaScript',
  ui: 'Interface et CSS',
  analytics: 'Statistiques et suivi',
  ads: 'Publicité',
  tagmgr: 'Gestionnaires de balises',
  consent: 'Consentement et cookies',
  monitoring: 'Surveillance des erreurs',
  widget: 'Services intégrés',
  payment: 'Paiement',
  font: 'Polices',
  server: 'Serveur web',
  lang: 'Langages et frameworks serveur',
  cdn: 'CDN et hébergement',
  security: 'Sécurité',
  other: 'Autres',
};
export const CATEGORY_ORDER = Object.keys(CATEGORIES);
/** Catégories comptées comme traceurs dans le résumé. */
export const TRACKER_CATEGORIES = new Set(['analytics', 'ads']);

export const TECHS = [
  // ---------- CMS et créateurs de site ----------
  { n: 'WordPress', c: 'cms', site: 'https://wordpress.org', meta: { generator: /^WordPress(?: ([\d.]+))?/i }, html: [/\/wp-(?:content|includes)\//i], src: [/\/wp-(?:content|includes)\//i], implies: ['PHP', 'MySQL'] },
  { n: 'Drupal', c: 'cms', site: 'https://www.drupal.org', meta: { generator: /^Drupal(?: ([\d.]+))?/i }, js: { 'Drupal.settings': true }, headers: { 'x-generator': /^Drupal(?: ([\d.]+))?/i }, html: [/\/sites\/(?:default|all)\/files\//i], implies: ['PHP'] },
  { n: 'Joomla', c: 'cms', site: 'https://www.joomla.org', meta: { generator: /^Joomla!?(?: ([\d.]+))?/i }, html: [/\/media\/jui\/|\/media\/system\/js\//i], implies: ['PHP'] },
  { n: 'TYPO3', c: 'cms', site: 'https://typo3.org', meta: { generator: /^TYPO3(?: CMS)?(?: ([\d.]+))?/i }, html: [/\/typo3(?:conf|temp)\//i], implies: ['PHP'] },
  { n: 'Ghost', c: 'cms', site: 'https://ghost.org', meta: { generator: /^Ghost(?: ([\d.]+))?/i }, headers: { 'x-powered-by': /^Ghost/i } },
  { n: 'Wix', c: 'cms', site: 'https://www.wix.com', meta: { generator: /^Wix\.com/i }, src: [/static\.parastorage\.com|\.wixstatic\.com/i], headers: { 'x-wix-request-id': /./ } },
  { n: 'Squarespace', c: 'cms', site: 'https://www.squarespace.com', meta: { generator: /^Squarespace/i }, src: [/static1\.squarespace\.com|squarespace\.com\/universal/i], js: { 'Static.SQUARESPACE_CONTEXT': true } },
  { n: 'Webflow', c: 'cms', site: 'https://webflow.com', meta: { generator: /^Webflow/i }, html: [/\bdata-wf-(?:page|site)=/i], src: [/assets-global\.website-files\.com|\.webflow\.(?:com|io)/i] },
  { n: 'Framer', c: 'cms', site: 'https://www.framer.com', meta: { generator: /^Framer(?: ([\d.]+))?/i }, src: [/framerusercontent\.com|framer\.com\/m\//i] },
  { n: 'HubSpot CMS', c: 'cms', site: 'https://www.hubspot.com/products/cms', meta: { generator: /^HubSpot/i }, src: [/\.hs-sites\.com|hubspotusercontent\d*\.net|\/hs-fs\//i] },
  { n: 'Gatsby', c: 'cms', site: 'https://www.gatsbyjs.com', meta: { generator: /^Gatsby(?: ([\d.]+))?/i }, dom: ['#___gatsby'], implies: ['React'] },
  { n: 'Hugo', c: 'cms', site: 'https://gohugo.io', meta: { generator: /^Hugo(?: ([\d.]+))?/i } },
  { n: 'Jekyll', c: 'cms', site: 'https://jekyllrb.com', meta: { generator: /^Jekyll(?: v?([\d.]+))?/i } },
  { n: 'Docusaurus', c: 'cms', site: 'https://docusaurus.io', meta: { generator: /^Docusaurus(?: v?([\d.]+))?/i }, implies: ['React'] },
  { n: 'Astro', c: 'cms', site: 'https://astro.build', meta: { generator: /^Astro(?: v?([\d.]+))?/i }, dom: ['astro-island'] },
  { n: 'Elementor', c: 'cms', site: 'https://elementor.com', meta: { generator: /^Elementor(?: ([\d.]+))?/i }, html: [/\/plugins\/elementor\//i], implies: ['WordPress'] },

  // ---------- E-commerce ----------
  { n: 'Shopify', c: 'ecommerce', site: 'https://www.shopify.com', js: { 'Shopify.shop': true, 'Shopify.theme': true }, src: [/cdn\.shopify\.com/i], headers: { 'x-shopid': /./, 'x-shopify-stage': /./ } },
  { n: 'WooCommerce', c: 'ecommerce', site: 'https://woocommerce.com', meta: { generator: /^WooCommerce(?: ([\d.]+))?/i }, html: [/\/plugins\/woocommerce\//i, /\bwoocommerce(?:-page|-no-js)\b/i], implies: ['WordPress'] },
  { n: 'PrestaShop', c: 'ecommerce', site: 'https://prestashop.com', meta: { generator: /^PrestaShop/i }, js: { 'prestashop.urls': true }, html: [/\/modules\/ps_/i], implies: ['PHP'] },
  { n: 'Magento', c: 'ecommerce', site: 'https://magento.com', cookies: { 'mage-cache-sessid': /./, 'mage-cache-storage': /./ }, html: [/\/static\/(?:version\d+\/)?frontend\/[\w-]+\/[\w-]+\//i, /text\/x-magento-init/i], implies: ['PHP'] },
  { n: 'BigCommerce', c: 'ecommerce', site: 'https://www.bigcommerce.com', src: [/cdn\d+\.bigcommerce\.com/i], js: { 'BCData': true } },
  { n: 'Shopware', c: 'ecommerce', site: 'https://www.shopware.com', meta: { 'application-name': /^Shopware/i }, html: [/\/bundles\/storefront\//i], implies: ['PHP'] },
  { n: 'Stripe', c: 'payment', site: 'https://stripe.com', src: [/js\.stripe\.com/i], js: { Stripe: true } },
  { n: 'PayPal', c: 'payment', site: 'https://www.paypal.com', src: [/paypal\.com\/sdk\/js|paypalobjects\.com/i], js: { 'paypal.version': /([\d.]+)/ } },

  // ---------- Frameworks et bibliothèques JavaScript ----------
  { n: 'React', c: 'jsfw', site: 'https://react.dev', dom: ['[data-reactroot]'], js: { 'React.version': /^([\d.]+)/ }, src: [/\/react(?:-dom)?(?:@([\d.]+))?(?:\/umd)?(?:\/|\.)(?:production|development)?(?:\.min)?\.js/i] },
  { n: 'Next.js', c: 'jsfw', site: 'https://nextjs.org', js: { '__NEXT_DATA__': true, 'next.version': /^([\d.]+)/ }, src: [/\/_next\/static\//i], headers: { 'x-powered-by': /^Next\.js(?: ([\d.]+))?/i }, implies: ['React', 'Node.js'] },
  { n: 'Remix', c: 'jsfw', site: 'https://remix.run', js: { '__remixContext': true }, implies: ['React'] },
  { n: 'Vue.js', c: 'jsfw', site: 'https://vuejs.org', js: { 'Vue.version': /^([\d.]+)/ }, dom: ['[data-v-app]'], html: [/\bdata-v-[0-9a-f]{8}\b/i], src: [/\/vue(?:@([\d.]+))?(?:\/dist\/vue)?(?:\.global)?(?:\.prod)?(?:\.min)?\.js/i] },
  { n: 'Nuxt', c: 'jsfw', site: 'https://nuxt.com', js: { '__NUXT__': true, 'useNuxtApp': true }, dom: ['#__nuxt'], src: [/\/_nuxt\//i], implies: ['Vue.js'] },
  { n: 'Angular', c: 'jsfw', site: 'https://angular.dev', dom: [['[ng-version]', 'ng-version', /^([\d.]+)/]] },
  { n: 'AngularJS', c: 'jsfw', site: 'https://angularjs.org', js: { 'angular.version.full': /^([\d.]+)/ }, dom: ['[ng-app]', '[data-ng-app]'] },
  { n: 'Svelte', c: 'jsfw', site: 'https://svelte.dev', html: [/\bclass="[^"]*\bsvelte-[a-z0-9]{5,8}\b/i] },
  { n: 'SvelteKit', c: 'jsfw', site: 'https://kit.svelte.dev', html: [/\bdata-sveltekit-[a-z-]+/i], src: [/\/_app\/immutable\//i], implies: ['Svelte'] },
  { n: 'Alpine.js', c: 'jsfw', site: 'https://alpinejs.dev', js: { 'Alpine.version': /^([\d.]+)/ }, dom: ['[x-data]'], src: [/alpinejs(?:@([\d.]+))?/i] },
  { n: 'htmx', c: 'jsfw', site: 'https://htmx.org', js: { 'htmx.version': /^([\d.]+)/ }, dom: ['[hx-get]', '[hx-post]', '[hx-trigger]'] },
  { n: 'Ember.js', c: 'jsfw', site: 'https://emberjs.com', js: { 'Ember.VERSION': /^([\d.]+)/ } },
  { n: 'Backbone.js', c: 'jsfw', site: 'https://backbonejs.org', js: { 'Backbone.VERSION': /^([\d.]+)/ } },
  { n: 'Preact', c: 'jsfw', site: 'https://preactjs.com', js: { 'preact.options': true, 'preact.h': true } },
  { n: 'Stimulus', c: 'jsfw', site: 'https://stimulus.hotwired.dev', dom: ['[data-controller]'] },
  { n: 'jQuery', c: 'lib', site: 'https://jquery.com', js: { 'jQuery.fn.jquery': /^([\d.]+)/ }, src: [/jquery(?:[.-]([\d]+\.[\d.]+))?(?:\.min)?\.js/i] },
  { n: 'jQuery UI', c: 'lib', site: 'https://jqueryui.com', js: { 'jQuery.ui.version': /^([\d.]+)/ }, src: [/jquery-ui(?:[.-]([\d]+\.[\d.]+))?(?:\.min)?\.(?:js|css)/i], implies: ['jQuery'] },
  { n: 'Lodash', c: 'lib', site: 'https://lodash.com', js: { '_.VERSION': /^(\d+\.[\d.]+)/ }, src: [/lodash(?:[.@-]([\d]+\.[\d.]+))?(?:\.min)?\.js/i] },
  { n: 'Moment.js', c: 'lib', site: 'https://momentjs.com', js: { 'moment.version': /^([\d.]+)/ } },
  { n: 'D3', c: 'lib', site: 'https://d3js.org', js: { 'd3.version': /^([\d.]+)/ } },
  { n: 'Three.js', c: 'lib', site: 'https://threejs.org', js: { 'THREE.REVISION': /^(\d+)/ } },
  { n: 'GSAP', c: 'lib', site: 'https://gsap.com', js: { 'gsap.version': /^([\d.]+)/, 'TweenMax.version': /^([\d.]+)/ } },
  { n: 'Chart.js', c: 'lib', site: 'https://www.chartjs.org', js: { 'Chart.version': /^([\d.]+)/ }, src: [/chart(?:\.js)?(?:@([\d.]+))?(?:\/dist)?\/chart(?:\.umd)?(?:\.min)?\.js/i] },
  { n: 'Leaflet', c: 'lib', site: 'https://leafletjs.com', js: { 'L.version': /^([\d.]+)/ } },
  { n: 'Mapbox GL', c: 'widget', site: 'https://www.mapbox.com', js: { 'mapboxgl.version': /^([\d.]+)/ }, src: [/api\.mapbox\.com/i] },
  { n: 'Google Maps', c: 'widget', site: 'https://developers.google.com/maps', src: [/maps\.(?:googleapis|google)\.com\/maps\/api\/js|maps\.google\.com\/maps\?/i], js: { 'google.maps.version': /^([\d.]+)/ } },
  { n: 'core-js', c: 'lib', site: 'https://github.com/zloirock/core-js', js: { '__core-js_shared__': true, '_babelPolyfill': true } },

  // ---------- Interface et CSS ----------
  { n: 'Bootstrap', c: 'ui', site: 'https://getbootstrap.com', js: { 'bootstrap.Tooltip.VERSION': /^([\d.]+)/ }, src: [/bootstrap(?:@|\/|[.-])?v?(\d+\.[\d.]+)?(?:\/dist)?(?:\/(?:js|css))?\/?bootstrap(?:\.bundle)?(?:\.min)?\.(?:js|css)/i, /bootstrapcdn\.com|bootstrap(?:\.bundle)?(?:\.min)?\.(?:js|css)(?:\?|$)/i] },
  { n: 'Tailwind CSS', c: 'ui', site: 'https://tailwindcss.com', src: [/cdn\.tailwindcss\.com/i], html: [/\/\*! tailwindcss v?([\d.]+)/i] },
  { n: 'Font Awesome', c: 'font', site: 'https://fontawesome.com', src: [/(?:font-?awesome|fontawesome)(?:[/@-]([\d]+\.[\d.]+))?|kit\.fontawesome\.com/i] },
  { n: 'Material UI', c: 'ui', site: 'https://mui.com', html: [/\bclass="[^"]*\bMui[A-Z][A-Za-z]+-root\b/], implies: ['React'] },
  { n: 'Bulma', c: 'ui', site: 'https://bulma.io', src: [/bulma(?:@([\d.]+))?(?:\/css)?(?:\/bulma)?(?:\.min)?\.css/i] },
  { n: 'Foundation', c: 'ui', site: 'https://get.foundation', js: { 'Foundation.version': /^([\d.]+)/ } },
  { n: 'Materialize', c: 'ui', site: 'https://materializecss.com', js: { 'M.version': /^([\d.]+)/ }, src: [/materialize(?:@([\d.]+))?(?:\.min)?\.(?:css|js)/i] },
  { n: 'Google Fonts', c: 'font', site: 'https://fonts.google.com', src: [/fonts\.(?:googleapis|gstatic)\.com/i] },
  { n: 'Adobe Fonts', c: 'font', site: 'https://fonts.adobe.com', src: [/use\.typekit\.net|use\.typekit\.com/i] },

  // ---------- Statistiques et suivi ----------
  { n: 'Google Analytics', c: 'analytics', site: 'https://analytics.google.com', src: [/google-analytics\.com\/(?:analytics|ga)\.js|googletagmanager\.com\/gtag\/js\?id=(?:UA|G)-/i], js: { 'GoogleAnalyticsObject': true, 'ga.getAll': true } },
  { n: 'Matomo', c: 'analytics', site: 'https://matomo.org', js: { 'Matomo': true, '_paq': true, 'Piwik': true }, src: [/matomo\.js|piwik\.js|\/matomo\.php/i] },
  { n: 'Plausible', c: 'analytics', site: 'https://plausible.io', src: [/plausible\.io\/js\//i], js: { plausible: true } },
  { n: 'Fathom', c: 'analytics', site: 'https://usefathom.com', src: [/cdn\.usefathom\.com/i] },
  { n: 'Segment', c: 'analytics', site: 'https://segment.com', src: [/cdn\.segment\.(?:com|io)/i], js: { 'analytics.SNIPPET_VERSION': /^([\d.]+)/ } },
  { n: 'Mixpanel', c: 'analytics', site: 'https://mixpanel.com', js: { 'mixpanel.config': true }, src: [/cdn\.mxpnl\.com|mixpanel(?:\.min)?\.js/i] },
  { n: 'Amplitude', c: 'analytics', site: 'https://amplitude.com', src: [/cdn\.amplitude\.com/i], js: { 'amplitude.getInstance': true } },
  { n: 'Heap', c: 'analytics', site: 'https://www.heap.io', src: [/cdn\.heapanalytics\.com/i], js: { 'heap.appid': true } },
  { n: 'Hotjar', c: 'analytics', site: 'https://www.hotjar.com', src: [/static\.hotjar\.com/i], js: { 'hj.q': true, 'hjSiteSettings': true } },
  { n: 'Microsoft Clarity', c: 'analytics', site: 'https://clarity.microsoft.com', src: [/clarity\.ms\/tag\//i], js: { clarity: true } },
  { n: 'HubSpot Analytics', c: 'analytics', site: 'https://www.hubspot.com', src: [/js\.hs-scripts\.com|js\.hs-analytics\.net|js\.hsforms\.net/i], js: { '_hsq': true } },
  { n: 'Meta Pixel', c: 'ads', site: 'https://www.facebook.com/business/tools/meta-pixel', src: [/connect\.facebook\.net\/[\w_]+\/fbevents\.js/i], js: { 'fbq.version': /^([\d.]+)/ } },
  { n: 'LinkedIn Insight Tag', c: 'ads', site: 'https://business.linkedin.com', src: [/snap\.licdn\.com\/li\.lms-analytics/i], js: { '_linkedin_data_partner_ids': true } },
  { n: 'TikTok Pixel', c: 'ads', site: 'https://ads.tiktok.com', src: [/analytics\.tiktok\.com/i], js: { ttq: true } },
  { n: 'X (Twitter) Pixel', c: 'ads', site: 'https://ads.x.com', src: [/static\.ads-twitter\.com/i], js: { twq: true } },
  { n: 'Pinterest Tag', c: 'ads', site: 'https://business.pinterest.com', src: [/s\.pinimg\.com\/ct\/core\.js/i], js: { pintrk: true } },
  { n: 'Google Ads', c: 'ads', site: 'https://ads.google.com', src: [/googleadservices\.com|googleads\.g\.doubleclick\.net|googletagmanager\.com\/gtag\/js\?id=AW-/i] },
  { n: 'Google AdSense', c: 'ads', site: 'https://adsense.google.com', src: [/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js/i], js: { adsbygoogle: true } },
  { n: 'DoubleClick', c: 'ads', site: 'https://marketingplatform.google.com', src: [/(?:static|securepubads|stats)\.g\.doubleclick\.net/i] },
  { n: 'Criteo', c: 'ads', site: 'https://www.criteo.com', src: [/\.criteo\.(?:com|net)/i], js: { criteo_q: true } },
  { n: 'Taboola', c: 'ads', site: 'https://www.taboola.com', src: [/cdn\.taboola\.com/i], js: { '_taboola': true } },
  { n: 'Outbrain', c: 'ads', site: 'https://www.outbrain.com', src: [/outbrain\.com\/outbrain\.js/i] },

  // ---------- Gestionnaires de balises ----------
  { n: 'Google Tag Manager', c: 'tagmgr', site: 'https://tagmanager.google.com', src: [/googletagmanager\.com\/gtm\.js/i], js: { 'google_tag_manager': true } },
  { n: 'Tealium', c: 'tagmgr', site: 'https://tealium.com', src: [/tags\.tiqcdn\.com/i], js: { utag: true } },
  { n: 'Adobe Launch', c: 'tagmgr', site: 'https://experienceleague.adobe.com', src: [/assets\.adobedtm\.com/i], js: { '_satellite': true } },

  // ---------- Consentement ----------
  { n: 'Cookiebot', c: 'consent', site: 'https://www.cookiebot.com', src: [/consent\.cookiebot\.com/i], js: { Cookiebot: true } },
  { n: 'OneTrust', c: 'consent', site: 'https://www.onetrust.com', src: [/cdn\.cookielaw\.org|onetrust\.com/i], js: { OneTrust: true } },
  { n: 'Didomi', c: 'consent', site: 'https://www.didomi.io', src: [/sdk\.privacy-center\.org/i], js: { Didomi: true } },
  { n: 'Axeptio', c: 'consent', site: 'https://www.axeptio.eu', src: [/static\.axept\.io/i], js: { axeptioSettings: true } },
  { n: 'tarteaucitron.js', c: 'consent', site: 'https://tarteaucitron.io', js: { tarteaucitron: true }, src: [/tarteaucitron(?:\.min)?\.js/i] },
  { n: 'Complianz', c: 'consent', site: 'https://complianz.io', html: [/\/plugins\/complianz-gdpr/i], implies: ['WordPress'] },

  // ---------- Surveillance ----------
  { n: 'Sentry', c: 'monitoring', site: 'https://sentry.io', src: [/browser\.sentry-cdn\.com|js\.sentry-cdn\.com/i], js: { 'Sentry.SDK_VERSION': /^([\d.]+)/, '__SENTRY__': true } },
  { n: 'Datadog RUM', c: 'monitoring', site: 'https://www.datadoghq.com', src: [/datadoghq-browser-agent\.com/i], js: { DD_RUM: true } },
  { n: 'New Relic', c: 'monitoring', site: 'https://newrelic.com', src: [/js-agent\.newrelic\.com|bam\.nr-data\.net/i], js: { NREUM: true, newrelic: true } },
  { n: 'LogRocket', c: 'monitoring', site: 'https://logrocket.com', src: [/cdn\.(?:logrocket|lr-ingest)\.(?:com|io)/i], js: { LogRocket: true } },

  // ---------- Services intégrés ----------
  { n: 'Intercom', c: 'widget', site: 'https://www.intercom.com', src: [/widget\.intercom\.io|js\.intercomcdn\.com/i], js: { Intercom: true } },
  { n: 'Zendesk', c: 'widget', site: 'https://www.zendesk.com', src: [/static\.zdassets\.com/i], js: { zE: true } },
  { n: 'Crisp', c: 'widget', site: 'https://crisp.chat', src: [/client\.crisp\.chat/i], js: { '$crisp': true } },
  { n: 'Drift', c: 'widget', site: 'https://www.drift.com', src: [/js\.driftt\.com/i], js: { drift: true } },
  { n: 'Tawk.to', c: 'widget', site: 'https://www.tawk.to', src: [/embed\.tawk\.to/i], js: { Tawk_API: true } },
  { n: 'Calendly', c: 'widget', site: 'https://calendly.com', src: [/assets\.calendly\.com|calendly\.com\/assets/i], js: { Calendly: true } },
  { n: 'Typeform', c: 'widget', site: 'https://www.typeform.com', src: [/embed\.typeform\.com|typeform\.com\/to\//i] },
  { n: 'reCAPTCHA', c: 'security', site: 'https://www.google.com/recaptcha', src: [/google\.com\/recaptcha\/|gstatic\.com\/recaptcha\//i], js: { grecaptcha: true } },
  { n: 'hCaptcha', c: 'security', site: 'https://www.hcaptcha.com', src: [/hcaptcha\.com\/1\/api\.js/i], js: { hcaptcha: true } },
  { n: 'Cloudflare Turnstile', c: 'security', site: 'https://www.cloudflare.com/products/turnstile', src: [/challenges\.cloudflare\.com\/turnstile/i], js: { turnstile: true } },
  { n: 'YouTube (intégré)', c: 'widget', site: 'https://www.youtube.com', src: [/youtube(?:-nocookie)?\.com\/(?:embed|iframe_api)/i] },
  { n: 'Vimeo (intégré)', c: 'widget', site: 'https://vimeo.com', src: [/player\.vimeo\.com/i] },

  // ---------- Serveur, langages ----------
  { n: 'Nginx', c: 'server', site: 'https://nginx.org', headers: { server: /^nginx(?:\/([\d.]+))?/i } },
  { n: 'Apache', c: 'server', site: 'https://httpd.apache.org', headers: { server: /^Apache(?![-\w])(?:\/([\d.]+))?/i } },
  { n: 'Microsoft IIS', c: 'server', site: 'https://www.iis.net', headers: { server: /^Microsoft-IIS(?:\/([\d.]+))?/i } },
  { n: 'LiteSpeed', c: 'server', site: 'https://www.litespeedtech.com', headers: { server: /^LiteSpeed/i } },
  { n: 'Caddy', c: 'server', site: 'https://caddyserver.com', headers: { server: /^Caddy/i } },
  { n: 'Apache Tomcat', c: 'server', site: 'https://tomcat.apache.org', headers: { server: /Tomcat(?:\/([\d.]+))?|Coyote/i } },
  { n: 'Varnish', c: 'server', site: 'https://varnish-cache.org', headers: { via: /varnish/i, 'x-varnish': /./ } },
  { n: 'PHP', c: 'lang', site: 'https://www.php.net', headers: { 'x-powered-by': /^PHP(?:\/([\d.]+))?/i }, cookies: { PHPSESSID: /./ } },
  { n: 'ASP.NET', c: 'lang', site: 'https://dotnet.microsoft.com/apps/aspnet', headers: { 'x-powered-by': /^ASP\.NET/i, 'x-aspnet-version': /^([\d.]+)/ }, cookies: { 'ASP.NET_SessionId': /./ } },
  { n: 'Express', c: 'lang', site: 'https://expressjs.com', headers: { 'x-powered-by': /^Express/i }, implies: ['Node.js'] },
  { n: 'Node.js', c: 'lang', site: 'https://nodejs.org' },
  { n: 'Ruby on Rails', c: 'lang', site: 'https://rubyonrails.org', headers: { 'x-runtime': /^\d/, 'x-powered-by': /Phusion Passenger/i }, meta: { 'csrf-param': /^authenticity_token$/ }, implies: ['Ruby'] },
  { n: 'Ruby', c: 'lang', site: 'https://www.ruby-lang.org' },
  { n: 'Django', c: 'lang', site: 'https://www.djangoproject.com', cookies: { csrftoken: /./ }, html: [/\bname=["']csrfmiddlewaretoken["']/i], implies: ['Python'] },
  { n: 'Python', c: 'lang', site: 'https://www.python.org', headers: { server: /(?:Python|WSGIServer|gunicorn|uvicorn)(?:\/([\d.]+))?/i } },
  { n: 'Laravel', c: 'lang', site: 'https://laravel.com', cookies: { laravel_session: /./, 'XSRF-TOKEN': /./ }, implies: ['PHP'] },
  { n: 'Java', c: 'lang', site: 'https://www.java.com', cookies: { JSESSIONID: /./ } },
  { n: 'MySQL', c: 'lang', site: 'https://www.mysql.com' },

  // ---------- CDN et hébergement ----------
  { n: 'Cloudflare', c: 'cdn', site: 'https://www.cloudflare.com', headers: { server: /^cloudflare/i, 'cf-ray': /./ }, cookies: { __cf_bm: /./, cf_clearance: /./ } },
  { n: 'Amazon CloudFront', c: 'cdn', site: 'https://aws.amazon.com/cloudfront', headers: { via: /CloudFront/i, 'x-amz-cf-id': /./ } },
  { n: 'Fastly', c: 'cdn', site: 'https://www.fastly.com', headers: { 'x-served-by': /cache-/i, 'fastly-io-info': /./ } },
  { n: 'Akamai', c: 'cdn', site: 'https://www.akamai.com', headers: { server: /^AkamaiGHost/i, 'x-akamai-transformed': /./ } },
  { n: 'Vercel', c: 'cdn', site: 'https://vercel.com', headers: { server: /^Vercel/i, 'x-vercel-id': /./ } },
  { n: 'Netlify', c: 'cdn', site: 'https://www.netlify.com', headers: { server: /^Netlify/i, 'x-nf-request-id': /./ } },
  { n: 'GitHub Pages', c: 'cdn', site: 'https://pages.github.com', headers: { server: /^GitHub\.com/i } },
  { n: 'Heroku', c: 'cdn', site: 'https://www.heroku.com', headers: { via: /vegur/i } },
  { n: 'Microsoft Azure', c: 'cdn', site: 'https://azure.microsoft.com', headers: { 'x-azure-ref': /./, 'x-ms-request-id': /./ } },
  { n: 'Google Cloud', c: 'cdn', site: 'https://cloud.google.com', headers: { server: /^(?:Google Frontend|ESF|GSE)$/i, via: /google/i } },
  { n: 'Firebase Hosting', c: 'cdn', site: 'https://firebase.google.com/products/hosting', headers: { 'x-firebase-appcheck': /./ }, src: [/firebaseapp\.com|firebaseio\.com|www\.gstatic\.com\/firebasejs\/([\d.]+)/i] },
  { n: 'jsDelivr', c: 'cdn', site: 'https://www.jsdelivr.com', src: [/cdn\.jsdelivr\.net/i] },
  { n: 'cdnjs', c: 'cdn', site: 'https://cdnjs.com', src: [/cdnjs\.cloudflare\.com/i] },
  { n: 'unpkg', c: 'cdn', site: 'https://unpkg.com', src: [/unpkg\.com/i] },
  { n: 'Google Hosted Libraries', c: 'cdn', site: 'https://developers.google.com/speed/libraries', src: [/ajax\.googleapis\.com\/ajax\/libs\//i] },
  { n: 'Sucuri', c: 'security', site: 'https://sucuri.net', headers: { 'x-sucuri-id': /./, server: /^Sucuri/i } },
  { n: 'Imperva', c: 'security', site: 'https://www.imperva.com', headers: { 'x-iinfo': /./ }, cookies: { incap_ses: /./, visid_incap: /./ } },
  { n: 'PWA (manifest)', c: 'other', site: 'https://web.dev/progressive-web-apps', dom: ['link[rel="manifest"]'] },
];
