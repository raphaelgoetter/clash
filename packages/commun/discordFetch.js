// ============================================================
// discordFetch.js — fetch vers l'API Discord (REST bot et webhooks
// d'interaction) avec réessai sur 429. Même signature que fetch(url, init).
//
// Sur 429, Discord donne le délai à attendre (`retry_after`, en secondes,
// dans le corps JSON, sinon en-tête `Retry-After`) : on l'attend puis on
// réessaie, au plus MAX_REESSAIS fois et ATTENTE_MAX_MS d'attente cumulée
// (durée de la fonction Vercel et fenêtre de 15 min des tokens
// d'interaction). Un délai qui dépasserait ce budget n'est pas attendu : la
// réponse 429 est renvoyée telle quelle. Les autres erreurs (4xx, 5xx,
// réseau) ne sont jamais réessayées.
//
// Limite globale (`global: true`) : le délai s'applique à toute
// l'application ; les appels suivants de la même instance attendent la fin
// de la pause avant de partir (dans le même budget).
//
// Un POST rejeté en 429 n'a pas été traité par Discord : le réessayer ne
// crée pas de doublon.
//
// Images des messages : envoyées en pièces jointes quand
// activerImagesJointes() a été appelé (voir discordImagesJointes.js).
// ============================================================

import { joindreImages } from "./discordImagesJointes.js";

export const MAX_REESSAIS = 2;
export const ATTENTE_MAX_MS = 5000;
// Délai par défaut quand Discord n'en donne aucun
const ATTENTE_DEFAUT_MS = 1000;

const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Fin de la pause globale en cours (horodatage ms), par instance
let pauseGlobaleJusqua = 0;

// Délai demandé par une réponse 429, en ms : corps JSON `retry_after`
// (secondes), sinon en-tête `Retry-After` (secondes), sinon 1 s. Lit un
// clone : le corps de la réponse reste lisible par l'appelant.
export async function delaiReessai(res) {
  let corps = null;
  try {
    corps = await res.clone().json();
  } catch {
    corps = null;
  }
  const secondes = Number(corps?.retry_after ?? res.headers?.get?.("retry-after"));
  const global = Boolean(corps?.global) || res.headers?.get?.("x-ratelimit-global") === "true";
  const ms = Number.isFinite(secondes) && secondes >= 0 ? Math.ceil(secondes * 1000) : ATTENTE_DEFAUT_MS;
  return { ms, global };
}

// `options` (tests) : fetch, sleep, now, maxReessais, attenteMaxMs
export async function fetchDiscord(url, init = {}, options = {}) {
  const {
    fetch: fetchImpl = (...args) => globalThis.fetch(...args),
    sleep = dormir,
    now = Date.now,
    maxReessais = MAX_REESSAIS,
    attenteMaxMs = ATTENTE_MAX_MS,
  } = options;
  init = await joindreImages(url, init, fetchImpl);
  let attendu = 0;
  // Pause globale en cours (429 global reçu par un autre appel)
  const pause = pauseGlobaleJusqua - now();
  if (pause > 0 && pause <= attenteMaxMs) {
    await sleep(pause);
    attendu += pause;
  }
  for (let reessai = 0; ; reessai++) {
    const res = await fetchImpl(url, init);
    if (res.status !== 429 || reessai >= maxReessais) return res;
    const { ms, global } = await delaiReessai(res);
    if (global) pauseGlobaleJusqua = Math.max(pauseGlobaleJusqua, now() + ms);
    if (attendu + ms > attenteMaxMs) {
      console.warn(`[Discord] 429 : attente de ${ms} ms hors budget, abandon.`);
      return res;
    }
    console.warn(`[Discord] 429${global ? " (global)" : ""} : nouvel essai dans ${ms} ms.`);
    await sleep(ms);
    attendu += ms;
  }
}

// Tests : remet à zéro la pause globale
export function _resetPauseGlobale() {
  pauseGlobaleJusqua = 0;
}
