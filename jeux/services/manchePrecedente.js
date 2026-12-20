// ============================================================
// manchePrecedente.js — Manche précédente d'un mini-jeu hebdomadaire, pour
// le bouton « ⏮️ Manche précédente » (réponse éphémère, voir
// jeux/discord/handlers/manchePrecedente.js).
//
// Aucune clé dédiée : la manche précédente se retrouve dans les numéros de
// manche des saisons (`<préfixe>:season:<id>:manche_numbers`, gameId → n°),
// écrits à chaque démarrage de manche, avec ou sans participant. On cherche
// d'abord dans la saison de la manche en cours, puis dans les saisons
// d'avant (alternance des paires : le jeu ne tourne qu'un mois sur deux).
//
// ⚠️ automaticDeserialization désactivée : voir frames.js (IDs Discord).
// ============================================================

import { Redis } from "@upstash/redis";

// Saisons remontées au-delà de celle de la manche en cours : l'alternance
// des paires laisse un mois sans manche, 6 couvre largement une pause.
const SAISONS_REMONTEES = 6;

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

/**
 * Manche de plus grand numéro parmi `numeros` (gameId → n°), en dessous de
 * celle de `gameIdCourant` s'il y figure. Pure.
 * @returns {{ gameId: string, seasonManche: number } | null}
 */
export function choisirManchePrecedente(numeros, gameIdCourant = null) {
  const plafond = gameIdCourant != null && numeros[gameIdCourant] != null ? Number(numeros[gameIdCourant]) : Infinity;
  let choix = null;
  for (const [gameId, brut] of Object.entries(numeros)) {
    const n = Number(brut);
    if (gameId === gameIdCourant || !(n < plafond)) continue;
    if (!choix || n > choix.seasonManche) choix = { gameId, seasonManche: n };
  }
  return choix;
}

/**
 * Manche qui précède `state` (manche en cours) pour le jeu `prefixe`.
 * Une commande par saison lue, arrêt à la première trouvée.
 * @returns {Promise<{ seasonId: number, gameId: string, seasonManche: number } | null>}
 */
export async function trouverManchePrecedente(prefixe, state) {
  if (!state?.gameId || state.seasonId == null) return null;
  for (let i = 0; i <= SAISONS_REMONTEES; i++) {
    const seasonId = Number(state.seasonId) - i;
    const numeros = pairsToObject((await getRedis().hgetall(`${prefixe}:season:${seasonId}:manche_numbers`)) || []);
    const choix = choisirManchePrecedente(numeros, i === 0 ? state.gameId : null);
    if (choix) return { seasonId, ...choix };
  }
  return null;
}

/** Résultat archivé d'un joueur sur une manche (`<préfixe>:archived:<id>`), ou null. */
export async function lireResultatArchive(prefixe, seasonId, gameId, discordId) {
  return fromJson(await getRedis().hget(`${prefixe}:archived:${seasonId}`, `${gameId}:${discordId}`));
}
