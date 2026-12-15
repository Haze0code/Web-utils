// Passes data from one tool to another in the panel (files, texts, images). In memory: nothing is written to disk.
const box = new Map();

export const give = (id, payload) => void box.set(id, payload);

/** Takes and clears what is waiting for the tool. */
export function take(id) {
  const v = box.get(id) || null;
  box.delete(id);
  return v;
}

/** Drops the data, then opens the tool. */
export function sendTo(ctx, id, payload) {
  give(id, payload);
  ctx.open(id);
}
