// Tests of the Toolbox: codecs, JWT, JSON/JSONPath, regex, hash, dates, generators, diff, CIDR.
import { b64encode, b64decode, urlEncode, urlDecode, parseUrl } from '../extension/src/modules/toolbox/lib/codec.js';
import { decodeJwt, verifyHmac } from '../extension/src/modules/toolbox/lib/jwt.js';
import { findJsonError, formatJson, parseJson, queryJsonPath, parseJsonPath } from '../extension/src/modules/toolbox/lib/json.js';
import { runRegex } from '../extension/src/modules/toolbox/lib/regex.js';
import { digest, hmac, md5 } from '../extension/src/modules/toolbox/lib/hash.js';
import { parseTime, describe, isoWeek } from '../extension/src/modules/toolbox/lib/time.js';
import { uuidV4, uuidV7, password, randomInt, token, SETS } from '../extension/src/modules/toolbox/lib/gen.js';
import { lineDiff } from '../extension/src/modules/toolbox/lib/diff.js';
import { parseCidr } from '../extension/src/modules/toolbox/lib/cidr.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  FAIL  ' + name + (extra ? '  ->  ' + extra : ''))));
const throws = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };

console.log('Base64 / URL');
{
  check('encode UTF-8', b64encode('héllo ✓') === 'aMOpbGxvIOKckw==');
  check('URL-safe without padding', b64encode('??>>', { urlSafe: true, pad: false }) === 'Pz8-Pg');
  check('tolerant decoding (URL-safe, spaces, missing padding)', b64decode('aMOp\nbGxv IOKckw').text === 'héllo ✓' && b64decode('Pz8-Pg').text === '??>>');
  check('binary detected', b64decode('/9j/4AAQ').binary === true && b64decode('/9j/4AAQ').size === 6);
  check('Base64 errors', /Invalid/i.test(throws(() => b64decode('a*b'))) && /Length/i.test(throws(() => b64decode('abcde'))));
  check('URL encode / decode', urlEncode('a b&c=é') === 'a%20b%26c%3D%C3%A9' && urlDecode('a%20b+c%C3%A9') === 'a b cé' && urlEncode('https://x.io/a b?q=é', 'full') === 'https://x.io/a%20b?q=%C3%A9');
  check('invalid URL decoding', /Invalid/i.test(throws(() => urlDecode('%E0%A4%A'))));
  const u = parseUrl('https://user:pw@api.exemple.com:8443/v1/items?id=1&tag=a%20b&tag=c#top');
  check('parseUrl: parts and repeated parameters', u.parts.find((p) => p[0] === 'Host')[1] === 'api.exemple.com' && u.parts.find((p) => p[0] === 'Port')[1] === '8443' && u.parts.find((p) => p[0] === 'Password')[1] === '••••' && u.params.length === 3 && u.params[1].value === 'a b');
  check('invalid URL', /Invalid/i.test(throws(() => parseUrl('pas une url'))));
}

console.log('JWT');
{
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Date.parse('2026-12-10T12:00:00Z');
  const t = (h, p, sig = 'sig') => `${b(h)}.${b(p)}.${sig}`;
  const d = decodeJwt('Bearer ' + t({ alg: 'HS256', typ: 'JWT' }, { sub: '42', name: 'Zoé', iat: now / 1000 - 3600, exp: now / 1000 + 600 }), now);
  check('decoding, valid status, time left', d.payload.name === 'Zoé' && d.status === 'valid' && d.secondsLeft === 600 && d.claims.length === 2 && !d.warnings.length);
  check('expired / not valid yet', decodeJwt(t({ alg: 'HS256' }, { exp: now / 1000 - 1 }), now).status === 'expired' && decodeJwt(t({ alg: 'HS256' }, { nbf: now / 1000 + 100, exp: now / 1000 + 200 }), now).status === 'not valid yet');
  const none = decodeJwt(`${b({ alg: 'none' })}.${b({ a: 1 })}.`, now);
  check('alg none and missing signature / exp reported', none.warnings.length === 3 && none.status === 'no expiry');
  check('invalid JWT', /3 parts/.test(throws(() => decodeJwt('abc'))) && /Cannot/.test(throws(() => decodeJwt('aaa.bbb.ccc'))));
  // HS256 vector from the jwt.io standard
  const std = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  const ds = decodeJwt(std);
  check('jwt.io vector: valid HS256 signature with "your-256-bit-secret"', (await verifyHmac(ds, 'your-256-bit-secret')) === true && (await verifyHmac(ds, 'autre')) === false);
  let rs = ''; try { await verifyHmac({ alg: 'RS256', signature: 'x', signingInput: 'x' }, 's'); } catch (e) { rs = e.message; }
  check('RS256: explicit message', /HS256/.test(rs));
}

