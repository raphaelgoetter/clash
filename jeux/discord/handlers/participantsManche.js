// ============================================================
// participantsManche.js — pied commun du post public des mini-jeux :
// « 👥 12 participants · 📆 Nouvelle manche : samedi prochain. »
//
// L'embed publié est gardé dans l'état de la manche (`state.embed`, pied
// sans compteur) ; à chaque nouveau joueur, seul son pied est réécrit. La
// même URL d'image garde la pièce jointe déjà envoyée (discordImagesJointes.js).
// ============================================================

import { editRoundMessage } from "@clash/commun/discordMessages.js";

export function piedProchaineManche(jour) {
  return `📆 Nouvelle manche : ${jour} prochain.`;
}

export function piedAvecParticipants(pied, n) {
  return n > 0 ? `👥 ${n} participant${n > 1 ? "s" : ""} · ${pied}` : pied;
}

// Enveloppe un handler d'interaction `(webhookUrl, gameId, …)` : si le
// nombre de joueurs de la manche (`compter(gameId)`) a augmenté pendant
// l'interaction, met à jour le pied du post public. Best-effort.
export function suivreParticipants({ readState, compter, label }, handler) {
  return async (webhookUrl, gameId, ...rest) => {
    let avant = null;
    try {
      avant = await compter(gameId);
    } catch (err) {
      console.warn(`[${label}] Échec du compteur de participants:`, err.message);
    }
    await handler(webhookUrl, gameId, ...rest);
    try {
      if (avant == null) return;
      const apres = await compter(gameId);
      if (apres <= avant) return;
      const state = await readState();
      if (state?.gameId !== gameId || !state.embed) return;
      const embed = { ...state.embed, footer: { text: piedAvecParticipants(state.embed.footer.text, apres) } };
      await editRoundMessage(state, { embeds: [embed] }, label);
    } catch (err) {
      console.warn(`[${label}] Échec du compteur de participants:`, err.message);
    }
  };
}
