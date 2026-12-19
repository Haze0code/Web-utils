import { GROUPS } from './groups.js';

const ids = GROUPS.flatMap((g) => g.ids);
const groups = GROUPS.map((g) => g.id);
const valid = (values, allowed) => [...new Set(Array.isArray(values) ? values : [])].filter((id) => allowed.includes(id));
export const validTools = (values) => valid(values, ids);

export function normalizeLayout(value) {
  const raw = value || {};
  return {
    hidden: validTools(raw.hidden),
    order: [...new Set([...valid(raw.order, groups), ...groups])],
    collapsed: valid(raw.collapsed, groups),
    compact: raw.compact === true,
    recent: raw.recent !== false,
    drop: raw.drop !== false,
    shortcuts: raw.shortcuts !== false,
  };
}

export function move(list, id, delta) {
  const from = list.indexOf(id), to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return;
  list.splice(to, 0, list.splice(from, 1)[0]);
}

export function quickLaunch(favs, layout) {
  return layout.shortcuts ? favs.filter((id) => !layout.hidden.includes(id)).slice(0, 9) : [];
}

export function shortcutTarget(event, slots) {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat ||
      event.defaultPrevented || event.isComposing || event.target?.isContentEditable ||
      event.target?.closest?.('input, textarea, select, [role=textbox], [role=dialog], dialog')) return;
  // Physical keys work on AZERTY, including the unshifted accented characters.
  const key = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
  if (key) return slots[Number(key[1]) - 1];
}
