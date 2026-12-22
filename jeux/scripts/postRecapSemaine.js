#!/usr/bin/env node
// postRecapSemaine.js
// Publie le récap hebdomadaire des jeux de Kévina (dimanche soir, seul jour
// sans mini-jeu). Point d'entrée du cron (jeux-recap-semaine.yml). Jamais de
// ping, même en public.
//
// Usage :
//   node jeux/scripts/postRecapSemaine.js               — poste sur le salon de test
//   node jeux/scripts/postRecapSemaine.js --public      — poste dans le salon général
//   node jeux/scripts/postRecapSemaine.js --dry-run     — aperçu console, sans écrire ni poster
//   node jeux/scripts/postRecapSemaine.js --force       — ignore le jour et l'anti-doublon de la semaine

import "../env.js";
import { arreterSiFerme } from "../phase.js";

import { postRecapSemaine } from "../discord/handlers/recapSemaine.js";

const DRY_RUN = process.argv.includes("--dry-run");
const PUBLIC = process.argv.includes("--public");
// Phase d'ouverture (jeux/phase.js) : bloc fermé → arrêt sans erreur en public
arreterSiFerme("minijeux", { estPublic: PUBLIC });
const FORCE = process.argv.includes("--force");
// Jour de publication : dimanche (UTC, comme le cron)
const DIMANCHE = 0;

const variable = PUBLIC ? "DISCORD_CHANNEL_GENERAL" : "DISCORD_CHANNEL_JEUX_TEST";
const channelId = process.env[variable];
if (!channelId) {
  console.error(`Variable d'environnement manquante : ${variable}`);
  process.exit(1);
}

(async () => {
  try {
    if (!DRY_RUN && !FORCE && new Date().getUTCDay() !== DIMANCHE) {
      console.log("Pas de publication : le récap se publie le dimanche (--force pour passer outre).");
      return;
    }
    const result = await postRecapSemaine(channelId, { dryRun: DRY_RUN, isPublic: PUBLIC, force: FORCE });

    if (result.skipped) {
      console.log(`Pas de publication (semaine du ${result.semaine}) — raison : ${result.reason}`);
      if (result.donnees) console.log(`  Joueurs : ${result.donnees.joueurs}`);
      return;
    }

    if (DRY_RUN) {
      console.log(`DRY-RUN — récap de la semaine du ${result.semaine} (salon ${channelId})`);
      console.log(result.payload.embeds[0].description);
      console.log(JSON.stringify(result.payload, null, 2));
      return;
    }

    console.log(`Récap de la semaine du ${result.semaine} posté dans ${channelId} (message ${result.message.id}).`);
  } catch (err) {
    console.error("Échec de la publication du récap hebdomadaire :", err.message);
    process.exit(1);
  }
})();