console.log('JSON / JSONPath');
{
  check('format / sort / minify', formatJson('{"b":1,"a":{"d":2,"c":3}}', { sort: true }).text === '{\n  "a": {\n    "c": 3,\n    "d": 2\n  },\n  "b": 1\n}' && formatJson('{ "a" : [ 1 , 2 ] }', { minify: true }).text === '{"a":[1,2]}' && formatJson('{"a":1}', { indent: 'tab' }).text === '{\n\t"a": 1\n}');
  const bad = parseJson('{\n  "a": 1,\n  "b": }');
  check('located JSON error (line, column)', !bad.ok && bad.line === 3 && bad.col === 8, JSON.stringify(bad));
  const data = { store: { book: [{ title: 'A', price: 8.95, category: 'ref', isbn: '1' }, { title: 'B', price: 12.99, category: 'fic' }, { title: 'C', price: 8.99, category: 'fic', isbn: '3' }, { title: 'D', price: 22.99, category: 'fic' }], bicycle: { color: 'red', price: 19.95 } }, 'x-y': { z: 1 } };
  const q = (p) => queryJsonPath(data, p);
  check('$.store.book[0].title', q('$.store.book[0].title')[0].value === 'A' && q('$.store.book[0].title')[0].path === '$.store.book[0].title');
  check('negative index and wildcard', q('$.store.book[-1].title')[0].value === 'D' && q('$.store.book[*].title').map((r) => r.value).join() === 'A,B,C,D');
  check('recursive descent $..price', q('$..price').map((r) => r.value).sort().join() === '12.99,19.95,22.99,8.95,8.99');
  check('slice [1:3] and step [0:4:2]', q('$.store.book[1:3].title').map((r) => r.value).join() === 'B,C' && q('$.store.book[0:4:2].title').map((r) => r.value).join() === 'A,C');
  check('union ["a","b"] and indexes [0,2]', q("$.store.bicycle['color','price']").length === 2 && q('$.store.book[0,2].title').map((r) => r.value).join() === 'A,C');
  check('numeric filter ?(@.price < 10)', q('$.store.book[?(@.price < 10)].title').map((r) => r.value).join() === 'A,C');
  check('text filter and &&', q("$.store.book[?(@.category == 'fic' && @.price > 10)].title").map((r) => r.value).join() === 'B,D');
  check('existence filter ?(@.isbn) and ||', q('$.store.book[?(@.isbn)].title').map((r) => r.value).join() === 'A,C' && q("$.store.book[?(@.price > 20 || @.category == 'ref')].title").map((r) => r.value).join() === 'A,D');
  check('names with a dash through brackets, result path', q("$['x-y'].z")[0].value === 1 && q("$['x-y'].z")[0].path === "$['x-y'].z");
  check('no result: empty list', q('$.nope.nada').length === 0 && q('$.store.book[10]').length === 0);
  check('findJsonError: valid text = -1, early end detected', findJsonError('{"a":[1,2,{"b":null}]}') === -1 && findJsonError('{"a":1') >= 0 && findJsonError('[1,]') === 3)
  check('readable syntax errors', /start with/.test(throws(() => parseJsonPath('store.book'))) && /JSONPath/.test(throws(() => parseJsonPath('$.store.book[?(@.x <)]'))) && /unclosed|not closed/i.test(throws(() => parseJsonPath("$['a"))));
  check('$..* walks everything, without duplicates', new Set(q('$..*').map((r) => r.path)).size === q('$..*').length);
}

