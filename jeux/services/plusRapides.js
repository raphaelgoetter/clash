// ============================================================
// plusRapides.js — « ⚡ Les plus rapides » d'une manche de mini-jeu : dès que
// SEUIL_RAPIDES joueurs ont trouvé, un message (un seul par manche) liste
// ces premiers joueurs avec leur délai depuis la publication de la manche.
// Publication : jeux/discord/handlers/plusRapides.js.
//
// Jeux concernés (JEUX_RAPIDES) : les mini-jeux à réponse libre et
// Pêle-mêle (tous les mots trouvés). Exclus : les QCM (on y répond en
// quelques secondes) et Cache-cache.
//
// Redis (`<préfixe>:rapides:<gameId>`, TTL 10 jours) : ZSET discordId →
// heure de la bonne réponse (ms), `:pseudos` (hash), `:poste` (verrou du
// message, SET NX : posté une seule fois, même si deux joueurs trouvent à
// la même seconde).
//
// ⚠️ automaticDeserialization désactivée : voir frames.js (IDs Discord).
// ============================================================

import { Redis } from "@upstash/redis";

export const SEUIL_RAPIDES = 5;
const TTL_SECONDES = 10 * 24 * 3600;

// Préfixe Redis du jeu → nom affiché
export const JEUX_RAPIDES = {
  frame: "Trouve le film",
  synopsis: "Synopsis éclaté",
  pendu: "Pendu",
  pelemele: "Pêle-mêle",
  zoom: "Zoom truc",
  zoom2: "Zoom logo",
  platpays: "Plat Pays",
  yeux: "Dans les yeux",
};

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

const cle = (prefixe, gameId) => `${prefixe}:rapides:${gameId}`;

/** Délai lisible : « 42 s », « 2 min 13 s », « 1 h 5 min », « 2 j 3 h ». Pure. */
export function formaterDelai(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min ${s % 60} s`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} j ${h % 24} h`;
}

/**
 * Note la bonne réponse d'un joueur (une seule fois par manche). Renvoie la
 * liste des SEUIL_RAPIDES premiers ([{ discordId, pseudo, at }], du plus
 * rapide au moins rapide) au seul appel qui doit publier le message, null
 * sinon. `at` : heure de la bonne réponse (ISO ou ms).
 */
export async function noterTrouve({ prefixe, gameId, discordId, pseudo, at }) {
  if (!JEUX_RAPIDES[prefixe] || !gameId || !discordId) return null;
  const base = cle(prefixe, gameId);
  const r = getRedis();
  if (await r.get(`${base}:poste`)) return null; // message déjà publié
  const [, , , , nb] = await r
    .pipeline()
    .zadd(base, { nx: true }, { score: new Date(at).getTime(), member: String(discordId) })
    .hset(`${base}:pseudos`, { [discordId]: pseudo || "Inconnu" })
    .expire(base, TTL_SECONDES)
    .expire(`${base}:pseudos`, TTL_SECONDES)
    .zcard(base)
    .exec();
  if (Number(nb) < SEUIL_RAPIDES) return null;
  if (!(await r.set(`${base}:poste`, "1", { nx: true, ex: TTL_SECONDES }))) return null;
  const [premiers, pseudos] = await Promise.all([
    r.zrange(base, 0, SEUIL_RAPIDES - 1, { withScores: true }),
    r.hgetall(`${base}:pseudos`),
  ]);
  const noms = {};
  for (let i = 0; i < (pseudos?.length ?? 0); i += 2) noms[pseudos[i]] = pseudos[i + 1];
  const liste = [];
  for (let i = 0; i < premiers.length; i += 2) {
    const id = String(premiers[i]);
    liste.push({ discordId: id, pseudo: noms[id] ?? "Inconnu", at: Number(premiers[i + 1]) });
  }
  return liste;
}

/** Texte du message. `debut` : publication de la manche. Pure. */
export function construireMessage({ prefixe, debut, rapides, salonJeux = null }) {
  const t0 = new Date(debut).getTime();
  return [
    `# ⚡ ${JEUX_RAPIDES[prefixe]} : les ${rapides.length} plus rapides`,
    ...rapides.map((r, i) => `${i + 1}\\. ${r.pseudo} (${formaterDelai(r.at - t0)})`),
    "",
    salonJeux ? `À toi de jouer dans <#${salonJeux}> !` : "À toi de jouer !",
  ].join("\n");
}
