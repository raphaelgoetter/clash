// ============================================================
// archivesJeuxSupprimes.js — Lecture seule des archives Redis des jeux
// hebdomadaires supprimés (Anagram, Palette, Blind Royale, La Juste Carte)
// et des manches du Quiz (jeu spécial supprimé),
// pour que leurs résultats restent dans /mini-jeux-history et le bouton
// « 📊 Stats ».
// Le code de ces jeux n'existe plus : seules leurs clés d'archive sont relues,
// au même format qu'à l'époque (voir jeux/CONTRIBUTING.md, « Jeux supprimés »).
// ============================================================

import { Redis } from "@upstash/redis";
import { clesArchives } from "./archivesIndex.js";

// Construction paresseuse : les imports ES s'exécutent avant le
// dotenv.config() du script appelant.
let _redis = null;
function getRedis() {
  if (!_redis) {
    _redis = new Redis({
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
      // Sinon le SDK convertit les IDs Discord en Number et les corrompt.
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

// HGETALL renvoie un tableau plat [champ1, valeur1, …] sans désérialisation.
async function hgetallValues(key) {
  const flat = (await getRedis().hgetall(key)) || [];
  const values = [];
  for (let i = 1; i < flat.length; i += 2) values.push(fromJson(flat[i]));
  return values.filter(Boolean);
}

// Archives figées (plus aucune écriture) : lues une fois par instance, puis
// servies depuis la mémoire du module. Index des saisons au lieu d'un SCAN
// (archivesIndex.js, amorcé au premier appel).
const cache = new Map();
function memo(cle, fn) {
  if (!cache.has(cle)) cache.set(cle, fn().catch((err) => { cache.delete(cle); throw err; }));
  return cache.get(cle);
}

// Jeux hebdomadaires : tous les résultats de `<prefixe>:archived:<seasonId>`.
function resultatsArchives(prefixe) {
  return memo(prefixe, async () => {
    const keys = await clesArchives(getRedis(), prefixe);
    const parCle = await Promise.all(keys.map(hgetallValues));
    return parCle.flat();
  });
}

export const getAnagramResults = () => resultatsArchives("anagram");
export const getPaletteResults = () => resultatsArchives("palette");
export const getBlindRoyaleResults = () => resultatsArchives("blindroyale");
export const getLaJusteCarteResults = () => resultatsArchives("lajustecarte");

// Quiz (jeu spécial) : manches de `quiz:manches`, de la plus récente à la
// plus ancienne ({ manche, mancheId, theme, resolvedAt, ranking, winners,
// maxScore }, score de manche dans `ranking[].score`).
export async function listQuizManches({ limit = 10 } = {}) {
  return [...(await memo("quiz:manches", () => hgetallValues("quiz:manches")))].sort((a, b) => b.manche - a.manche).slice(0, limit);
}

