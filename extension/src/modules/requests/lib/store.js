// Persistance dans chrome.storage.local : historique (50 derniers envois), requêtes enregistrées, variables.
const MAX_HISTORY = 50;
const KEYS = { history: 'requests:history', saved: 'requests:saved', vars: 'requests:vars', draft: 'requests:draft', pending: 'requests:pending', envs: 'requests:envs' };

const read = async (key, fallback) => {
  const r = await chrome.storage.local.get(key);
  return r[key] ?? fallback;
};
const write = (key, value) => chrome.storage.local.set({ [key]: value });

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const getHistory = () => read(KEYS.history, []);
export async function addHistory(draft, result) {
  const list = await getHistory();
  list.unshift({ id: newId(), at: Date.now(), draft, status: result.status ?? null, ms: result.ms ?? null, size: result.size ?? null, error: result.error || '' });
  await write(KEYS.history, list.slice(0, MAX_HISTORY));
}
export const clearHistory = () => write(KEYS.history, []);

export const getSaved = () => read(KEYS.saved, []);
export async function saveDraft(draft) {
  const list = await getSaved();
  const copy = { ...draft, id: draft.id || newId(), savedAt: Date.now() };
  const i = list.findIndex((x) => x.id === copy.id);
  if (i >= 0) list[i] = copy;
  else list.unshift(copy);
  await write(KEYS.saved, list);
  return copy;
}
export async function deleteSaved(id) {
  await write(KEYS.saved, (await getSaved()).filter((x) => x.id !== id));
}

// Environnements : plusieurs jeux de variables ({{base}}, {{token}}…), un seul actif à la fois.
// Les anciennes variables (requests:vars) deviennent l'environnement « Défaut ».
export async function getEnvs() {
  let e = await read(KEYS.envs, null);
  if (!e || !e.list) {
    e = { active: 'Défaut', list: { Défaut: await read(KEYS.vars, {}) } };
    await write(KEYS.envs, e);
  }
  if (!e.list[e.active]) e.active = Object.keys(e.list)[0] || 'Défaut';
  if (!e.list[e.active]) e.list[e.active] = {};
  return e;
}
export const saveEnvs = (e) => write(KEYS.envs, e);
export const getVars = async () => { const e = await getEnvs(); return e.list[e.active]; };
export async function setVars(v) { const e = await getEnvs(); e.list[e.active] = v; await saveEnvs(e); }
export async function addSavedMany(drafts) {
  const list = await getSaved();
  const ids = new Set(list.map((x) => x.id));
  await write(KEYS.saved, [...drafts.filter((d) => !ids.has(d.id)).map((d) => ({ ...d, savedAt: Date.now() })), ...list]);
}

/** Dernier brouillon en cours d'édition, restauré à la réouverture du panneau. */
export const getDraft = () => read(KEYS.draft, null);
export const setDraft = (d) => write(KEYS.draft, d);

/** Brouillon déposé par un autre module (ex. Trafic) ; lu une seule fois. */
export const setPending = (d) => write(KEYS.pending, d);
export async function takePending() {
  const d = await read(KEYS.pending, null);
  if (d) await chrome.storage.local.remove(KEYS.pending);
  return d;
}
