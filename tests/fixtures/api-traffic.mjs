// Simulated traffic of an online store: paginated REST, paths with identifiers, GraphQL, JWT, cookies, third-party call.
// Used by tests/api.mjs (Node) and by the test bench (injected into IndexedDB).
const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function fixture() {
  const JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', iss: 'https://auth.shop.example.com', aud: 'shop-api', scope: 'read write', exp: Math.floor(Date.now() / 1000) + 3600 })}.c2lnbmF0dXJl`;
let n = 0;
  const T0 = 1_800_000_000_000;
const recs = [];
const bodies = new Map();
const ORIGIN = 'https://shop.example.com';
function rec(method, path, status, { req, res, reqHeaders = {}, resHeaders = {}, mime = 'application/json', type = 'Fetch', ms = 80, host = 'shop.example.com', origin = ORIGIN } = {}) {
  const id = 'r' + ++n;
  recs.push({ id, method, url: origin + path, domain: host, topUrl: ORIGIN + '/', resourceType: type, status, mimeType: mime, requestHeaders: { accept: 'application/json', ...reqHeaders }, responseHeaders: { 'content-type': mime, ...resHeaders }, startedAt: T0 + n * 100, durationMs: ms, encodedLength: 500, hasRequestBody: !!req });
  if (req || res) bodies.set(id, { request: req ? { text: typeof req === 'string' ? req : JSON.stringify(req) } : undefined, response: res ? { text: typeof res === 'string' ? res : JSON.stringify(res) } : undefined });
}
const auth = { authorization: 'Bearer ' + JWT, 'x-csrf-token': 'abcd', cookie: 'session_id=abc; theme=dark' };
const prod = (i) => ({ id: i, name: 'Produit ' + i, price: 10 + i, created_at: '2026-03-0' + (1 + (i % 9)) + 'T09:00:00Z', stock: i % 2 ? 5 : null, category: i % 2 ? 'a' : 'b' });
for (let p = 1; p <= 4; p++) rec('GET', `/api/v1/products?page=${p}&limit=20`, 200, { reqHeaders: auth, res: { items: [prod(p), prod(p + 10), prod(p + 20), prod(p + 30)], total: 120, next: `/api/v1/products?page=${p + 1}` }, resHeaders: { 'x-ratelimit-limit': '100', 'x-ratelimit-remaining': String(99 - p), 'cache-control': 'max-age=60', etag: '"abc"' } });
for (const i of [101, 102, 103, 104, 105]) rec('GET', `/api/v1/products/${i}`, 200, { reqHeaders: auth, res: prod(i) });
rec('GET', '/api/v1/products/999', 404, { reqHeaders: auth, res: { error: 'not_found', message: 'Produit introuvable' } });
rec('POST', '/api/v1/cart', 201, { reqHeaders: { ...auth, 'content-type': 'application/json' }, req: { productId: 101, qty: 2 }, res: { cartId: 'c-1', items: 1 } });
rec('POST', '/api/v1/cart', 201, { reqHeaders: { ...auth, 'content-type': 'application/json' }, req: { productId: 102, qty: 1, coupon: 'PROMO' }, res: { cartId: 'c-1', items: 2 } });
rec('GET', '/api/v1/orders', 200, { reqHeaders: auth, res: [{ id: 1 }], resHeaders: { link: '</api/v1/orders?page=2>; rel="next"' } });
rec('GET', '/api/v1/users/3f2a5c1e-8b7d-4c6a-9e1f-0a2b3c4d5e6f', 200, { reqHeaders: auth, res: { id: '3f2a5c1e-8b7d-4c6a-9e1f-0a2b3c4d5e6f', email: 'zoe@example.com', token: 'sk_live_SECRET' } });
rec('POST', '/graphql', 200, { reqHeaders: { ...auth, 'content-type': 'application/json' }, req: { operationName: 'GetProduct', query: 'query GetProduct($id: ID!) { product(id: $id) { id name } }', variables: { id: '101' } }, res: { data: { product: { id: '101', name: 'x' } } } });
rec('POST', '/graphql', 200, { reqHeaders: { ...auth, 'content-type': 'application/json' }, req: { operationName: 'AddToCart', query: 'mutation AddToCart($i: Int!) { addToCart(item: $i) { ok } }', variables: { i: 1 } }, res: { data: { addToCart: { ok: true } } } });
rec('POST', '/auth/login', 200, { reqHeaders: { 'content-type': 'application/x-www-form-urlencoded' }, req: 'email=zoe%40example.com&password=hunter2', res: { ok: true }, resHeaders: { 'set-cookie': 'session_id=abc; Path=/; Secure; HttpOnly; SameSite=Lax' } });
rec('GET', '/api/v1/ping', 200, { res: { ok: true } });
for (const s of ['blue-shirt-xl-2024', 'red-hat-m-2025', 'green-coat-l-2026', 'black-bag-2027']) rec('GET', `/api/v1/articles/${s}`, 200, { reqHeaders: auth, res: { slug: s, title: s } });
rec('POST', '/collect?v=1', 200, { host: 'www.google-analytics.com', origin: 'https://www.google-analytics.com', type: 'Ping', mime: 'text/plain' });
rec('GET', '/static/app.js', 200, { type: 'Script', mime: 'text/javascript' });

  return { recs, bodies, JWT, ORIGIN };
}