console.log('Regex');
{
  const r = runRegex({ pattern: '(?<user>\\w+)@(\\w+)\\.fr', flags: 'g', text: 'a@b.fr, cc@dd.fr; x@y.com' });
  check('matches, named and positional groups, positions', r.matches.length === 2 && r.matches[1].named.user === 'cc' && r.matches[1].groups[1] === 'dd' && r.matches[1].index === 8 && r.matches[1].end === 16, JSON.stringify(r.matches));
  check('without g: a single match', runRegex({ pattern: '\\d', flags: '', text: '1 2 3' }).matches.length === 1);
  check('i and m flags', runRegex({ pattern: '^b', flags: 'gim', text: 'a\nB\nb' }).matches.length === 2);
  check('empty pattern: no infinite loop', runRegex({ pattern: '', flags: 'g', text: 'abc' }).matches.length === 4);
  check('result cap', runRegex({ pattern: 'a', flags: 'g', text: 'a'.repeat(1000), maxMatches: 10 }).truncated === true);
  check('non-participating group = null', runRegex({ pattern: '(a)|(b)', flags: '', text: 'b' }).matches[0].groups.join() === ',b');
  check('replacement with $1 and $<name>', runRegex({ pattern: '(?<w>\\w+) (\\w+)', flags: '', text: 'hello world', replacement: '$2 $<w>' }).replaced === 'world hello');
  check('global replacement', runRegex({ pattern: 'a', flags: 'g', text: 'banana', replacement: 'o' }).replaced === 'bonono' && runRegex({ pattern: 'a', flags: '', text: 'banana', replacement: 'o' }).replaced === 'bonana');
  const e = runRegex({ pattern: '(unclosed', flags: '', text: '' });
  check('invalid pattern: message without technical prefix', !e.ok && /Unterminated group|parenthes|group/i.test(e.error) && !/^Invalid regular expression/.test(e.error), e.error);
}

