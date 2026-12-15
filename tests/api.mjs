// Module API : schémas, chemins paramétrés, modèle d'API, authentification, GraphQL, découverte et exports.
import { inferSchema, toTypeScript, toOas30, detectFormat } from '../extension/src/modules/api/lib/infer.js';
import { templatePaths } from '../extension/src/modules/api/lib/paths.js';
import { parseQuery, operationsFromBody, summarizeIntrospection } from '../extension/src/modules/api/lib/graphql.js';
import { detectAuth, parseSetCookie } from '../extension/src/modules/api/lib/auth.js';
import { buildModel, compareWithSpec } from '../extension/src/modules/api/lib/model.js';
import { scanSource, parseOpenApi, parseWpJson, probeDocs, probeGraphql, specUrlFromHtml } from '../extension/src/modules/api/lib/discover.js';
import { fixture } from './fixtures/api-traffic.mjs';
import { toOpenApi, toPostman, toTypes, toYaml, scrub } from '../extension/src/modules/api/lib/openapi.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra ? '  ->  ' + extra : ''))));


console.log('Inférence de schéma');
{
  const s = inferSchema([
    { id: 1, name: 'A', price: 9.5, created_at: '2026-01-02T10:00:00Z', status: 'new', tags: ['x'], owner: { id: 'u1', email: 'a@b.fr' }, note: null },
    { id: 2, name: 'B', price: 10, created_at: '2026-01-03T10:00:00Z', status: 'paid', tags: [], owner: { id: 'u2', email: 'c@d.fr' }, note: 'ok', extra: true },
    { id: 3, name: 'C', price: 11, created_at: '2026-01-04T10:00:00Z', status: 'new', tags: ['y', 'z'], owner: { id: 'u3', email: 'e@f.fr' }, note: null },
    { id: 4, name: 'D', price: 12, created_at: '2026-01-05T10:00:00Z', status: 'paid', tags: ['x'], owner: { id: 'u4', email: 'g@h.fr' }, note: null },
    { id: 5, name: 'E', price: 13, created_at: '2026-01-06T10:00:00Z', status: 'new', tags: [], owner: { id: 'u5', email: 'i@j.fr' }, note: null },
    { id: 6, name: 'F', price: 14, created_at: '2026-01-07T10:00:00Z', status: 'paid', tags: [], owner: { id: 'u6', email: 'k@l.fr' }, note: null },
  ]);
  check('types de base', s.type === 'object' && s.properties.id.type === 'integer' && s.properties.price.type === 'number' && s.properties.name.type === 'string', JSON.stringify(s.properties.price));
  check('champ optionnel (présent une fois sur six) hors de required', !s.required.includes('extra') && s.required.includes('id'));
  check('null mélangé à une chaîne : type [string, null]', JSON.stringify(s.properties.note.type) === '["string","null"]', JSON.stringify(s.properties.note.type));
  check('formats : date-time et e-mail', s.properties.created_at.format === 'date-time' && s.properties.owner.properties.email.format === 'email');
  check('énumération détectée (new / paid)', JSON.stringify(s.properties.status.enum) === '["new","paid"]', JSON.stringify(s.properties.status));
  check('tableaux de chaînes', s.properties.tags.type === 'array' && s.properties.tags.items.type === 'string');
  check('objets imbriqués', s.properties.owner.properties.id.type === 'string' && s.properties.owner.required.length === 2);
  const dict = inferSchema([Object.fromEntries(Array.from({ length: 40 }, (_, i) => [String(1000 + i), { name: 'x' + i }]))]);
  check('dictionnaire indexé par identifiants : additionalProperties', dict.additionalProperties && dict.additionalProperties.properties.name.type === 'string' && !dict.properties);
  const ts = toTypeScript(s, 'Order');
  check('TypeScript : interface, optionnels, unions, null', /export interface Order \{/.test(ts) && /extra\?: boolean;/.test(ts) && /note: string \| null;/.test(ts) && /status: "new" \| "paid";/.test(ts) && /id: number;/.test(ts), ts);
  const o = toOas30(s);
  check('OpenAPI 3.0 : nullable, pas de type tableau', o.properties.note.nullable === true && o.properties.note.type === 'string' && o.properties.id.minimum === undefined);
  check('formats isolés', detectFormat('3f2a5c1e-8b7d-4c6a-9e1f-0a2b3c4d5e6f') === 'uuid' && detectFormat('https://x.io/a') === 'uri' && detectFormat('bonjour') === '' && detectFormat('2026-05-01') === 'date');
  check('mélange entier / décimal : number', inferSchema([1, 2.5]).type === 'number');
}

console.log('Chemins paramétrés');
{
  const m = templatePaths(['/api/v1/products/101', '/api/v1/products/102', '/api/v1/users/3f2a5c1e-8b7d-4c6a-9e1f-0a2b3c4d5e6f', '/api/v1/articles/blue-shirt-xl-2024', '/api/v1/articles/red-hat-m-2025', '/api/v1/articles/green-coat-l-2026', '/api/v1/articles/black-bag-2027', '/api/v1/orders', '/api/v1/orders/7/items/12', '/api/v1/cart']);
  check('identifiant numérique nommé d\'après la ressource', m.get('/api/v1/products/101') === '/api/v1/products/{productId}' && m.get('/api/v1/products/102') === '/api/v1/products/{productId}', m.get('/api/v1/products/101'));
  check('UUID', m.get('/api/v1/users/3f2a5c1e-8b7d-4c6a-9e1f-0a2b3c4d5e6f') === '/api/v1/users/{userUuid}' || m.get('/api/v1/users/3f2a5c1e-8b7d-4c6a-9e1f-0a2b3c4d5e6f') === '/api/v1/users/{uuid}', m.get('/api/v1/users/3f2a5c1e-8b7d-4c6a-9e1f-0a2b3c4d5e6f'));
  check('slugs variables appris (4 valeurs) → paramètre', m.get('/api/v1/articles/blue-shirt-xl-2024') === '/api/v1/articles/{articleId}', m.get('/api/v1/articles/blue-shirt-xl-2024'));
  check('imbrication /orders/{orderId}/items/{itemId}', m.get('/api/v1/orders/7/items/12') === '/api/v1/orders/{orderId}/items/{itemId}', m.get('/api/v1/orders/7/items/12'));
  check('chemins fixes intacts', m.get('/api/v1/orders') === '/api/v1/orders' && m.get('/api/v1/cart') === '/api/v1/cart');
  const f = templatePaths(['/api/users', '/api/orders', '/api/products', '/api/carts', '/api/items']);
  check('ressources distinctes jamais fusionnées', [...f.values()].every((v) => !v.includes('{')), [...f.values()].join());
}

console.log('GraphQL');
{
  const q = parseQuery('query GetProduct($id: ID!, $lang: String) { product(id: $id) { id name ...F } shop { name } alias: related(first: 3) { id } }');
  check('opération, variables et champs racine', q.type === 'query' && q.name === 'GetProduct' && q.variables.join() === 'id,lang' && q.fields.join() === 'product,shop,related', JSON.stringify(q));
  check('mutation', parseQuery('mutation AddToCart($i: Int!) { addToCart(item: $i) { ok } }').type === 'mutation');
  check('requête anonyme { … }', parseQuery('{ viewer { login } }').fields.join() === 'viewer' && parseQuery('{ viewer { login } }').name === '');
  const ops = operationsFromBody(JSON.stringify([{ operationName: 'A', query: 'query A { a { id } }', variables: { x: 1 } }, { operationName: 'B', query: 'mutation B { b }' }]));
  check('lot de deux opérations', ops.length === 2 && ops[0].batched && ops[0].variableKeys.join() === 'x' && ops[1].type === 'mutation');
  check('requête persistée (hash seul)', operationsFromBody('{"operationName":"Feed","extensions":{"persistedQuery":{"sha256Hash":"abc"}}}')[0].persisted === true);
  check('JSON non GraphQL ignoré', operationsFromBody('{"query":"chaussures rouges","page":2}').length === 0 && operationsFromBody('pas du json').length === 0);
  const intro = summarizeIntrospection({ data: { __schema: { queryType: { name: 'Query' }, mutationType: { name: 'Mutation' }, subscriptionType: null, types: [{ name: 'Query', kind: 'OBJECT', fields: [{ name: 'product', args: [{ name: 'id', type: { name: null, kind: 'NON_NULL', ofType: { name: 'ID', kind: 'SCALAR' } } }], type: { name: 'Product', kind: 'OBJECT' } }] }, { name: 'Mutation', kind: 'OBJECT', fields: [{ name: 'addToCart', args: [], type: { name: 'Cart', kind: 'OBJECT' } }] }, { name: 'Product', kind: 'OBJECT', fields: [] }, { name: '__Type', kind: 'OBJECT', fields: [] }] } } });
  check('introspection : requêtes, mutations, types', intro.queries[0].name === 'product' && intro.queries[0].args[0] === 'id: ID' && intro.mutations[0].name === 'addToCart' && intro.types === 3, JSON.stringify(intro));
}

const { recs, bodies, JWT, ORIGIN } = fixture();

console.log('Modèle d\'API');
const model = buildModel(recs, bodies);
const ep = (k) => model.endpoints.find((e) => e.key === k);
{
  const keys = model.endpoints.map((e) => e.key);
  check('appels tiers et scripts exclus', !keys.some((k) => /google-analytics|app\.js/.test(k)), keys.join(' | '));
  const list = ep('GET shop.example.com/api/v1/products');
  check('liste des produits : 4 appels, paramètres page et limit obligatoires', list && list.count === 4 && list.query.map((q) => q.name).join() === 'page,limit' && list.query.every((q) => q.required && q.type === 'integer'), JSON.stringify(list && list.query));
  check('pagination par numéro de page (page, limit, next, total)', list.pagination && list.pagination.style === 'numéro de page' && list.pagination.params.includes('page') && list.pagination.fields.includes('next') && list.pagination.fields.includes('total'), JSON.stringify(list.pagination));
  check('limites de débit et cache relevés', list.rateLimit['x-ratelimit-limit'] === '100' && list.cache === 'max-age=60' && list.etag === true);
  const rs = list.responses['2xx'];
  check('schéma de réponse : items[] avec formats et nullable', rs.properties.items.items.properties.created_at.format === 'date-time' && JSON.stringify(rs.properties.items.items.properties.stock.type) === '["integer","null"]' && rs.required.includes('items'), JSON.stringify(rs.properties.items.items.properties.stock));
  const one = ep('GET shop.example.com/api/v1/products/{productId}');
  check('détail produit : chemin paramétré, 5 appels + 404', one && one.count === 6 && one.pathParams[0].name === 'productId' && one.pathParams[0].type === 'integer' && one.statuses.some(([s]) => s === '404'), JSON.stringify(one && one.statuses));
  check('réponse d\'erreur 4xx distincte', one.responses['4xx'].properties.error.type === 'string');
  const cart = ep('POST shop.example.com/api/v1/cart');
  check('POST panier : corps requis productId et qty, coupon optionnel', cart.requestSchema.required.join() === 'productId,qty' && cart.requestSchema.properties.coupon.type === 'string' && cart.statuses[0][0] === '201', JSON.stringify(cart.requestSchema));
  check('slugs : un seul endpoint /articles/{articleId}', ep('GET shop.example.com/api/v1/articles/{articleId}').count === 4);
  check('pagination par en-tête Link', ep('GET shop.example.com/api/v1/orders').pagination.style === 'lien (en-tête Link)');
  check('formulaire : champs relevés', ep('POST shop.example.com/auth/login').formFields.map((f) => f.name).join() === 'email,password');
  const gql = ep('POST shop.example.com/graphql');
  check('GraphQL : protocole et opérations', gql.protocol === 'graphql' && gql.graphql.length === 2 && model.graphql.map((g) => g.name).sort().join() === 'AddToCart,GetProduct', JSON.stringify(gql.graphql));
  check('en-tête personnalisé relevé (x-csrf-token)', cart.customHeaders.some((h) => h.name === 'x-csrf-token' && h.always));
  check('hôtes : un seul, premier ordre', model.hosts.length === 1 && model.hosts[0].host === 'shop.example.com');
  check('exemples conservés (bruts)', list.examples.response.length === 2 && cart.examples.request.length === 2);
}

console.log('Authentification');
{
  const a = model.auth;
  const bearer = a.schemes.find((s) => s.type === 'bearer');
  check('Bearer JWT détecté, avec ses revendications et son expiration', bearer && bearer.info.kind === 'JWT' && bearer.info.alg === 'HS256' && bearer.info.iss === 'https://auth.shop.example.com' && bearer.info.scope === 'read write' && bearer.info.secondsLeft > 3000 && bearer.info.status === 'valide', JSON.stringify(bearer && bearer.info));
  check('aucun secret dans le résultat', !JSON.stringify(a).includes('c2lnbmF0dXJl') && !JSON.stringify(a).includes('abcd') && !JSON.stringify(a).includes('hunter2'));
  check('CSRF et cookies : noms et drapeaux', a.csrf.includes('x-csrf-token') && a.cookies.find((c) => c.name === 'session_id').flags.httpOnly === true && a.cookies.find((c) => c.name === 'session_id').flags.secure === true);
  check('part d\'appels authentifiés', a.authenticated > 0 && a.authenticated < a.total, a.authenticated + '/' + a.total);
  check('point de connexion repéré', a.oauth.some((u) => /\/auth\/login/.test(u)));
  const k = detectAuth([{ url: 'https://api.x.io/v1/a?api_key=SECRET123456789012345', requestHeaders: { 'X-API-Key': 'k_live_abcdefghijklmnopqrstu' }, responseHeaders: {} }]);
  check('clé d\'API en en-tête et en paramètre d\'URL', k.schemes.some((s) => s.type === 'apikey' && s.name === 'x-api-key') && k.schemes.some((s) => s.type === 'query-token' && s.name === 'api_key') && !JSON.stringify(k).includes('SECRET1234'));
  check('Set-Cookie multiple', parseSetCookie('a=1; Secure\nb=2; HttpOnly; SameSite=Strict').map((c) => c.name + c.secure + c.httpOnly + c.sameSite).join() === 'atruefalse,bfalsetruestrict');
}

console.log('Découverte');
{
  const code = `
    const A = "/api/v2/search?q=" + q; const B = \`/api/v2/users/\${id}/orders\`;
    axios.post("/api/v2/cart/add", data); fetch("/rest/items", { method: "DELETE" });
    $.get("https://api.shop.example.com/v1/prices"); const img = "/assets/logo.png"; const page = "/about";
    const gql = "/graphql"; const cdn = "https://cdn.other.net/api/thing";
  `;
  const found = scanSource(code, 'https://shop.example.com/');
  const keys = found.map((f) => f.method + ' ' + new URL(f.url).pathname);
  check('URLs d\'API trouvées dans le code (appels et chaînes)', keys.includes('POST /api/v2/cart/add') && keys.includes('DELETE /rest/items') && keys.some((k) => k.endsWith('/api/v2/search')) && keys.some((k) => /\/api\/v2\/users\/(\{param\}|%7Bparam%7D)\/orders/.test(k)) && keys.includes('GET /v1/prices') && keys.some((k) => k.endsWith('/graphql')), keys.join(' | '));
  check('ressources statiques, pages et CDN tiers ignorés', !keys.some((k) => /logo\.png|\/about|\/api\/thing/.test(k)), keys.join(' | '));
  const oa = parseOpenApi({ openapi: '3.0.1', info: { title: 'Boutique', version: '2.1' }, servers: [{ url: 'https://shop.example.com/api' }], paths: { '/products': { get: { summary: 'Liste', tags: ['p'] }, post: { summary: 'Créer' } }, '/products/{id}': { get: {}, delete: { deprecated: true } } }, components: { securitySchemes: { bearerAuth: {} } } });
  check('OpenAPI : titre, version, 4 opérations, sécurité', oa.title === 'Boutique' && oa.version === '2.1' && oa.endpoints.length === 4 && oa.security[0] === 'bearerAuth' && oa.endpoints.find((e) => e.deprecated));
  check('Swagger 2 : serveur déduit de host + basePath', parseOpenApi({ swagger: '2.0', host: 'api.x.io', basePath: '/v1', schemes: ['https'], info: { title: 'X' }, paths: { '/a': { get: {} } } }).servers[0] === 'https://api.x.io/v1');
  check('document quelconque : null', parseOpenApi({ hello: 1 }) === null && parseOpenApi(null) === null);
  const wp = parseWpJson({ name: 'Blog', namespaces: ['wp/v2'], routes: { '/wp/v2/posts': { namespace: 'wp/v2', methods: ['GET', 'POST'] }, '/wp/v2/posts/(?P<id>[\\d]+)': { namespace: 'wp/v2', methods: ['GET'] } } });
  check('WordPress REST : routes et paramètres', wp.endpoints.length === 3 && wp.endpoints.some((e) => e.path === '/wp-json/wp/v2/posts/{id}'));
  check('adresse de spécification dans une page Swagger UI', specUrlFromHtml('<script>SwaggerUIBundle({ url: "/v3/api-docs", dom_id: "#x" })</script>', 'https://x.io/swagger-ui/') === '' && specUrlFromHtml('<script>SwaggerUIBundle({ url: "/openapi.json" })</script>', 'https://x.io/docs') === 'https://x.io/openapi.json');

  // Faux serveur
  const pages = {
    '/openapi.json': { ct: 'application/json', body: JSON.stringify({ openapi: '3.0.0', info: { title: 'Boutique', version: '1' }, paths: { '/api/v1/products': { get: { summary: 'Liste' } }, '/api/v1/products/{id}': { get: {} }, '/api/v1/legacy': { get: {} } } }) },
    '/docs': { ct: 'text/html', body: '<html><title>API docs</title><div id="swagger-ui"></div><script>SwaggerUIBundle({url:"/openapi.json"})</script>' },
    '/robots.txt': { ct: 'text/plain', body: 'User-agent: *\nDisallow: /api/internal/\nDisallow: /admin\n' },
    '/swagger.json': { ct: 'text/html', body: '<html>Page introuvable (soft 404)</html>' },
    '/.well-known/openid-configuration': { ct: 'application/json', body: JSON.stringify({ issuer: 'https://auth.shop.example.com', authorization_endpoint: 'https://auth.shop.example.com/authorize', token_endpoint: 'https://auth.shop.example.com/token', scopes_supported: ['openid'] }) },
  };
  const calls = [];
  const fake = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push((opts.method || 'GET') + ' ' + u.pathname + ' ' + (opts.credentials || ''));
    if (u.pathname === '/graphql' && opts.method === 'POST') {
      const q = JSON.parse(opts.body).query;
      const data = /__typename/.test(q) && !/IntrospectionLite/.test(q) ? { data: { __typename: 'Query' } } : { errors: [{ message: 'GraphQL introspection is not allowed' }] };
      return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
    }
    const p = pages[u.pathname];
    return p ? new Response(p.body, { headers: { 'content-type': p.ct } }) : new Response('nope', { status: 404 });
  };
  const r = await probeDocs('https://shop.example.com', { fetchImpl: fake });
  check('sondes : OpenAPI trouvé (3 opérations)', r.found.some((f) => f.kind === 'openapi' && f.path === '/openapi.json' && f.count === 3), JSON.stringify(r.found.map((f) => f.kind + f.path)));
  check('Swagger UI → spécification suivie', r.found.some((f) => f.path === '/docs' && f.kind === 'openapi' && f.specUrl.endsWith('/openapi.json')));
  check('faux 404 en HTML rejeté', !r.found.some((f) => f.path === '/swagger.json'));
  check('OpenID Connect repéré', r.found.some((f) => f.kind === 'oidc' && f.oidc.token.endsWith('/token')));
  check('robots.txt : chemins d\'API évoqués, /admin ignoré', r.hints.length === 1 && r.hints[0].path === '/api/internal/', JSON.stringify(r.hints));
  check('toutes les sondes sans cookies', calls.every((c) => c.endsWith(' omit')) && calls.length > 18, calls.length + '');
  const g = await probeGraphql('https://shop.example.com', { fetchImpl: fake });
  check('GraphQL : point d\'entrée trouvé, introspection refusée signalée', g.length === 1 && g[0].url.endsWith('/graphql') && g[0].ok && g[0].introspection === null && /introspection/i.test(g[0].error), JSON.stringify(g));

  const cmp = compareWithSpec(model, parseOpenApi(JSON.parse(pages['/openapi.json'].body)).endpoints);
  check('comparaison : documentés, non documentés, jamais vus', cmp.matched.some((m) => m.endpoint.path === '/api/v1/products') && cmp.undocumented.some((e) => e.path === '/api/v1/cart') && cmp.unseen.some((s) => s.path === '/api/v1/legacy'), `${cmp.matched.length}/${cmp.undocumented.length}/${cmp.unseen.length}`);
}

