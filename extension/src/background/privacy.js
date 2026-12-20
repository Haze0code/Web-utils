// Navigation redirects and DOM events can arrive out of order. Keep one original
// per source in session storage and only restore an exact match for the active tab.
const consent = 'consent:settings';
const log = 'consent:history';
const undoKey = (id, mode) => 'url-cleaner:undo:' + id + ':' + mode;
const undoKeys = (id) => ['navigation', 'dynamic', 'link'].map((mode) => undoKey(id, mode));
const host = (url) => /^https?:\/\//.test(url || '') ? new URL(url).hostname : '';

export function withSite(list = [], site, exclude) {
  if (!site || new URL('https://' + site).hostname !== site || site.length > 253) throw new Error('Invalid site');
  const sites = new Set(list);
  if (exclude) sites.add(site);
  else sites.delete(site);
  return [...sites];
}

export function setupPrivacy(api, history, configure) {
  const local = api.storage.local;
  const session = api.storage.session;
  const origin = api.runtime.getURL('');
  let pending = Promise.resolve();
  function remember(id, from, to, mode = 'navigation') {
    if (!session || !host(from) || from.length > 16384) return;
    const a = new URL(from), b = new URL(to);
    if (a.origin !== b.origin || a.pathname !== b.pathname || a.username || a.password || b.username || b.password) return;
    return session.set({ [undoKey(id, mode)]: { from, to, at: Date.now() } });
  }
  api.tabs.onRemoved.addListener((id) => session.remove([...undoKeys(id), 'consent:audit:' + id]).catch(() => {}));

  async function handle(msg, sender) {
    const tab = sender.tab;
    if (msg.type === 'url-cleaner:replaced') {
      if (!tab || tab.incognito || !host(sender.url) || !host(msg.from) || !host(msg.to) ||
          !['dynamic', 'link'].includes(msg.mode) || !Array.isArray(msg.removed) ||
          !msg.removed.every((field) => /^[\w.-]+$/.test(field))) return {};
      await remember(tab.id, msg.from, msg.to, msg.mode);
      await history.add([{ site: host(msg.from), removed: msg.removed }], msg.mode);
      return {};
    }
    if (msg.type === 'consent:site') {
      if (!tab) return {};
      const key = 'consent:audit:' + tab.id;
      const until = (await session.get(key))[key];
      if (until > Date.now()) return {};
      return { site: host(tab.url) };
    }
    if (msg.type === 'consent:decision') {
      const site = host(tab?.url);
      if (!site || tab.incognito || !['reject', 'necessary', 'save'].includes(msg.action)) return {};
      const values = await local.get([consent, log]);
      const settings = values[consent] || {};
      if (settings.history === false || settings.enabled === false || settings.until > Date.now() || settings.excluded?.includes(site)) return {};
      const entries = [{ site, action: msg.action, at: Date.now(), ...(msg.pending ? { pending: true } : {}) }, ...(values[log] || [])].slice(0, 100);
      await local.set({ [log]: entries });
      return {};
    }
    if (!sender.url?.startsWith(origin)) return {};
    if (msg.type === 'consent:forget') {
      const rows = (await local.get(log))[log] || [];
      const index = rows.findIndex(row => JSON.stringify(row) === JSON.stringify(msg.item));
      if (index !== -1) {
        rows.splice(index, 1);
        await local.set({ [log]: rows });
      }
      return {};
    }
    if (msg.type === 'consent:clear') {
      await local.remove(log);
      return {};
    }
    if (msg.type === 'consent:configure') {
      const settings = (await local.get(consent))[consent] || {};
      if (typeof msg.history === 'boolean') settings.history = msg.history;
      if (typeof msg.enabled === 'boolean') settings.enabled = msg.enabled;
      if (typeof msg.pause === 'boolean') settings.until = msg.pause ? Date.now() + 3600000 : 0;
      if (msg.site) settings.excluded = withSite(settings.excluded, msg.site, msg.exclude);
      await local.set({ [consent]: settings });
      return { settings };
    }
    if (msg.type === 'url-cleaner:undo') {
      const keys = undoKeys(msg.id);
      const [candidates, current] = await Promise.all([session.get(keys), api.tabs.get(msg.id)]);
      const old = Object.values(candidates).filter((entry) => entry.to === current.url)
        .sort((a, b) => b.at - a.at)[0];
      if (!old || !current.active || current.incognito) return { unavailable: true };
      const result = await configure({ site: host(old.from), exclude: true });
      await api.tabs.update(msg.id, { url: old.from });
      await session.remove(keys);
      return result;
    }
  }

  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== api.runtime.id || !['url-cleaner:replaced', 'url-cleaner:undo',
      'consent:site', 'consent:decision', 'consent:configure', 'consent:forget', 'consent:clear'].includes(msg?.type)) return false;
    const action = pending.then(() => handle(msg, sender));
    pending = action.catch(() => {});
    action.then(reply, () => reply({ error: 'Action unavailable in this tab.' }));
    return true;
  });
  return remember;
}
