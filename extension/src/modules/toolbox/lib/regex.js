// Regular expression tester. It runs in a Worker with a maximum delay: a pathological pattern
// (catastrophic backtracking) cannot freeze the panel.
export const FLAGS = [['g', 'global'], ['i', 'case-insensitive'], ['m', 'multiline'], ['s', 'dot = newline'], ['u', 'unicode']];

export function runRegex({ pattern, flags = '', text = '', replacement = null, maxMatches = 500 }) {
  let re;
  try {
    re = new RegExp(pattern, [...new Set(flags)].join(''));
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).replace(/^Invalid regular expression: /, '') };
  }
  const global = re.global || re.sticky;
  const matches = [];
  let m;
  let truncated = false;
  re.lastIndex = 0;
  while ((m = re.exec(text))) {
    if (matches.length >= maxMatches) {
      truncated = true;
      break;
    }
    matches.push({ index: m.index, end: m.index + m[0].length, text: m[0], groups: m.slice(1).map((g) => (g === undefined ? null : g)), named: m.groups ? { ...m.groups } : {} });
    if (!global) break;
    if (m[0] === '') re.lastIndex++;
  }
  const out = { ok: true, matches, truncated };
  if (replacement != null) {
    try {
      out.replaced = text.replace(new RegExp(pattern, re.flags), replacement);
    } catch (e) {
      out.replaceError = String((e && e.message) || e);
    }
  }
  return out;
}

/** Runs runRegex in a Worker; beyond the delay, the Worker is killed. */
export function runRegexSafe(args, { timeoutMs = 1500 } = {}) {
  return new Promise((resolve) => {
    let worker;
    try {
      worker = new Worker(new URL('./regex-worker.js', import.meta.url), { type: 'module' });
    } catch {
      return resolve(runRegex(args)); // Worker unavailable: direct run (no protection)
    }
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ ok: false, timeout: true, error: 'Timed out: this pattern seems to cause catastrophic backtracking (for example nested quantifiers such as (a+)+).' });
    }, timeoutMs);
    worker.onmessage = (e) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      clearTimeout(timer);
      worker.terminate();
      resolve({ ok: false, error: e.message || 'Error in the regular expression engine.' });
    };
    worker.postMessage(args);
  });
}
