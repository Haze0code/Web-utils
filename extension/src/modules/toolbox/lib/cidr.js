// Network calculations: IPv4 / IPv6 CIDR, whether an address belongs to a range.
const v4 = (s) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s.trim());
  if (!m || m.slice(1).some((x) => +x > 255)) return null;
  return ((+m[1] << 24) | (+m[2] << 16) | (+m[3] << 8) | +m[4]) >>> 0;
};
const v4str = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');

function v6(s) {
  s = s.trim().toLowerCase();
  if (!/^[0-9a-f:.]+$/.test(s) || !s.includes(':')) return null;
  let tail = [];
  const mapped = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) {
    const n = v4(mapped[1]);
    if (n == null) return null;
    s = s.slice(0, -mapped[1].length) + ((n >>> 16).toString(16)) + ':' + ((n & 0xffff).toString(16));
  }
  const [head, rest, extra] = s.split('::');
  if (extra !== undefined) return null;
  const h = head ? head.split(':') : [];
  tail = rest !== undefined && rest ? rest.split(':') : [];
  const fill = rest === undefined ? 0 : 8 - h.length - tail.length;
  const groups = [...h, ...Array(Math.max(fill, 0)).fill('0'), ...tail];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.reduce((acc, g) => (acc << 16n) | BigInt('0x' + g), 0n);
}

function v6str(n) {
  const g = Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(16 * (7 - i))) & 0xffffn).toString(16));
  let best = [-1, 0];
  for (let i = 0; i < 8; ) {
    if (g[i] !== '0') { i++; continue; }
    let j = i;
    while (j < 8 && g[j] === '0') j++;
    if (j - i > best[1]) best = [i, j - i];
    i = j;
  }
  if (best[1] < 2) return g.join(':');
  return g.slice(0, best[0]).join(':') + '::' + g.slice(best[0] + best[1]).join(':');
}

const PRIVATE_V4 = [['10.0.0.0', 8, 'private (RFC 1918)'], ['172.16.0.0', 12, 'private (RFC 1918)'], ['192.168.0.0', 16, 'private (RFC 1918)'], ['127.0.0.0', 8, 'loopback'], ['169.254.0.0', 16, 'link-local'], ['100.64.0.0', 10, 'CGNAT (shared)'], ['224.0.0.0', 4, 'multicast'], ['0.0.0.0', 8, 'local network ("this network")']];

export function parseCidr(input) {
  const s = String(input || '').trim();
  const [addr, p] = s.split('/');
  if (v4(addr) != null) {
    const prefix = p === undefined ? 32 : Number(p);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) throw new Error('Invalid IPv4 prefix (0 to 32).');
    const ip = v4(addr);
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    const net = (ip & mask) >>> 0;
    const bcast = (net | (~mask >>> 0)) >>> 0;
    const total = 2 ** (32 - prefix);
    const usable = prefix >= 31 ? total : total - 2;
    const kind = PRIVATE_V4.find(([a, pr]) => { const mk = pr === 0 ? 0 : (0xffffffff << (32 - pr)) >>> 0; return ((net & mk) >>> 0) === ((v4(a) & mk) >>> 0); });
    return { family: 4, prefix, network: v4str(net), mask: v4str(mask), wildcard: v4str(~mask >>> 0), broadcast: prefix < 31 ? v4str(bcast) : '', first: v4str(prefix >= 31 ? net : net + 1), last: v4str(prefix >= 31 ? bcast : bcast - 1), total: String(total), usable: String(usable), kind: kind ? kind[2] : 'public', contains: (x) => { const n = v4(x); return n != null && ((n & mask) >>> 0) === net; } };
  }
  const ip6 = v6(addr);
  if (ip6 != null) {
    const prefix = p === undefined ? 128 : Number(p);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) throw new Error('Invalid IPv6 prefix (0 to 128).');
    const host = (1n << BigInt(128 - prefix)) - 1n;
    const net = ip6 & ~host & ((1n << 128n) - 1n);
    return { family: 6, prefix, network: v6str(net), first: v6str(net), last: v6str(net | host), total: (host + 1n).toString(), kind: '', contains: (x) => { const n = v6(x); return n != null && (n & ~host & ((1n << 128n) - 1n)) === net; } };
  }
  throw new Error('Invalid IP address. Examples: 192.168.1.10/24, 2001:db8::/32.');
}
