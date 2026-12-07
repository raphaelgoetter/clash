// Bouton 🔁 Rejouer des récapitulatifs de fin de duel : relance le même
// duel, avec les mêmes options, pour la personne qui clique (rôle MINI-JEUX
// vérifié comme pour la commande).
//
// custom_id `<préfixe>_rejouer:<option>=<valeur>…`, par exemple
// `quatreduel_rejouer:adversaire=1v1` ou
// `blackjackduel_rejouer:adversaire=bot:manches=10`. Le routeur des duels le
// convertit en commande slash équivalente (`commandeRejouer()`), puis la
// traite exactement comme si la commande avait été tapée.

// Préfixe des custom_id du duel → nom de sa commande slash
export const COMMANDES_REJOUER = {
  blackjackduel: "blackjack",
  gobeletduel: "gobelet",
  grilleduel: "bang",
  quatreduel: "quatre",
  puntoduel: "punto",
  friseduel: "frise",
  potatoduel: "potato",
  bacduel: "bac",
  penduduel: "pendu",
};

export function boutonRejouer(prefixe, options = {}) {
  const suite = Object.entries(options)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `:${k}=${v}`)
    .join("");
  // Vert (style 3), comme le bouton Jouer des lobbys
  return { type: 2, style: 3, label: "Rejouer", emoji: { name: "🔁" }, custom_id: `${prefixe}_rejouer${suite}` };
}

// Clic sur 🔁 Rejouer → interaction de commande slash équivalente (mêmes
// membre, salon et jeton), ou null si ce n'est pas un bouton Rejouer.
export function commandeRejouer(body) {
  if (body?.type !== 3 || typeof body.data?.custom_id !== "string") return null;
  const [action, ...args] = body.data.custom_id.split(":");
  const prefixe = action.endsWith("_rejouer") ? action.slice(0, -"_rejouer".length) : null;
  const name = prefixe ? COMMANDES_REJOUER[prefixe] : null;
  if (!name) return null;
  const options = args
    .map((a) => a.split("="))
    .filter(([k, v]) => k && v !== undefined)
    .map(([k, v]) => ({ name: k, type: 3, value: /^\d+$/.test(v) ? Number(v) : v }));
  return { ...body, type: 2, data: { name, type: 1, options } };
}
