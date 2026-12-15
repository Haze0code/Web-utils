// Comparaison de textes ligne à ligne (plus longue sous-séquence commune).
const MAX_LINES = 3000;

export function lineDiff(a, b, { ignoreWhitespace = false, ignoreCase = false } = {}) {
  const A = a.split('\n');
  const B = b.split('\n');
  if (A.length > MAX_LINES || B.length > MAX_LINES) throw new Error(`Textes trop longs : ${MAX_LINES} lignes maximum de chaque côté.`);
  const norm = (s) => {
    let t = s;
    if (ignoreWhitespace) t = t.replace(/\s+/g, ' ').trim();
    if (ignoreCase) t = t.toLowerCase();
    return t;
  };
  const na = A.map(norm);
  const nb = B.map(norm);
  const n = A.length;
  const m = B.length;
  const w = m + 1;
  const L = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = na[i] === nb[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (na[i] === nb[j]) ops.push({ type: 'same', text: B[j], a: i + 1, b: j + 1 }), i++, j++;
    else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) ops.push({ type: 'del', text: A[i], a: i + 1 }), i++;
    else ops.push({ type: 'add', text: B[j], b: j + 1 }), j++;
  }
  while (i < n) ops.push({ type: 'del', text: A[i], a: ++i });
  while (j < m) ops.push({ type: 'add', text: B[j], b: ++j });
  return { ops, added: ops.filter((o) => o.type === 'add').length, removed: ops.filter((o) => o.type === 'del').length };
}
