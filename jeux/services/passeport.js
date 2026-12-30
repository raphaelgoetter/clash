// ============================================================
// passeport.js — Passeport mensuel des mini-jeux (bouton « 🛂 Mon
// passeport » de /kevina) : registre de ce que chaque joueur a fait dans
// le mois et calcul de ses tampons.
//
// Le mois est celui de l'action (`seasonIdForDate(now)`, heure de Paris),
// pas celui de la manche : une manche publiée fin novembre et jouée le
// 2 décembre compte pour décembre.
//
// Tient aussi le registre de la semaine (clés `hebdo:*`), lu par le récap
// hebdomadaire du salon général (recapSemaine.js).
//
// Les écritures ne lèvent jamais : un incident Redis ne doit pas casser le
// jeu qui les appelle. Rien de ce qui se joue dans le salon de test n'est
// écrit (passeport comme récap hebdomadaire) : voir salonInteraction.js.
// ============================================================

import { Redis } from "@upstash/redis";
import { estSalonTest } from "../salonInteraction.js";
import { seasonIdForDate, semaineDe } from "./saison.js";
import { PREMIERE_SAISON_SERVEUR } from "../serveur.js";

// Conservation des registres : la saison, le Boss du mois suivant, et une
// marge pour les consultations.
const TTL_SECONDES = 120 * 24 * 3600;

// Tampons du mois.
export const OBJECTIFS = { jeux: 5, manches: 12, kevina: 2, bredele: 10 };
// Tampon Fortune Bredele : à partir de la bascule vers Alsace Commu
// (/bredele n'est pas ouvert sur La Resistance) ; avant, pas de tampon.
export const PREMIERE_SAISON_BREDELE = 140;
// Objectifs allégés d'une saison (jeu spécial et quête du mois inchangés).
const OBJECTIFS_ALLEGES = {
  // Novembre 2026 : entamé quand le passeport est arrivé
  138: { jeux: 3, manches: 5, kevina: 1 },
  // Janvier 2027 : bascule de Kévina vers Alsace Commu vers le 6, nouveaux
  // joueurs et mois entamé
  140: { jeux: 4, manches: 8, kevina: 1, bredele: 6 },
};

/** Pure : objectifs des tampons de la saison `seasonId` (`bredele` null :
 * pas de tampon Fortune Bredele). */
export function objectifsDe(seasonId) {
  const objectifs = { ...OBJECTIFS, ...OBJECTIFS_ALLEGES[seasonId] };
  if (seasonId < PREMIERE_SAISON_BREDELE) objectifs.bredele = null;
  return objectifs;
}

// Quête du mois (5e tampon) : gagner un duel du jeu du mois, contre Kévina
// ou en 1v1. Rotation dans cet ordre à partir de la première saison du
// serveur (PREMIERE_SAISON_SERVEUR de jeux/serveur.js) = Frise.
// Seulement des duels où la victoire est nette (pas Blackjack ni Gobelet en
// solo) ; Pendu : 1v1 seulement (le solo n'oppose personne).
export const QUETES_DU_MOIS = [
  { jeu: "frise", libelle: "Gagner un duel de Frise (/frise)" },
  { jeu: "punto", libelle: "Gagner un duel de Punto (/punto)" },
  { jeu: "quatre", libelle: "Gagner un duel de Quatre à la suite (/quatre)" },
  { jeu: "grille", libelle: "Gagner un duel de Bang! (/bang)" },
  { jeu: "potato", libelle: "Gagner un duel de Potato (/potato)" },
  { jeu: "bac", libelle: "Gagner un duel de Petit Bac (/bac)" },
  { jeu: "pendu", libelle: "Gagner un duel de Pendu en 1v1 (/pendu)" },
];
/** Pure : quête du mois de la saison `seasonId`. */
export function queteDuMois(seasonId, premiere = PREMIERE_SAISON_SERVEUR) {
  const n = QUETES_DU_MOIS.length;
  return QUETES_DU_MOIS[(((seasonId - premiere) % n) + n) % n];
}

