// Salon de l'interaction Discord en cours de traitement, posé par le point
// d'entrée (jeux/api/discord.js) pour tout le traitement, tâches de fond
// (runBackground) comprises : AsyncLocalStorage suit les promesses et les
// minuteries lancées depuis l'interaction.
//
// Sert aux registres qui ne doivent rien compter du salon de test (passeport,
// récap hebdomadaire), sans faire descendre le salon dans chaque jeu.

import { AsyncLocalStorage } from "node:async_hooks";

const contexte = new AsyncLocalStorage();

/** Exécute `fn` en notant `channelId` comme salon de l'interaction. */
export function avecSalon(channelId, fn) {
  return contexte.run({ channelId: channelId ?? null }, fn);
}

/** Vrai si l'interaction en cours vient du salon de test. */
export function estSalonTest() {
  const channelId = contexte.getStore()?.channelId;
  return Boolean(channelId) && channelId === process.env.DISCORD_CHANNEL_JEUX_TEST;
}
