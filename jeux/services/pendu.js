// ============================================================
// pendu.js — Mini-jeu « Pendu » du groupe « Jeux de mots » du samedi (voir
// refonte.js) : un mot par manche, le même pour tous, une seule partie par
// joueur et par manche, 1 minute par proposition. Couche métier : état
// Redis, tirage du mot, parties des joueurs, scoring, classements.
//
// Règles pures (lettres, mot entier, erreurs, délai) : penduRules.js,
// partagées avec le duel `/pendu` (penduDuel.js), dont ce jeu est
// indépendant (clés `pendu:*`, jamais `penduduel:*`).
//
// Mot tiré au hasard dans jeux/data/pendu/mots.json (5 à 8 lettres, jamais
// deux fois : `pendu:mots`, gameId → mot, garde aussi le libellé des
// manches passées). gameId = `p` + numéro de manche du jeu (p001…).
//
// ⚠️ Toute modification de règle doit suivre jeux/docs/mini-jeux.md
// (section Pendu), source de vérité.
// ⚠️ automaticDeserialization désactivée : voir frames.js (IDs Discord).
// ============================================================

import { Redis } from "@upstash/redis";
import { noterManche } from "./passeport.js";
import { clesArchives, cleIndexArchives, indexerSaisonArchivee } from "./archivesIndex.js";
import { countRemainingWeekdayOccurrences, getCurrentSeasonId } from "./saison.js";
import { appliquerDelais, chargerMots, creerDuel, normaliser } from "./penduRules.js";

const SATURDAY = 6;

export const DELAI_ACTION_SECONDES = 60;
export const LONGUEUR_MIN = 5;
export const LONGUEUR_MAX = 8;
// Partie d'un joueur : gardée le temps de la manche (7 jours), avec marge
const TTL_PARTIE_SECONDES = 8 * 24 * 3600;

// Construction paresseuse (pas au chargement du module) — voir frames.js.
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

const toJson = (value) => JSON.stringify(value);
function fromJson(raw) {
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// HGETALL renvoie un tableau plat [champ1, valeur1, ...] — voir frames.js.
function pairsToObject(flat) {
  const obj = {};
  for (let i = 0; i < flat.length; i += 2) obj[flat[i]] = flat[i + 1];
  return obj;
}

async function hgetallRaw(key) {
  return pairsToObject((await getRedis().hgetall(key)) || []);
}

async function hgetallJson(key) {
  const raw = await hgetallRaw(key);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, fromJson(v)]));
}

async function scanDelete(pattern) {
  const keys = [];
  let cursor = "0";
  do {
    const [next, batch] = await getRedis().scan(cursor, { match: pattern, count: 200 });
    cursor = String(next);
    keys.push(...batch);
  } while (cursor !== "0");
  if (keys.length) await getRedis().del(...keys);
}

const STATE_KEY = "pendu:state";
const MOTS_KEY = "pendu:mots";
const NUMERO_KEY = "pendu:numero";
const participantsKey = (gameId) => `pendu:participants:${gameId}`;
const usernamesKey = (gameId) => `pendu:usernames:${gameId}`;
const partieKey = (gameId, discordId) => `pendu:partie:${gameId}:${discordId}`;
const lockKey = (gameId, discordId) => `pendu:lock:${gameId}:${discordId}`;
const seasonKey = (seasonId) => `pendu:season:${seasonId}`;
const seasonPseudosKey = (seasonId) => `pendu:season:${seasonId}:pseudos`;
const seasonMancheSeqKey = (seasonId) => `pendu:season:${seasonId}:manche_seq`;
const seasonMancheNumbersKey = (seasonId) => `pendu:season:${seasonId}:manche_numbers`;
const archivedKey = (seasonId) => `pendu:archived:${seasonId}`;

// ── Mots ─────────────────────────────────────────────────────────

export const gameIdFor = (numero) => `p${String(numero).padStart(3, "0")}`;

// Mots jouables : 5 à 8 lettres (accents ignorés). Pure.
export function motsEligibles(mots = chargerMots()) {
  return mots.filter((m) => {
    const n = normaliser(m).length;
    return n >= LONGUEUR_MIN && n <= LONGUEUR_MAX;
  });
}