const cleManches = (seasonId, discordId) => `passeport:${seasonId}:${discordId}:manches`;
const cleDuels = (seasonId, discordId) => `passeport:${seasonId}:${discordId}:duels`;
const cleSpeciauxJoueur = (seasonId, discordId) => `passeport:${seasonId}:${discordId}:speciaux`;
// Jours (AAAA-MM-JJ, heure de Paris) où le joueur a ouvert son bredele.
// Gardée par la purge de la bascule (purgeJeux.js) : bredele ouverts sur
// Alsace Commu avant la bascule.
const cleBredele = (seasonId, discordId) => `passeport:${seasonId}:${discordId}:bredele`;
// Jeux spéciaux ayant eu au moins un participant dans le mois.
const cleSpeciauxMois = (seasonId) => `passeport:${seasonId}:speciaux`;
// Joueurs ayant au moins une entrée dans le mois (qualifiés du Boss).
const cleJoueursMois = (seasonId) => `passeport:${seasonId}:joueurs`;
// Index des passeports complets du mois : discordId → pseudo ("" tant
// qu'il n'est pas résolu), plus le champ `_amorce` une fois l'index amorcé.
const cleComplets = (seasonId) => `passeport:${seasonId}:complets`;
const CHAMP_AMORCE = "_amorce";
// Compteurs permanents (jamais effacés) : discordId → { passeports, boss }.
const CLE_COMPTEURS = "passeport:compteurs";

// Registre de la semaine (lundi-dimanche, heure de Paris, `semaineDe()`),
// pour le récap hebdomadaire. Manches jouées : `<discordId>|<jeu>:<gameId>`
// (les joueurs s'en déduisent) ; joueurs des jeux spéciaux et des duels à
// part ; nombre de duels joués (victoire, défaite ou nul), au total et par
// duel (hash `jeu` → parties).
const TTL_HEBDO_SECONDES = 21 * 24 * 3600;
const cleHebdoManches = (semaine) => `hebdo:${semaine}:manches`;
const cleHebdoJoueurs = (semaine) => `hebdo:${semaine}:joueurs`;
const cleHebdoDuels = (semaine) => `hebdo:${semaine}:duels`;
const cleHebdoDuelsParJeu = (semaine) => `hebdo:${semaine}:duels:jeux`;
// Joueurs dont le passeport est devenu complet dans la semaine.
const cleHebdoPasseports = (semaine) => `hebdo:${semaine}:passeports`;

let _redis = null;
function getRedis() {
  if (!_redis) {
    _redis = new Redis({
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
      automaticDeserialization: false,
    });
  }
  return _redis;
}

// Ajoute au pipeline l'inscription du joueur au registre du mois.
function indexer(pipeline, seasonId, discordId) {
  return pipeline.sadd(cleJoueursMois(seasonId), discordId).expire(cleJoueursMois(seasonId), TTL_SECONDES);
}

// Après une écriture effective : inscrit le joueur à l'index des passeports
// complets s'il vient de compléter le sien. Les tampons ne font que
// progresser dans le mois (sauf le jeu spécial validé d'office, qui ne joue
// qu'une fois le mois fini, voir lirePasseportsComplets()) : un joueur
// indexé le reste.
async function verifierComplet(seasonId, discordId, now) {
  const redis = getRedis();
  if ((await redis.hget(cleComplets(seasonId), discordId)) != null) return;
  if (!(await lirePasseport(discordId, { now, seasonId })).complet) return;
  const hebdo = cleHebdoPasseports(semaineDe(now));
  await redis
    .pipeline()
    .hsetnx(cleComplets(seasonId), discordId, "")
    .expire(cleComplets(seasonId), TTL_SECONDES)
    .sadd(hebdo, discordId)
    .expire(hebdo, TTL_HEBDO_SECONDES)
    .exec();
}

async function sansErreur(libelle, fn) {
  // Interaction du salon de test : jamais comptée.
  if (estSalonTest()) return;
  try {
    await fn();
  } catch (err) {
    console.error(`[Passeport] ${libelle}:`, err);
  }
}

/** Interaction d'un joueur avec une manche d'un mini-jeu hebdomadaire
 * (tentative, indice, réponse). Idempotent : une manche compte une fois. */
export async function noterManche(discordId, jeu, gameId, now = new Date()) {
  if (!discordId || !jeu || gameId == null) return;
  await sansErreur("noterManche", async () => {
    const seasonId = seasonIdForDate(now);
    const cle = cleManches(seasonId, discordId);
    // Manche déjà notée (cas courant : chaque tentative passe par ici) : une
    // seule commande. La semaine retenue est donc celle de la première
    // interaction du mois avec la manche.
    if (Number(await getRedis().sadd(cle, `${jeu}:${gameId}`)) === 0) return;
    const hebdo = cleHebdoManches(semaineDe(now));
    const pipeline = getRedis()
      .pipeline()
      .expire(cle, TTL_SECONDES)
      .sadd(hebdo, `${discordId}|${jeu}:${gameId}`)
      .expire(hebdo, TTL_HEBDO_SECONDES);
    await indexer(pipeline, seasonId, discordId).exec();
    await verifierComplet(seasonId, discordId, now);
  });
}

