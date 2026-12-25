// ============================================================
// plusRapides.js (handler) — Publication de « ⚡ Les plus rapides » d'une
// manche (voir jeux/services/plusRapides.js), appelée par chaque mini-jeu
// concerné juste après une bonne réponse.
//
// Manche du salon public des jeux : message dans le salon général
// (DISCORD_CHANNEL_GENERAL, projet Vercel `kevina`), avec un lien vers le
// salon des jeux. Manche d'un autre salon (test) : message dans ce salon.
// Jamais de ping : pseudos en texte, allowed_mentions vide.
// Best-effort : une erreur ne bloque jamais la réponse du joueur.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import { construireMessage, noterTrouve } from "../../services/plusRapides.js";

// Salon du message : salon général pour une manche publique, sinon le salon
// de la manche. Null si le salon général n'est pas configuré. Pure.
export function salonDuMessage(channelId, env = process.env) {
  if (!channelId) return null;
  if (channelId !== env.DISCORD_CHANNEL_JEUX_PUBLIC) return channelId;
  return env.DISCORD_CHANNEL_GENERAL || null;
}

/**
 * Bonne réponse de `discordId` sur la manche `gameId` (publiée à `debut`
 * dans `channelId`), à l'heure `at`. Publie le message au SEUIL_RAPIDES-ième
 * joueur.
 */
export async function signalerTrouve({ prefixe, gameId, channelId, debut, discordId, pseudo, at }) {
  try {
    // Sans salon (DISCORD_CHANNEL_GENERAL manquant) : joueur noté, message
    // publié à la première bonne réponse qui suit sa configuration
    const salon = salonDuMessage(channelId);
    const rapides = await noterTrouve({ prefixe, gameId, discordId, pseudo, at, publier: Boolean(salon) });
    if (!salon) console.warn(`[Plus rapides] ${prefixe} : DISCORD_CHANNEL_GENERAL manquant, message non publié.`);
    if (!rapides) return;
    const content = construireMessage({ prefixe, debut, rapides, salonJeux: channelId });
    const res = await fetchDiscord(`https://discord.com/api/v10/channels/${salon}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
    });
    if (!res.ok) console.error(`[Plus rapides] ${prefixe} : envoi refusé (${res.status}).`);
  } catch (err) {
    console.error(`[Plus rapides] ${prefixe} : échec`, err.message);
  }
}

// Raccourci des jeux à état de manche classique ({ gameId, channelId,
// startedAt }).
export function signalerTrouveManche(prefixe, state, discordId, pseudo, at) {
  return signalerTrouve({ prefixe, gameId: state?.gameId, channelId: state?.channelId, debut: state?.startedAt, discordId, pseudo, at });
}
