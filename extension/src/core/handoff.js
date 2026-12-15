// Passage de données d'un outil à l'autre dans le panneau (fichiers, textes, images). En mémoire : rien n'est écrit sur le disque.
const box = new Map();

export const give = (id, payload) => void box.set(id, payload);

/** Récupère et efface ce qui attend l'outil. */
export function take(id) {
  const v = box.get(id) || null;
  box.delete(id);
  return v;
}

/** Dépose puis ouvre l'outil. */
export function sendTo(ctx, id, payload) {
  give(id, payload);
  ctx.open(id);
}