/** Victoire d'un joueur en duel. `mode` : "bot" (contre Kévina) ou "pvp". */
export async function noterVictoireDuel(discordId, jeu, mode, now = new Date()) {
  if (!discordId || !jeu || (mode !== "bot" && mode !== "pvp")) return;
  await sansErreur("noterVictoireDuel", async () => {
    const seasonId = seasonIdForDate(now);
    const cle = cleDuels(seasonId, discordId);
    // Compteurs (non idempotents) : un seul aller-retour.
    const pipeline = getRedis()
      .pipeline()
      .hincrby(cle, mode, 1)
      .hincrby(cle, `${mode}:${jeu}`, 1)
      .expire(cle, TTL_SECONDES);
    await indexer(pipeline, seasonId, discordId).exec();
    await verifierComplet(seasonId, discordId, now);
  });
}

/** Partie de duel terminée (victoire, défaite ou nul, contre Kévina ou en
 * 1v1), pour le récap hebdomadaire : +1 duel joué (au total et pour `jeu`,
 * même clé que noterVictoireDuel()), participants comptés parmi les joueurs
 * de la semaine. À appeler une fois par partie. */
export async function noterDuelJoue(discordIds, now = new Date(), jeu = null) {
  const ids = [...new Set(discordIds.filter(Boolean))];
  if (!ids.length) return;
  await sansErreur("noterDuelJoue", async () => {
    const semaine = semaineDe(now);
    const pipeline = getRedis()
      .pipeline()
      .incr(cleHebdoDuels(semaine))
      .expire(cleHebdoDuels(semaine), TTL_HEBDO_SECONDES)
      .sadd(cleHebdoJoueurs(semaine), ...ids)
      .expire(cleHebdoJoueurs(semaine), TTL_HEBDO_SECONDES);
    if (jeu) pipeline.hincrby(cleHebdoDuelsParJeu(semaine), jeu, 1).expire(cleHebdoDuelsParJeu(semaine), TTL_HEBDO_SECONDES);
    await pipeline.exec();
  });
}

/** Participation d'un joueur à un jeu spécial (vote, main, action…). */
export async function noterJeuSpecial(discordId, jeu, now = new Date()) {
  if (!discordId || !jeu) return;
  await sansErreur("noterJeuSpecial", async () => {
    const seasonId = seasonIdForDate(now);
    const cleJoueur = cleSpeciauxJoueur(seasonId, discordId);
    const hebdo = cleHebdoJoueurs(semaineDe(now));
    // Un seul aller-retour dans le cas courant (jeu déjà noté pour le mois) :
    // le joueur est noté pour la semaine à chaque appel, car un jeu spécial
    // joué tout le mois ne passerait sinon que la première semaine.
    const [ajoutMois, ajoutSemaine] = await getRedis().pipeline().sadd(cleJoueur, jeu).sadd(hebdo, discordId).exec();
    if (Number(ajoutSemaine) > 0) await getRedis().expire(hebdo, TTL_HEBDO_SECONDES);
    if (Number(ajoutMois) === 0) return;
    const pipeline = getRedis()
      .pipeline()
      .expire(cleJoueur, TTL_SECONDES)
      .sadd(cleSpeciauxMois(seasonId), jeu)
      .expire(cleSpeciauxMois(seasonId), TTL_SECONDES);
    await indexer(pipeline, seasonId, discordId).exec();
    await verifierComplet(seasonId, discordId, now);
  });
}

/** Bredele du jour ouvert (Fortune Bredele, `jour` = AAAA-MM-JJ de Paris).
 * Idempotent : un jour compte une fois. Rien avant PREMIERE_SAISON_BREDELE.
 * N'inscrit pas au registre des joueurs du mois ni à celui de la semaine
 * (un passeport complet a forcément des manches). */
export async function noterBredele(discordId, jour, now = new Date()) {
  if (!discordId || !jour) return;
  const seasonId = seasonIdForDate(now);
  if (!objectifsDe(seasonId).bredele) return;
  await sansErreur("noterBredele", async () => {
    const cle = cleBredele(seasonId, discordId);
    const [ajout] = await getRedis().pipeline().sadd(cle, jour).expire(cle, TTL_SECONDES).exec();
    if (Number(ajout) > 0) await verifierComplet(seasonId, discordId, now);
  });
}

