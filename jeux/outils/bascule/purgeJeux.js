// ============================================================
// purgeJeux.js : remise à zéro des clés Redis des jeux de Kévina (bascule
// vers un autre serveur), sans toucher à TrustRoyale, qui partage la base.
// Script : purgeRedis.mjs (même dossier). Tests : purgeJeux.test.js.
//
// Chaque clé est classée par son préfixe (texte avant le premier « : ») :
// - « garder » : TrustRoyale, compteurs de quotas partagés, ce que les jeux
//   gardent d'un serveur à l'autre (anti-répétition de Fortune Bredele,
//   mots du Petit Bac validés à la main) ;
// - « effacer » : préfixe connu d'un jeu (actuel ou supprimé) ;
// - « inconnue » : ni l'un ni l'autre, jamais effacée, seulement signalée.
// ============================================================

// Préfixes de TrustRoyale et compteurs de quotas (partagés par les deux bots).
export const PREFIXES_GARDES = new Set([
  "predictions",
  "dedup",
  "snapshots",
  "clancache",
  "memberbaseline",
  "blacklist",
  "discordlinks",
  "matchupPerf",
  "membernotifications",
  "warDecksImage",
  "quota",
  // Jeux : gardés d'un serveur à l'autre
  "bredele",
]);

// Clés exactes gardées dans un préfixe effacé.
export const CLES_GARDEES = new Set([
  "bacduel:ajouts", // mots du Petit Bac acceptés à la main
]);
// Motifs de clés gardées dans un préfixe effacé : tampon Fortune Bredele du
// passeport (bredele ouverts sur Alsace Commu avant la bascule ; /bredele
// n'est pas ouvert ailleurs).
export const MOTIFS_GARDES = [/^passeport:\d+:[^:]+:bredele$/];

// Préfixes des jeux, actuels et supprimés (anciennes clés restées en base).
export const PREFIXES_JEUX = new Set([
  // Mini-jeux hebdomadaires, alternance des groupes, Cache-cache
  "frame",
  "synopsis",
  "pendu",
  "pelemele",
  "zoom",
  "zoom2",
  "platpays",
  "trivia",
  "triviageek",
  "intrus",
  "sekoidon",
  "yeux",
  "cachecache",
  "jeuxvisuels",
  "jeuxdelettres",
  "jeuxculture",
  "jeuxclash",
  "jeuxaveugle",
  // Passeport, récap de la semaine, Boss
  "passeport",
  "hebdo",
  "recapsemaine",
  "boss",
  // Jeux spéciaux et Pokédex
  "pokedex",
  "marioclash",
  "meow",
  "pont",
  "coffre",
  "tresor",
  // Duels
  "blackjackduel",
  "gobeletduel",
  "grilleduel",
  "quatreduel",
  "puntoduel",
  "friseduel",
  "potatoduel",
  "bacduel",
  "penduduel",
  // Jeux supprimés
  "anagram",
  "aventure",
  "blindroyale",
  "bossraid",
  "concept",
  "draftduel",
  "elixirduel",
  "goblinhunters",
  "lajustecarte",
  "mascaradeduel",
  "motlepluslong",
  "palette",
  "pilepoilduel",
  "poll",
  "quiestce",
  "quiz",
  "robinson",
  "sixduel",
  "tamagotchi",
  "tourneboulduel",
]);

const prefixeDe = (cle) => cle.split(":")[0];

/** Pure : « garder », « effacer » ou « inconnue ». */
export function classerCle(cle) {
  if (CLES_GARDEES.has(cle)) return "garder";
  if (MOTIFS_GARDES.some((motif) => motif.test(cle))) return "garder";
  const prefixe = prefixeDe(cle);
  if (PREFIXES_GARDES.has(prefixe)) return "garder";
  if (PREFIXES_JEUX.has(prefixe)) return "effacer";
  return "inconnue";
}

/** Pure : clés classées, et nombre de clés par préfixe dans chaque classe. */
export function classerCles(cles) {
  const classes = { garder: [], effacer: [], inconnue: [] };
  for (const cle of cles) classes[classerCle(cle)].push(cle);
  const parPrefixe = (liste) => {
    const n = {};
    for (const cle of liste) n[prefixeDe(cle)] = (n[prefixeDe(cle)] ?? 0) + 1;
    return Object.fromEntries(
      Object.entries(n).sort(([a], [b]) => a.localeCompare(b)),
    );
  };
  return {
    ...classes,
    resume: {
      garder: parPrefixe(classes.garder),
      effacer: parPrefixe(classes.effacer),
      inconnue: parPrefixe(classes.inconnue),
    },
  };
}

/** Toutes les clés de la base (SCAN par lots). */
export async function listerCles(redis) {
  const cles = new Set();
  let curseur = "0";
  do {
    const [suivant, lot] = await redis.scan(curseur, {
      match: "*",
      count: 1000,
    });
    for (const cle of lot) cles.add(cle);
    curseur = String(suivant);
  } while (curseur !== "0");
  return [...cles].sort();
}

/**
 * Purge des jeux : classe toutes les clés, puis efface celles des jeux si
 * `ecrire` (par lots de 100). Renvoie le classement et le nombre effacé.
 */
export async function purgerJeux(redis, { ecrire = false } = {}) {
  const classement = classerCles(await listerCles(redis));
  let effacees = 0;
  if (ecrire) {
    for (let i = 0; i < classement.effacer.length; i += 100) {
      effacees += await redis.del(...classement.effacer.slice(i, i + 100));
    }
  }
  return { ...classement, effacees };
}