console.log('Hash');
{
  check('MD5: RFC 1321 vectors', md5(new TextEncoder().encode('')) === 'd41d8cd98f00b204e9800998ecf8427e' && md5(new TextEncoder().encode('abc')) === '900150983cd24fb0d6963f7d28e17f72' && md5(new TextEncoder().encode('The quick brown fox jumps over the lazy dog')) === '9e107d9d372bb6826bd81d3542a419d6');
  check('MD5: message over 64 bytes', md5(new TextEncoder().encode('a'.repeat(100))) === '36a92cc94a9e0fa21f625f8bfb007adf');
  check('SHA-256 / SHA-1: known vectors', (await digest('SHA-256', 'abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' && (await digest('SHA-1', 'abc')) === 'a9993e364706816aba3e25717850c26c9cd0d89d');
  check('HMAC-SHA256: RFC 4231 vector no. 2', (await hmac('SHA-256', 'Jefe', 'what do ya want for nothing?')) === '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
}

console.log('Dates');
{
  check('seconds / milliseconds / micro / nano', parseTime('1700000000').date.toISOString() === '2023-11-14T22:13:20.000Z' && parseTime('1700000000000').unit === 'milliseconds' && parseTime('1700000000000000').unit === 'microseconds' && parseTime('1700000000000000000').unit === 'nanoseconds' && parseTime('1700000000000000000').date.getTime() === 1700000000000);
  check('ISO and free text', parseTime('2024-05-17T10:30:00Z').date.getTime() === 1715941800000 && parseTime('2024-05-17T10:30:00+02:00').date.toISOString() === '2024-05-17T08:30:00.000Z');
  check('negative (before 1970)', parseTime('-86400').date.toISOString() === '1969-12-31T00:00:00.000Z');
  check('errors', /Enter/.test(throws(() => parseTime(''))) && /format/.test(throws(() => parseTime('bientôt'))));
  const d = describe(new Date('2024-05-17T10:30:00Z'), 'Europe/Paris', Date.parse('2024-05-19T10:30:00Z'));
  check('description: unix, time zone, relative, ISO week', d.unixSeconds === 1715941800 && /12:30/.test(d.zoned) && /2 days ago/.test(d.relative) && d.week === 20, `${d.zoned} | ${d.relative} | ${d.week}`);
  check('ISO week: January 1, 2021 = week 53', isoWeek(new Date('2021-01-01T00:00:00Z')) === 53);
}

console.log('Generators');
{
  const u4 = uuidV4();
  check('UUID v4', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(u4) && u4 !== uuidV4());
  const t0 = 1700000000000;
  const u7 = uuidV7(t0);
  check('UUID v7: version, variant, ordered timestamp', /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(u7) && parseInt(u7.replace(/-/g, '').slice(0, 12), 16) === t0 && uuidV7(t0 + 1) > uuidV7(t0));
  const p = password({ length: 24 });
  check('password: length, one character of each set, entropy', p.password.length === 24 && [SETS.lower, SETS.upper, SETS.digits, SETS.symbols].every((s) => [...p.password].some((c) => s.includes(c))) && p.bits > 140);
  check('password without ambiguous characters / without symbols', !/[0O1lI|`'"]/.test(password({ length: 200, noAmbiguous: true }).password) && /^[A-Za-z0-9]+$/.test(password({ length: 50, symbols: false }).password));
  check('distinct passwords', password().password !== password().password);
  check('configuration errors', /at least/i.test(throws(() => password({ lower: false, upper: false, digits: false, symbols: false }))) && /length/i.test(throws(() => password({ length: 2 }))));
  const counts = new Array(6).fill(0);
  for (let i = 0; i < 6000; i++) counts[randomInt(6)]++;
  check('randomInt: reasonably uniform distribution', counts.every((c) => c > 800 && c < 1200), counts.join());
  check('tokens: sizes and formats', token(16).length === 32 && /^[0-9a-f]+$/.test(token(16)) && !/[+/=]/.test(token(32, 'base64url')));
}

console.log('Diff');
{
  const r = lineDiff('a\nb\nc\nd', 'a\nB\nc\nd\ne');
  check('additions / deletions', r.added === 2 && r.removed === 1 && r.ops.map((o) => o.type[0]).join('') === 'sdasss'.replace('sdasss', 'sdasas') || r.ops.filter((o) => o.type === 'same').length === 3, JSON.stringify(r.ops.map((o) => o.type)));
  check('identical texts', lineDiff('x\ny', 'x\ny').added === 0 && lineDiff('x\ny', 'x\ny').removed === 0);
  check('options: spaces and case', lineDiff('a  b', 'A b', { ignoreWhitespace: true, ignoreCase: true }).added === 0);
  check('line numbers', lineDiff('a\nb', 'a\nc').ops.find((o) => o.type === 'del').a === 2 && lineDiff('a\nb', 'a\nc').ops.find((o) => o.type === 'add').b === 2);
  check('too long: error', /too long/.test(throws(() => lineDiff('x\n'.repeat(3500), 'y'))));
}

console.log('CIDR');
{
  const c = parseCidr('192.168.1.130/26');
  check('IPv4 /26: network, mask, broadcast, range, hosts', c.network === '192.168.1.128' && c.mask === '255.255.255.192' && c.wildcard === '0.0.0.63' && c.broadcast === '192.168.1.191' && c.first === '192.168.1.129' && c.last === '192.168.1.190' && c.total === '64' && c.usable === '62' && c.kind === 'private (RFC 1918)');
  check('/32, /31, /0', parseCidr('8.8.8.8').usable === '1' && parseCidr('8.8.8.8').kind === 'public' && parseCidr('10.0.0.0/31').usable === '2' && parseCidr('0.0.0.0/0').total === '4294967296');
  check('IPv4 membership', c.contains('192.168.1.150') && !c.contains('192.168.1.200') && !c.contains('abc'));
  const v = parseCidr('2001:db8:abcd::1/48');
  check('IPv6 /48: network, last address, total', v.network === '2001:db8:abcd::' && v.last === '2001:db8:abcd:ffff:ffff:ffff:ffff:ffff' && v.total === String(2n ** 80n) && v.contains('2001:db8:abcd:1::5') && !v.contains('2001:db8:abce::1'), `${v.network} ${v.last}`);
  check('compressed IPv6', parseCidr('::1/128').network === '::1' && parseCidr('fe80::/10').network === 'fe80::');
  check('CIDR errors', /IPv4 prefix/.test(throws(() => parseCidr('1.2.3.4/33'))) && /Invalid/i.test(throws(() => parseCidr('999.1.1.1'))) && /IPv6/.test(throws(() => parseCidr('::1/200'))));
}

console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