/** Pure : tampons d'un registre. `moisTermine` : sans jeu spécial dans le
 * mois, le tampon « jeu spécial » n'est validé d'office qu'une fois le mois
 * fini (un jeu peut encore commencer). */
export function calculerTampons({ objectifs = OBJECTIFS, manches, victoiresKevina, victoiresQuete, quete, speciauxJoueur, speciauxMois, moisTermine, bredele = 0 }) {
  const jeux = new Set(manches.map((m) => m.split(":")[0]));
  const aucunSpecial = speciauxMois.length === 0;
  const tampons = [
    {
      cle: "jeux",
      libelle: `Jouer à ${objectifs.jeux} mini-jeux différents`,
      valeur: jeux.size,
      objectif: objectifs.jeux,
      valide: jeux.size >= objectifs.jeux,
    },
    {
      cle: "manches",
      libelle: `Jouer ${objectifs.manches} manches de mini-jeux`,
      valeur: manches.length,
      objectif: objectifs.manches,
      valide: manches.length >= objectifs.manches,
    },
    {
      cle: "kevina",
      libelle: `Battre Kévina ${objectifs.kevina} fois en duel`,
      valeur: victoiresKevina,
      objectif: objectifs.kevina,
      valide: victoiresKevina >= objectifs.kevina,
    },
    {
      cle: "special",
      libelle: "Participer à un jeu spécial",
      valeur: null,
      objectif: null,
      valide: speciauxJoueur.length > 0 || (aucunSpecial && moisTermine),
    },
    {
      cle: "quete",
      libelle: `Quête du mois : ${quete.libelle}`,
      valeur: null,
      objectif: null,
      valide: victoiresQuete > 0,
    },
  ];
  // 6e tampon, seulement à partir de PREMIERE_SAISON_BREDELE
  if (objectifs.bredele)
    tampons.push({
      cle: "bredele",
      libelle: `Ouvrir ${objectifs.bredele} Fortune Bredele (/bredele)`,
      valeur: bredele,
      objectif: objectifs.bredele,
      valide: bredele >= objectifs.bredele,
    });
  return tampons;
}

/** Registre et tampons d'un joueur pour la saison `seasonId` (par défaut
 * celle de `now`). */
export async function lirePasseport(discordId, { now = new Date(), seasonId = seasonIdForDate(now) } = {}) {
  const quete = queteDuMois(seasonId);
  // Un seul aller-retour (pipeline) pour les 7 lectures.
  const [manches, victoires, queteBot, quetePvp, speciauxJoueur, speciauxMois, bredele] = await getRedis()
    .pipeline()
    .smembers(cleManches(seasonId, discordId))
    .hget(cleDuels(seasonId, discordId), "bot")
    .hget(cleDuels(seasonId, discordId), `bot:${quete.jeu}`)
    .hget(cleDuels(seasonId, discordId), `pvp:${quete.jeu}`)
    .smembers(cleSpeciauxJoueur(seasonId, discordId))
    .smembers(cleSpeciauxMois(seasonId))
    .scard(cleBredele(seasonId, discordId))
    .exec();
  const tampons = calculerTampons({
    objectifs: objectifsDe(seasonId),
    manches: manches ?? [],
    victoiresKevina: Number(victoires) || 0,
    victoiresQuete: (Number(queteBot) || 0) + (Number(quetePvp) || 0),
    quete,
    speciauxJoueur: speciauxJoueur ?? [],
    speciauxMois: speciauxMois ?? [],
    moisTermine: seasonIdForDate(now) > seasonId,
    bredele: Number(bredele) || 0,
  });
  return { seasonId, quete, tampons, complet: tampons.every((t) => t.valide) };
}

/** Joueurs ayant au moins une entrée au passeport de la saison. */
export async function listerJoueursSaison(seasonId) {
  return (await getRedis().smembers(cleJoueursMois(seasonId))) ?? [];
}

/** Joueurs au passeport complet pour la saison, à `now`, calcul exact (un
 * passeport lu par joueur indexé : à garder hors des chemins fréquents ;
 * clic « 🛂 Mon passeport » : lirePasseportsComplets()). */
export async function listerPasseportsComplets(seasonId, { now = new Date() } = {}) {
  const ids = await listerJoueursSaison(seasonId);
  const passeports = await Promise.all(ids.map((id) => lirePasseport(id, { now, seasonId })));
  return ids.filter((_, i) => passeports[i].complet);
}

