// ============================================================
// cachecache.js — Mini-jeu collaboratif « Cache-cache » du jeudi soir :
// Kévina cache un nombre entre 1 et 1000, le serveur le cherche ensemble.
// Une proposition par joueur et par jour (jour calendaire, heure de Paris),
// indice privé de distance (jamais le sens). Hors paires et hors alternance
// saisonnière : pas de score, pas de classement, seulement un record
// collectif (le moins d'essais). Voir jeux/docs/mini-jeux.md, « Cache-cache ».
// ============================================================

import { Redis } from "@upstash/redis";
import { parisParts } from "./meowRules.js";
import { noterManche } from "./passeport.js";

export const PLAGE_MAX = 1000;
// Mise à jour du message public au plus une fois toutes les 30 s
export const MAJ_COMPTEUR_SECONDES = 30;
// Clés d'une manche : gardées le temps du bilan de la manche suivante
const TTL_MANCHE_SECONDES = 21 * 24 * 3600;
const TTL_JOUR_SECONDES = 2 * 24 * 3600;

// Paliers de distance (écart absolu), du plus chaud au plus froid
export const PALIERS = [
  { max: 20, texte: "🔥 tu brûles" },
  { max: 50, texte: "tu chauffes" },
  { max: 100, texte: "tiède" },
  { max: 200, texte: "frais" },
  { max: 350, texte: "froid" },
  { max: Infinity, texte: "🧊 tu gèles" },
];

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
export function indice(nombre, cible) {
  const ecart = Math.abs(nombre - cible);
  return PALIERS.find((p) => ecart <= p.max).texte;
}

/** Nombre entier entre 1 et PLAGE_MAX, ou null. */
export function lireNombre(saisie) {
  const t = String(saisie ?? "").trim().replace(/\s+/g, "");
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= PLAGE_MAX ? n : null;
}

export function tirerCible(alea = Math.random) {
  return 1 + Math.floor(alea() * PLAGE_MAX);
}

/** Jour de jeu (AAAA-MM-JJ, heure de Paris). */
export const jourDeJeu = (now = Date.now()) => parisParts(now).date;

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

/** Record collectif : { essais, joueurs, gameId } ou null. */
export async function readRecord() {
  return fromJson(await getRedis().get(RECORD_KEY));
}

/** Enregistre la manche trouvée si elle bat le record. Renvoie true si nouveau record. */
export async function majRecord({ essais, joueurs, gameId }) {
  const record = await readRecord();
  if (record && record.essais <= essais) return false;
  await getRedis().set(RECORD_KEY, JSON.stringify({ essais, joueurs, gameId }));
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

/** Le joueur a-t-il proposé un nombre dans cette manche ? (/mini-jeux) */
export async function hasPlayerInteracted(gameId, discordId) {
  return (await getRedis().hget(essaisKey(gameId), discordId)) != null;
}

/** Bilan d'une manche terminée (pour la publication suivante). */
export async function bilanManche(state) {
  if (!state?.gameId) return null;
  const { essais, joueurs } = await compteurs(state.gameId);
  return { gameId: state.gameId, cible: state.cible, essais, joueurs, trouve: state.trouve ?? null };
}

/** Nouvelle manche : nouveau nombre caché, purge des clés de la précédente. */
export async function startNewGame(channelId, { now = new Date(), alea = Math.random } = {}) {
  const previous = await readState();
  const state = {
    gameId: gameIdPour(now),
    cible: tirerCible(alea),
    startedAt: new Date(now).toISOString(),
    channelId,
    messageId: null,
    trouve: null,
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
 * Joue la proposition d'un joueur. Renvoie { statut, … } :
 * - "fermee" : manche inconnue ou déjà trouvée (`trouve`) ;
 * - "invalide" : saisie hors 1-1000 (essai non compté) ;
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
  const avecIndices = (liste) => liste.map((n) => ({ nombre: n, indice: indice(n, state.cible) }));
  if (state.trouve) return { statut: "fermee", trouve: state.trouve, mesEssais: avecIndices(avant) };

  const nombre = lireNombre(saisie);
  if (nombre == null) return { statut: "invalide", mesEssais: avecIndices(avant) };
  if (avant.includes(nombre)) return { statut: "redite", nombre, indice: indice(nombre, state.cible), mesEssais: avecIndices(avant) };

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
    return { statut: "rate", nombre, indice: indice(nombre, state.cible), dejaPropose, mesEssais: avecIndices(mes) };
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
  const nouveauRecord = await majRecord({ essais: trouve.essais, joueurs, gameId });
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