console.log('Exports');
{
  const doc = toOpenApi(model, { host: 'shop.example.com' });
  check('OpenAPI : version, serveur, chemins', doc.openapi === '3.0.3' && doc.servers[0].url === ORIGIN && doc.paths['/api/v1/products'].get && doc.paths['/api/v1/products/{productId}'].get);
  const list = doc.paths['/api/v1/products'].get;
  check('paramètres de requête typés et obligatoires', list.parameters.find((p) => p.name === 'page').required === true && list.parameters.find((p) => p.name === 'page').schema.type === 'integer');
  check('réponses : 200 avec schéma, 404 avec schéma d\'erreur', list.responses['200'].content['application/json'].schema.properties.items && doc.paths['/api/v1/products/{productId}'].get.responses['404'].content['application/json'].schema.properties.error);
  check('corps de requête documenté', doc.paths['/api/v1/cart'].post.requestBody.content['application/json'].schema.required.join() === 'productId,qty' && doc.paths['/api/v1/cart'].post.responses['201']);
  check('schéma de sécurité Bearer JWT appliqué', doc.components.securitySchemes.bearerAuth.bearerFormat === 'JWT' && list.security[0].bearerAuth);
  const text = JSON.stringify(doc);
  check('aucun secret dans les exemples (token masqué, JWT absent)', !text.includes('sk_live_SECRET') && !text.includes(JWT) && text.includes('[masqué]'));
  check('GraphQL décrit comme un POST avec ses opérations', /GetProduct/.test(doc.paths['/graphql'].post.description));
  const yaml = toYaml(doc);
  check('YAML : en-tête, paths, listes', /^openapi: "3\.0\.3"/m.test(yaml) && /^paths:/m.test(yaml) && /^  "\/api\/v1\/products":/m.test(yaml) && /- name: page/.test(yaml), yaml.slice(0, 200));
  const pm = toPostman(model, { host: 'shop.example.com' });
  check('Postman : dossiers, variables, jeton en variable', pm.info.schema.includes('v2.1.0') && pm.item.length > 1 && pm.variable.some((v) => v.key === 'baseUrl' && v.value === ORIGIN) && JSON.stringify(pm).includes('{{token}}') && !JSON.stringify(pm).includes(JWT) && !JSON.stringify(pm).includes('sk_live_SECRET'));
  const ts = toTypes(model, { host: 'shop.example.com' });
  check('TypeScript : types de réponse et de requête', /export interface GetApiV1ProductsResponse/.test(ts) && /export interface PostApiV1CartRequest/.test(ts) && /qty: number;/.test(ts), ts.slice(0, 300));
  check('scrub : clés sensibles, JWT, Bearer', JSON.stringify(scrub({ token: 'x', a: { password: 'p', ok: 1 }, h: 'Bearer abc', j: JWT, n: 'visible' })) === JSON.stringify({ token: '[masqué]', a: { password: '[masqué]', ok: 1 }, h: '[masqué]', j: '[masqué]', n: 'visible' }));
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
