// ============================================================
// recapSemaine.js — Publication du récap hebdomadaire des jeux de Kévina
// dans le salon général (voir jeux/services/recapSemaine.js et « Récap
// hebdomadaire » dans jeux/docs/mini-jeux.md). Point d'entrée :
// jeux/scripts/postRecapSemaine.js (cron du dimanche soir).
//
// Jamais de ping, même en public : le salon général n'est pas celui des
// joueurs (`allowed_mentions: { parse: [] }`, pseudos en texte).
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import { collecterRecap, construireRecap, lireDerniereSemaine, noterPublication } from "../../services/recapSemaine.js";
import { URL_JEUX } from "../../services/urlJeux.js";

const API = "https://discord.com/api/v10";
const MINIJEUX_COLOR = 0x5865f2;
// Illustration de la taverne (suffixe ?v= à incrémenter si le fichier change :
// Discord met les images en cache par URL exacte)
const TAVERNE_IMAGE_URL = `${URL_JEUX}/images/recap/taverne.webp?v=1`;

/** Pure : message Discord du récap, avec l'illustration de la taverne. */
export function construirePayload(description) {
  return {
    embeds: [{ description, color: MINIJEUX_COLOR, image: { url: TAVERNE_IMAGE_URL } }],
    allowed_mentions: { parse: [] },
  };
}

/**
 * Publie le récap de la semaine de `now` dans `channelId`.
 * `isPublic` : salon général (anti-doublon par semaine et nouveautés
 * marquées comme annoncées) ; hors public, rien n'est écrit.
 */
export async function postRecapSemaine(channelId, { dryRun = false, isPublic = false, force = false, now = new Date() } = {}) {
  const { semaine, nouveautesCles, donnees } = await collecterRecap(now);

  if (isPublic && !dryRun && !force && (await lireDerniereSemaine()) === semaine) {
    return { skipped: true, reason: "deja-publie", semaine };
  }

  const description = construireRecap({ ...donnees, salonJeux: process.env.DISCORD_CHANNEL_JEUX_PUBLIC });
  if (!description) return { skipped: true, reason: "semaine-calme", semaine, donnees };

  const payload = construirePayload(description);
  if (dryRun) return { dryRun: true, semaine, payload, donnees };

  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");
  const res = await fetchDiscord(`${API}/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
  }
  const message = await res.json();
  if (isPublic) await noterPublication(semaine, nouveautesCles);
  return { semaine, message, payload };
}
