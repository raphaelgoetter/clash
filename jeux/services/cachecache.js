// ============================================================
// cachecache.js — Mini-jeu collaboratif « Cache-cache » du jeudi soir :
// Kévina cache un nombre entre 1 et 10 000 (`PLAGE_MAX`), le serveur le cherche ensemble.
// Une proposition par joueur et par jour (jour calendaire, heure de Paris),
// indice privé de distance (jamais le sens). Hors paires et hors alternance
// saisonnière : pas de score, pas de classement, seulement un record
// collectif (le moins d'essais). Voir jeux/docs/mini-jeux.md, « Cache-cache ».
// ============================================================

import { Redis } from "@upstash/redis";
import { parisParts } from "./meowRules.js";
import { noterManche } from "./passeport.js";

// Plage des nouvelles manches. Une manche garde la plage de sa publication
// (`state.plage`) ; un état sans plage date d'avant le passage à 10 000.
export const PLAGE_MAX = 10000;
export const PLAGE_HISTORIQUE = 1000;
// Mise à jour du message public au plus une fois toutes les 30 s
export const MAJ_COMPTEUR_SECONDES = 30;
// Clés d'une manche : gardées le temps du bilan de la manche suivante
const TTL_MANCHE_SECONDES = 21 * 24 * 3600;
const TTL_JOUR_SECONDES = 2 * 24 * 3600;

// Paliers de distance (écart absolu) de chaque plage, du plus chaud au plus froid
const PALIERS = {
  10000: [
    { max: 10, texte: "🔥 tu brûles" },
    { max: 200, texte: "tu chauffes" },
    { max: 500, texte: "tiède" },
    { max: 1000, texte: "frais" },
    { max: 2000, texte: "froid" },
    { max: 3500, texte: "très froid" },
    { max: Infinity, texte: "🧊 tu gèles" },
  ],
  1000: [
    { max: 20, texte: "🔥 tu brûles" },
    { max: 50, texte: "tu chauffes" },
    { max: 100, texte: "tiède" },
    { max: 200, texte: "frais" },
    { max: 350, texte: "froid" },
    { max: Infinity, texte: "🧊 tu gèles" },
  ],
};

/** Paliers d'une plage (10 000, ou 1000 pour les manches d'avant). */
export function paliersPour(plage = PLAGE_MAX) {
  return PALIERS[plage];
}

/** Nombre avec espace insécable des milliers : 10000 → « 10 000 ». */
export const milliers = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");

/** Plage d'une manche (1000 pour les manches d'avant le passage à 10 000). */
export const plageDe = (state) => state?.plage ?? PLAGE_HISTORIQUE;

const STATE_KEY = "cachecache:state";
const RECORD_KEY = "cachecache:record";
const compteurKey = (gameId) => `cachecache:compteur:${gameId}`;
// discordId → nombres proposés, séparés par des virgules (ordre de jeu)
const essaisKey = (gameId) => `cachecache:essais:${gameId}`;
// nombre → discordId du premier joueur qui l'a proposé
const nombresKey = (gameId) => `cachecache:nombres:${gameId}`;
// Joueurs ayant déjà proposé le jour `date` (AAAA-MM-JJ, Paris)
const jourKey = (gameId, date) => `cachecache:jour:${gameId}:${date}`;
const trouveKey = (gameId) => `cachecache:trouve:${gameId}`;
const majKey = (gameId) => `cachecache:maj:${gameId}`;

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

