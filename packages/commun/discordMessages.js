import { fetchDiscord } from "./discordFetch.js";

// Suppression du post de la manche précédente d'un mini-jeu hebdomadaire,
// pour ne garder qu'une seule manche visible dans le salon. Best-effort :
// un échec (message déjà supprimé à la main, permissions…) est seulement
// loggé, jamais bloquant pour la publication de la nouvelle manche.
export async function deletePreviousRoundMessage(previousState, label) {
  const token = process.env.DISCORD_TOKEN;
  const { channelId, messageId } = previousState ?? {};
  if (!token || !channelId || !messageId) return;
  try {
    const res = await fetchDiscord(
      `https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`,
      { method: "DELETE", headers: { Authorization: `Bot ${token}` } },
    );
    if (!res.ok && res.status !== 404) {
      console.warn(
        `[${label}] Échec suppression du post de la manche précédente (${res.status}).`,
      );
    }
  } catch (err) {
    console.warn(
      `[${label}] Erreur réseau à la suppression du post de la manche précédente:`,
      err.message,
    );
  }
}

// Modification du post public de la manche en cours (`state.channelId` et
// `state.messageId`), par exemple pour mettre à jour le nombre de
// participants. Seuls les champs de `payload` changent (les boutons restent
// s'ils n'y figurent pas). Best-effort : un échec est seulement loggé, la
// modification suivante corrigera l'affichage.
export async function editRoundMessage(state, payload, label) {
  const token = process.env.DISCORD_TOKEN;
  const { channelId, messageId } = state ?? {};
  if (!token || !channelId || !messageId) return;
  try {
    const res = await fetchDiscord(
      `https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`,
      {
        method: "PATCH",
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    if (!res.ok) {
      console.warn(`[${label}] Échec de la mise à jour du post de la manche (${res.status}).`);
    }
  } catch (err) {
    console.warn(`[${label}] Erreur réseau à la mise à jour du post de la manche:`, err.message);
  }
}
