#!/usr/bin/env node
// majCacheCache.js
// Rafraîchit le message public de Cache-cache après minuit (heure de Paris) :
// « Jour N » du titre et joueurs du jour du pied passent au nouveau jour, même
// si personne n'a encore proposé. Simple modification du message, sans ping.
// Point d'entrée du cron jeux-cachecache-minuit.yml ; rien à faire sans
// manche en cours ou une fois Kévina trouvée.
//
// Usage :
//   node jeux/scripts/majCacheCache.js            — met à jour le message de la manche en cours
//   node jeux/scripts/majCacheCache.js --dry-run  — aperçu console, sans rien modifier

import "../env.js";
import { arreterSiFerme } from "../phase.js";

import { readState, jourDeManche } from "../services/cachecache.js";
import { majMessagePublic } from "../discord/handlers/cachecache.js";

const DRY_RUN = process.argv.includes("--dry-run");
// Phase d'ouverture (jeux/phase.js) : rien à mettre à jour si le bloc est fermé
arreterSiFerme("minijeux");

(async () => {
  try {
    const state = await readState();
    if (!state?.messageId) {
      console.log("Pas de manche de Cache-cache en cours : rien à mettre à jour.");
      return;
    }
    if (state.trouve) {
      console.log("Kévina a déjà été trouvée : rien à mettre à jour.");
      return;
    }
    if (DRY_RUN) {
      console.log(`DRY-RUN — Cache-cache ${state.gameId} : passerait au Jour ${jourDeManche(state)} (message ${state.messageId}).`);
      return;
    }
    await majMessagePublic(state, { force: true });
    console.log(`Cache-cache ${state.gameId} : message mis à jour (Jour ${jourDeManche(state)}).`);
  } catch (err) {
    console.error("Échec de la mise à jour de Cache-cache :", err.message);
    process.exit(1);
  }
})();
