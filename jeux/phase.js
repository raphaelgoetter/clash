// ============================================================
// phase.js : phase d'ouverture de Kévina sur son serveur (sans dépendance).
// Chaque bloc de jeux s'ouvre à une phase ; un bloc fermé n'a ni cron
// public (scripts arrêtés par arreterSiFerme), ni commande enregistrée
// (scripts/registerCommands.js), ni interaction servie (jeux/api/discord.js,
// sauf dans le salon de test). Voir « Phase d'ouverture » dans
// jeux/CONTRIBUTING.md.
// ============================================================

// Phase en cours : 1 = duels seuls, 2 = + Pokédex, 3 = tout ouvert.
export const PHASE = 3;

// Phase à partir de laquelle chaque bloc est ouvert.
export const OUVERTURE = {
  duels: 1,
  pokedex: 2,
  // Mini-jeux hebdomadaires, Cache-cache, /mini-jeux (passeport, stats,
  // records des duels), /mini-jeux-champions, Boss et récap de la semaine
  minijeux: 3,
  // Mario Clash, Pont du Troll, Coffre, Carte au trésor, Meow
  speciaux: 3,
};

export function blocOuvert(bloc, phase = PHASE) {
  if (!Object.hasOwn(OUVERTURE, bloc)) throw new Error(`Bloc de jeux inconnu : ${bloc}`);
  return phase >= OUVERTURE[bloc];
}

// Garde des scripts de publication : en public, un bloc fermé arrête le
// script sans erreur (le cron reste vert). Le salon de test reste ouvert.
export function arreterSiFerme(bloc, { estPublic = true } = {}) {
  if (!estPublic || blocOuvert(bloc)) return;
  console.log(`Phase ${PHASE} : bloc « ${bloc} » fermé (ouverture en phase ${OUVERTURE[bloc]}), rien à publier.`);
  process.exit(0);
}