/** Passeports complets de la saison à `now`, depuis l'index (une commande) :
 * [{ discordId, pseudo }], pseudo "" tant que pas mémorisé
 * (memoriserPseudosComplets()). Index amorcé au premier appel par le calcul
 * exact (registre antérieur à l'index) ; mois fini : calcul exact, le
 * tampon « jeu spécial » pouvant alors être validé d'office. */
export async function lirePasseportsComplets(seasonId, { now = new Date() } = {}) {
  const redis = getRedis();
  const index = pairsToObject((await redis.hgetall(cleComplets(seasonId))) ?? []);
  const amorce = CHAMP_AMORCE in index;
  delete index[CHAMP_AMORCE];
  let ids = Object.keys(index);
  if (!amorce || seasonIdForDate(now) > seasonId) {
    const exacts = await listerPasseportsComplets(seasonId, { now });
    if (!amorce && seasonIdForDate(now) === seasonId) {
      const pipeline = redis.pipeline().hset(cleComplets(seasonId), { [CHAMP_AMORCE]: "1" });
      for (const id of exacts) pipeline.hsetnx(cleComplets(seasonId), id, "");
      await pipeline.expire(cleComplets(seasonId), TTL_SECONDES).exec();
    }
    ids = [...ids.filter((id) => exacts.includes(id)), ...exacts.filter((id) => !(id in index))];
  }
  return ids.map((discordId) => ({ discordId, pseudo: index[discordId] || "" }));
}

/** Mémorise les pseudos ({ discordId: pseudo }) de joueurs de l'index des
 * passeports complets, pour ne plus les demander à Discord. */
export async function memoriserPseudosComplets(seasonId, pseudos) {
  if (!Object.keys(pseudos).length) return;
  await sansErreur("memoriserPseudosComplets", () =>
    getRedis().pipeline().hset(cleComplets(seasonId), pseudos).expire(cleComplets(seasonId), TTL_SECONDES).exec(),
  );
}

// HGETALL sans désérialisation : tableau plat [champ1, valeur1, …].
function pairsToObject(flat) {
  if (!Array.isArray(flat)) return { ...flat };
  const obj = {};
  for (let i = 0; i + 1 < flat.length; i += 2) obj[flat[i]] = flat[i + 1];
  return obj;
}

/** Registre de la semaine `semaine` (voir semaineDe()) : joueurs distincts
 * (manches, jeux spéciaux, duels), manches jouées, duels joués (au total et
 * par duel : { jeu: parties }) et joueurs dont le passeport est devenu
 * complet. */
export async function lireHebdo(semaine) {
  const [manches, joueurs, duels, passeports, parJeu] = await getRedis()
    .pipeline()
    .smembers(cleHebdoManches(semaine))
    .smembers(cleHebdoJoueurs(semaine))
    .get(cleHebdoDuels(semaine))
    .smembers(cleHebdoPasseports(semaine))
    .hgetall(cleHebdoDuelsParJeu(semaine))
    .exec();
  const duelsParJeu = {};
  for (const [jeu, n] of Object.entries(pairsToObject(parJeu ?? {}))) if (Number(n) > 0) duelsParJeu[jeu] = Number(n);
  const ids = new Set((joueurs ?? []).map(String));
  for (const m of manches ?? []) ids.add(String(m).split("|")[0]);
  return {
    joueurs: [...ids],
    manches: (manches ?? []).length,
    duels: Number(duels) || 0,
    duelsParJeu,
    passeports: (passeports ?? []).map(String),
  };
}

/** Compteurs permanents d'un joueur : { passeports, boss }. */
export async function lireCompteurs(discordId) {
  const raw = await getRedis().hget(CLE_COMPTEURS, discordId);
  let c = null;
  try {
    c = raw ? JSON.parse(raw) : null;
  } catch {
    c = null;
  }
  return { passeports: c?.passeports ?? 0, boss: c?.boss ?? 0 };
}

/** Ajoute aux compteurs permanents (clôture du Boss, boss.js). */
export async function incrementerCompteurs(discordId, { passeports = 0, boss = 0 }) {
  const c = await lireCompteurs(discordId);
  const suite = { passeports: c.passeports + passeports, boss: c.boss + boss };
  await getRedis().hset(CLE_COMPTEURS, { [discordId]: JSON.stringify(suite) });
  return suite;
}