// Mot au hasard parmi les mots jouables jamais tirés (tous rejoués si la
// liste est épuisée). Pure.
export function tirerMotDeLaSemaine(dejaJoues, { rng = Math.random, mots = motsEligibles() } = {}) {
  const joues = new Set(dejaJoues);
  const libres = mots.filter((m) => !joues.has(m));
  const choix = libres.length ? libres : mots;
  return choix[Math.floor(rng() * choix.length)];
}

export const motAffiche = (mot) => (mot ? mot.charAt(0).toUpperCase() + mot.slice(1) : mot);

// Mot d'une manche (récap de fin de saison, manche précédente).
export async function getPenduLabel(gameId) {
  return motAffiche(await getRedis().hget(MOTS_KEY, gameId));
}

// ── État de la manche en cours ───────────────────────────────────
// { gameId, mot, seasonId, seasonManche, seasonMancheTotal, startedAt,
//   channelId, messageId, embed }

export async function readState() {
  return fromJson(await getRedis().get(STATE_KEY));
}

export async function writeState(state) {
  await getRedis().set(STATE_KEY, toJson(state));
}

// Remet le jeu à zéro : plus de manche active, mots déjà joués oubliés,
// historique et scores effacés.
export async function resetGame() {
  await getRedis().del(STATE_KEY, MOTS_KEY, NUMERO_KEY, cleIndexArchives("pendu"));
  for (const motif of ["participants", "usernames", "partie", "lock", "season", "archived"]) {
    await scanDelete(`pendu:${motif}:*`);
  }
}

export { getCurrentSeasonId };

// Total projeté = manche attribuée + samedis restants de la saison.
export function computeSeasonMancheTotal(seasonManche, now = new Date()) {
  return seasonManche + countRemainingWeekdayOccurrences(now, SATURDAY);
}

// Idempotent : HSETNX + relecture, jamais deux numéros pour le même gameId.
async function assignSeasonMancheNumber(seasonId, gameId) {
  const numbersKey = seasonMancheNumbersKey(seasonId);
  const existing = await getRedis().hget(numbersKey, gameId);
  if (existing != null) return Number(existing);
  const seasonManche = Number(await getRedis().incr(seasonMancheSeqKey(seasonId)));
  const wasSet = Number(await getRedis().hsetnx(numbersKey, gameId, String(seasonManche)));
  if (!wasSet) return Number(await getRedis().hget(numbersKey, gameId));
  return seasonManche;
}

async function motsDejaJoues() {
  return (await getRedis().hvals(MOTS_KEY)) || [];
}

// Aperçu de la prochaine manche, sans rien écrire (dry-run).
export async function previewNextGame({ rng = Math.random } = {}) {
  const numero = (Number(await getRedis().get(NUMERO_KEY)) || 0) + 1;
  const seasonId = await getCurrentSeasonId();
  const seasonManche = (Number(await getRedis().get(seasonMancheSeqKey(seasonId))) || 0) + 1;
  return { gameId: gameIdFor(numero), mot: tirerMotDeLaSemaine(await motsDejaJoues(), { rng }), seasonId, seasonManche };
}

export async function startNewGame(channelId, { rng = Math.random, now = new Date() } = {}) {
  const previousState = await readState();
  const gameId = gameIdFor(Number(await getRedis().incr(NUMERO_KEY)));
  const mot = tirerMotDeLaSemaine(await motsDejaJoues(), { rng });
  await getRedis().hset(MOTS_KEY, { [gameId]: mot });
  const seasonId = await getCurrentSeasonId();
  const seasonManche = await assignSeasonMancheNumber(seasonId, gameId);
  const state = {
    gameId,
    mot,
    seasonId,
    seasonManche,
    seasonMancheTotal: computeSeasonMancheTotal(seasonManche, now),
    startedAt: now.toISOString(),
    channelId,
    messageId: null,
  };
  await writeState(state);
  // Purge les listes de la manche précédente (les parties expirent seules) ;
  // les archives (pendu:season:*, pendu:archived:*) ne sont jamais touchées.
  if (previousState?.gameId && previousState.gameId !== gameId) {
    await getRedis().del(participantsKey(previousState.gameId), usernamesKey(previousState.gameId));
  }
  return { state };
}