function fromJson(raw) {
  if (raw == null) return null;
  try {
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

// ── Règles (pures) ──────────────────────────────────────────────

/** Indice d'un nombre proposé : texte du palier de distance. */
export function indice(nombre, cible, plage = PLAGE_MAX) {
  const ecart = Math.abs(nombre - cible);
  return paliersPour(plage).find((p) => ecart <= p.max).texte;
}

/** Nombre entier entre 1 et `plage` (espaces de milliers tolérés), ou null. */
export function lireNombre(saisie, plage = PLAGE_MAX) {
  const t = String(saisie ?? "").trim().replace(/\s+/g, "");
  if (!/^\d{1,5}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= plage ? n : null;
}

export function tirerCible(alea = Math.random, plage = PLAGE_MAX) {
  return 1 + Math.floor(alea() * plage);
}

/** Jour de jeu (AAAA-MM-JJ, heure de Paris). */
export const jourDeJeu = (now = Date.now()) => parisParts(now).date;

/** Jour de la manche (1 = jour de publication), d'après les jours de Paris :
 * il change à minuit, heure de Paris, comme le droit de proposer. */
export function jourDeManche(state, now = Date.now()) {
  if (!state?.startedAt) return 1;
  const ecart = Date.parse(jourDeJeu(now)) - Date.parse(jourDeJeu(Date.parse(state.startedAt)));
  return Math.max(1, Math.round(ecart / 86400000) + 1);
}

/** Identifiant de manche : date UTC de publication (une manche par semaine). */
export const gameIdPour = (now = new Date()) => `c${new Date(now).toISOString().slice(0, 10).replaceAll("-", "")}`;

function listeNombres(raw) {
  return String(raw ?? "")
    .split(",")
    .filter(Boolean)
    .map(Number);
}

// ── État ────────────────────────────────────────────────────────

export async function readState() {
  return fromJson(await getRedis().get(STATE_KEY));
}

export async function writeState(state) {
  await getRedis().set(STATE_KEY, JSON.stringify(state));
}

/** Manche déjà publiée aujourd'hui (date UTC) : garde-fou anti-double-post. */
export async function alreadyPostedThisWeek(now = new Date()) {
  const state = await readState();
  return String(state?.startedAt ?? "").slice(0, 10) === new Date(now).toISOString().slice(0, 10);
}

/** Record collectif de la plage : { essais, joueurs, gameId, plage } ou null.
 * Un record d'une autre plage ne compte pas (sans plage : 1000). */
export async function readRecord(plage = PLAGE_MAX) {
  const record = fromJson(await getRedis().get(RECORD_KEY));
  return record && (record.plage ?? PLAGE_HISTORIQUE) === plage ? record : null;
}

/** Enregistre la manche trouvée si elle bat le record de sa plage (et remplace
 * celui d'une autre plage). Renvoie true si nouveau record. */
export async function majRecord({ essais, joueurs, gameId, plage = PLAGE_MAX }) {
  const record = await readRecord(plage);
  if (record && record.essais <= essais) return false;
  await getRedis().set(RECORD_KEY, JSON.stringify({ essais, joueurs, gameId, plage }));
  return true;
}

/** Compteurs publics d'une manche : { essais, joueurs }. */
export async function compteurs(gameId) {
  const [essais, joueurs] = await Promise.all([getRedis().get(compteurKey(gameId)), getRedis().hlen(essaisKey(gameId))]);
  return { essais: Number(essais) || 0, joueurs: Number(joueurs) || 0 };
}

/** Nombres proposés par un joueur, dans l'ordre. */
export async function essaisDuJoueur(gameId, discordId) {
  return listeNombres(await getRedis().hget(essaisKey(gameId), discordId));
}

/** Nombre de joueurs ayant proposé le jour de `now` (heure de Paris). */
export async function joueursDuJour(gameId, now = Date.now()) {
  return Number(await getRedis().scard(jourKey(gameId, jourDeJeu(now)))) || 0;
}

/**
 * Données du plateau d'une manche (rendu d'image) : nombres distincts
 * proposés, plage et record. Manche autre que la manche en cours : plage de
 * 10 000. Jamais le nombre caché (une fois trouvé, le plateau disparaît au
 * profit de l'annonce de victoire).
 */
export async function donneesPlateau(gameId) {
  const [state, nombres] = await Promise.all([readState(), getRedis().hkeys(nombresKey(gameId))]);
  const courante = state?.gameId === gameId ? state : null;
  const plage = courante ? plageDe(courante) : PLAGE_MAX;
  const record = await readRecord(plage);
  return {
    nombres: (nombres ?? []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= plage),
    plage,
    record: record?.essais ?? null,
  };
}

/** Le joueur a-t-il proposé un nombre dans cette manche ? (/kevina) */
export async function hasPlayerInteracted(gameId, discordId) {
  return (await getRedis().hget(essaisKey(gameId), discordId)) != null;
}

/** Bilan d'une manche terminée (pour la publication suivante). */
export async function bilanManche(state) {
  if (!state?.gameId) return null;
  const { essais, joueurs } = await compteurs(state.gameId);
  return { gameId: state.gameId, cible: state.cible, essais, joueurs, trouve: state.trouve ?? null };
}

/** Résumé d'une manche pour le bouton « Manche précédente » (pur) :
 * { gameId, cible, plage, essais, joueurs, trouve }. */
export function resumeManche(bilan, plage) {
  if (!bilan) return null;
  const { gameId, cible, essais, joueurs, trouve } = bilan;
  return { gameId, cible, plage, essais, joueurs, trouve: trouve ? { pseudo: trouve.pseudo, nombre: trouve.nombre } : null };
}

/** Nouvelle manche : nouveau nombre caché, purge des clés de la précédente
 * (résumée avant la purge dans `precedente`). */
export async function startNewGame(channelId, { now = new Date(), alea = Math.random } = {}) {
  const previous = await readState();
  const gameId = gameIdPour(now);
  // Relance le même jour : la manche précédente reste celle d'avant
  const precedente = previous?.gameId === gameId ? (previous.precedente ?? null) : resumeManche(await bilanManche(previous), plageDe(previous));
  const state = {
    gameId,
    plage: PLAGE_MAX,
    cible: tirerCible(alea, PLAGE_MAX),
    startedAt: new Date(now).toISOString(),
    channelId,
    messageId: null,
    trouve: null,
    precedente,
  };
  // Une relance le même jour (rattrapage --force) réutilise le même gameId :
  // ses compteurs repartent de zéro.
  const anciens = [previous?.gameId, state.gameId].filter(Boolean);
  await getRedis().del(...anciens.flatMap((id) => [compteurKey(id), essaisKey(id), nombresKey(id), trouveKey(id), majKey(id)]));
  await writeState(state);
  return state;
}

/** true au plus une fois toutes les MAJ_COMPTEUR_SECONDES (SET NX EX). */
export async function reserverMaj(gameId) {
  return Boolean(await getRedis().set(majKey(gameId), "1", { nx: true, ex: MAJ_COMPTEUR_SECONDES }));
}

// ── Proposition ─────────────────────────────────────────────────

/**
 * Contrôle au clic sur « Proposer », avant d'ouvrir la Modal (lecture seule) :
 * { statut: "ok", plage } si le joueur peut proposer, sinon
 * { statut: "fermee" | "deja_joue", … } au format de `proposer()`. `proposer()` refait ces contrôles à l'envoi.
 */
export async function blocageProposition(gameId, discordId, { now = Date.now() } = {}) {
  const state = await readState();
  if (!state || state.gameId !== gameId) return { statut: "fermee", trouve: null, mesEssais: [] };
  const [avant, dejaJoue] = await Promise.all([
    essaisDuJoueur(gameId, discordId),
    getRedis().sismember(jourKey(gameId, jourDeJeu(now)), discordId),
  ]);
  const plage = plageDe(state);
  const mesEssais = avant.map((n) => ({ nombre: n, indice: indice(n, state.cible, plage) }));
  if (state.trouve) return { statut: "fermee", trouve: state.trouve, mesEssais };
  if (Number(dejaJoue) === 1) return { statut: "deja_joue", mesEssais };
  return { statut: "ok", plage };
}

/**
 * Joue la proposition d'un joueur. Renvoie { statut, … } :
 * - "fermee" : manche inconnue ou déjà trouvée (`trouve`) ;
 * - "invalide" : saisie hors de la plage de la manche (essai non compté, `plage`) ;
 * - "redite" : nombre déjà proposé par ce joueur (essai non compté, `indice`) ;
 * - "deja_joue" : proposition du jour déjà faite ;
 * - "trouve" : nombre caché trouvé (victoire du serveur, `essais`, `joueurs`) ;
 * - "rate" : indice de distance (`indice`, `dejaPropose` si un autre joueur l'avait proposé).
 * Toujours `mesEssais` : [{ nombre, indice }] du joueur après l'essai.
 */
export async function proposer(gameId, discordId, username, saisie, { now = Date.now() } = {}) {
  const redis = getRedis();
  const state = await readState();
  if (!state || state.gameId !== gameId) return { statut: "fermee", trouve: null, mesEssais: [] };
  const avant = await essaisDuJoueur(gameId, discordId);
  const plage = plageDe(state);
  const avecIndices = (liste) => liste.map((n) => ({ nombre: n, indice: indice(n, state.cible, plage) }));
  if (state.trouve) return { statut: "fermee", trouve: state.trouve, mesEssais: avecIndices(avant) };

  const nombre = lireNombre(saisie, plage);
  if (nombre == null) return { statut: "invalide", plage, mesEssais: avecIndices(avant) };
  if (avant.includes(nombre)) return { statut: "redite", nombre, indice: indice(nombre, state.cible, plage), mesEssais: avecIndices(avant) };

  // Une proposition par jour : SADD atomique (deux clics simultanés n'en font qu'un)
  const cleJour = jourKey(gameId, jourDeJeu(now));
  if (Number(await redis.sadd(cleJour, discordId)) === 0) return { statut: "deja_joue", mesEssais: avecIndices(avant) };

  const mes = [...avant, nombre];
  const [essais, , nouveauNombre] = await redis
    .pipeline()
    .incr(compteurKey(gameId))
    .hset(essaisKey(gameId), { [discordId]: mes.join(",") })
    .hsetnx(nombresKey(gameId), String(nombre), discordId)
    .expire(cleJour, TTL_JOUR_SECONDES)
    .expire(compteurKey(gameId), TTL_MANCHE_SECONDES)
    .expire(essaisKey(gameId), TTL_MANCHE_SECONDES)
    .expire(nombresKey(gameId), TTL_MANCHE_SECONDES)
    .exec();
  await noterManche(discordId, "cachecache", gameId, new Date(now));
  const dejaPropose = Number(nouveauNombre) === 0;

  if (nombre !== state.cible) {
    return { statut: "rate", nombre, indice: indice(nombre, state.cible, plage), dejaPropose, mesEssais: avecIndices(mes) };
  }

  // Trouvé : un seul gagnant (SET NX), même en cas de clics simultanés
  if (!(await redis.set(trouveKey(gameId), discordId, { nx: true, ex: TTL_MANCHE_SECONDES }))) {
    return { statut: "fermee", trouve: (await readState())?.trouve ?? null, mesEssais: avecIndices(mes) };
  }
  const joueurs = Number(await redis.hlen(essaisKey(gameId))) || 1;
  const trouve = { discordId, pseudo: username, nombre, essais: Number(essais), joueurs, at: new Date(now).toISOString() };
  // Relecture : messageId peut avoir été écrit après la lecture initiale
  const actuel = (await readState()) ?? state;
  await writeState({ ...actuel, trouve });
  const nouveauRecord = await majRecord({ essais: trouve.essais, joueurs, gameId, plage });
  return { statut: "trouve", nombre, ...trouve, nouveauRecord, mesEssais: avecIndices(mes) };
}

/** Remise à zéro complète (état, record, clés de la manche en cours). Destructif. */
export async function resetCacheCache() {
  const state = await readState();
  const id = state?.gameId;
  const cles = [STATE_KEY, RECORD_KEY];
  if (id) cles.push(compteurKey(id), essaisKey(id), nombresKey(id), trouveKey(id), majKey(id));
  await getRedis().del(...cles);
}