// ── Garde-fou anti-double-post (même jour UTC que la manche en cours) ──
export async function alreadyPostedThisWeek(now = new Date()) {
  const state = await readState();
  if (!state?.startedAt) return false;
  return new Date(state.startedAt).toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
}

// ── Scoring ──────────────────────────────────────────────────────
// Mot trouvé : 10 − erreurs (5 à 10 pts, un mot faux compte 2 erreurs) ;
// pendu ou délai dépassé : 0.
export const computeScore = (erreurs) => Math.max(0, 10 - erreurs);

// ── Parties des joueurs ──────────────────────────────────────────
// Partie : { gameId, seasonId, postedAt, channelId, discordId, username, duel
// (penduRules, siège unique "joueur"), webhook: { url, at } (dernière vue
// éphémère), fini, score }.

export async function readPartie(gameId, discordId) {
  return fromJson(await getRedis().get(partieKey(gameId, discordId)));
}

async function writePartie(partie) {
  await getRedis().set(partieKey(partie.gameId, partie.discordId), toJson(partie), { ex: TTL_PARTIE_SECONDES });
}

// Verrou par joueur (double clic, délai appliqué pendant un clic).
async function withLock(gameId, discordId, fn) {
  for (let essai = 0; essai < 40; essai++) {
    if (await getRedis().set(lockKey(gameId, discordId), "1", { nx: true, px: 10_000 })) {
      try {
        return await fn();
      } finally {
        await getRedis().del(lockKey(gameId, discordId));
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Verrou du Pendu indisponible");
}

// Fin de partie : document participant (score figé) et, mot trouvé,
// archive de la saison (HSETNX : jamais compté deux fois).
async function enregistrerFin(partie, now) {
  const j = partie.duel.joueurs.joueur;
  const solved = j.fin === "trouve";
  const score = solved ? computeScore(j.erreurs) : 0;
  const participant = {
    discordId: partie.discordId,
    username: partie.username,
    erreurs: j.erreurs,
    fin: j.fin,
    solved,
    ...(solved ? { solvedAt: new Date(now).toISOString() } : {}),
    score,
  };
  await getRedis().hset(participantsKey(partie.gameId), { [partie.discordId]: toJson(participant) });
  partie.fini = true;
  partie.score = score;
  if (!solved) return participant;

  const archive = {
    gameId: partie.gameId,
    seasonId: partie.seasonId,
    reponse: motAffiche(partie.duel.mot),
    postedAt: partie.postedAt,
    discordId: partie.discordId,
    pseudo: partie.username,
    score,
    solvedAt: participant.solvedAt,
  };
  const wasSet = Number(await getRedis().hsetnx(archivedKey(partie.seasonId), `${partie.gameId}:${partie.discordId}`, toJson(archive)));
  if (wasSet) {
    await indexerSaisonArchivee(getRedis(), "pendu", partie.seasonId);
    await getRedis().zincrby(seasonKey(partie.seasonId), score, partie.discordId);
    await getRedis().hset(seasonPseudosKey(partie.seasonId), { [partie.discordId]: partie.username });
  }
  return participant;
}

/**
 * Action sous verrou sur la partie d'un joueur. Le délai dépassé est
 * appliqué d'abord (pendu). `fn(partie)` modifie la partie et renvoie un
 * résultat ; la fin de partie est enregistrée une seule fois
 * (`resultat.vientDeFinir`). Renvoie { partie, resultat } ou { partie: null }.
 */
export async function agir(gameId, discordId, fn, { now = Date.now() } = {}) {
  return withLock(gameId, discordId, async () => {
    const partie = await readPartie(gameId, discordId);
    if (!partie) return { partie: null, resultat: {} };
    if (!partie.fini) appliquerDelais(partie.duel, DELAI_ACTION_SECONDES * 1000, now);
    const resultat = (await fn(partie)) || {};
    resultat.vientDeFinir = !partie.fini && partie.duel.termine;
    if (resultat.vientDeFinir) resultat.participant = await enregistrerFin(partie, now);
    await writePartie(partie);
    return { partie, resultat };
  });
}

/**
 * Bouton Jouer : partie du joueur pour la manche `state`, créée au premier
 * clic (une seule par manche, jamais relancée), avec sa vue éphémère
 * `webhookUrl`. Renvoie { partie, nouvelle, resultat }.
 */
export async function ouvrirPartie(state, discordId, username, webhookUrl, { now = Date.now() } = {}) {
  const nouvelle = await withLock(state.gameId, discordId, async () => {
    if (await readPartie(state.gameId, discordId)) return false;
    await writePartie({
      gameId: state.gameId,
      seasonId: state.seasonId,
      postedAt: state.startedAt,
      channelId: state.channelId,
      discordId,
      username,
      duel: creerDuel({ mot: state.mot, now, sieges: ["joueur"] }),
      webhook: null,
      fini: false,
      score: null,
    });
    await noterManche(discordId, "pendu", state.gameId, new Date(now));
    await getRedis().hset(usernamesKey(state.gameId), { [discordId]: username });
    return true;
  });
  const { partie, resultat } = await agir(
    state.gameId,
    discordId,
    (p) => {
      if (webhookUrl) p.webhook = { url: webhookUrl, at: now };
    },
    { now },
  );
  return { partie, nouvelle, resultat };
}

// ── Lectures pour /kevina, le pied du post et les scripts ────────

export async function readParticipant(gameId, discordId) {
  return fromJson(await getRedis().hget(participantsKey(gameId), discordId));
}

// Joueurs de la manche (partie commencée), pied du post public
export async function countPlayers(gameId) {
  return Number(await getRedis().hlen(usernamesKey(gameId))) || 0;
}

export async function hasPlayerInteracted(gameId, discordId) {
  return (await getRedis().hget(usernamesKey(gameId), discordId)) != null;
}

// Joueurs ayant trouvé la manche : score décroissant, puis le plus rapide.
export async function computeGameRanking(gameId) {
  const all = await hgetallJson(participantsKey(gameId));
  return Object.values(all)
    .filter((p) => p?.solved)
    .map((p) => ({ discordId: p.discordId, username: p.username, score: p.score, solvedAt: p.solvedAt }))
    .sort((a, b) => b.score - a.score || new Date(a.solvedAt) - new Date(b.solvedAt));
}

// Joueurs dont la partie est commencée sans avoir trouvé (en cours ou pendus).
export async function listGamePlayersInProgress(gameId) {
  const [participants, usernames] = await Promise.all([hgetallJson(participantsKey(gameId)), hgetallRaw(usernamesKey(gameId))]);
  return Object.entries(usernames)
    .filter(([discordId]) => !participants[discordId]?.solved)
    .map(([discordId, username]) => ({ discordId, username }))
    .sort((a, b) => a.username.localeCompare(b.username));
}

export async function computeSeasonRanking(seasonId) {
  const [flat, pseudos] = await Promise.all([
    getRedis().zrange(seasonKey(seasonId), 0, -1, { rev: true, withScores: true }),
    hgetallRaw(seasonPseudosKey(seasonId)),
  ]);
  const ranking = [];
  for (let i = 0; i < flat.length; i += 2) {
    const discordId = String(flat[i]);
    ranking.push({ discordId, pseudo: pseudos?.[discordId] || discordId, totalScore: Number(flat[i + 1]) });
  }
  return ranking.sort((a, b) => b.totalScore - a.totalScore || a.pseudo.localeCompare(b.pseudo));
}

// Classement avec ex-aequo (« 1224 »).
export function findTiedRank(sortedList, discordId, scoreKey) {
  const entry = sortedList.find((e) => e.discordId === discordId);
  if (!entry) return null;
  return sortedList.filter((e) => e[scoreKey] > entry[scoreKey]).length + 1;
}

// Tous les résultats archivés (mots trouvés), toutes saisons confondues
// — pour miniJeuxStats.js.
export async function getAllArchivedResults() {
  const keys = await clesArchives(getRedis(), "pendu");
  if (keys.length === 0) return [];
  const hashes = await Promise.all(keys.map((key) => hgetallJson(key)));
  return hashes.flatMap((hash) => Object.values(hash));
}

export async function getSeasonManches(seasonId) {
  return (await getRedis().hkeys(seasonMancheNumbersKey(seasonId))) || [];
}

export async function getSeasonMancheNumber(seasonId, gameId) {
  const raw = await getRedis().hget(seasonMancheNumbersKey(seasonId), gameId);
  return raw == null ? null : Number(raw);
}
