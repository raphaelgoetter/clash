#!/usr/bin/env node
// postTresor.js
// Publie (à la main ou par le cron, vers 8h14 et 18h04) l'étape suivante de
// la Carte au trésor. Sans partie en cours : jour d'annonce (jamais le Jour 1
// directement). Ensuite : indice du matin, indice du soir, et révélation
// après le dernier soir (relevé des points avant chaque étape).
//
// Usage :
//   node jeux/scripts/postTresor.js                  — salon de test
//   node jeux/scripts/postTresor.js --public         — salon public
//   node jeux/scripts/postTresor.js --dry-run        — aperçu, sans écrire ni publier
//   node jeux/scripts/postTresor.js --no-ping        — sans ping @MINI-JEUX
//   node jeux/scripts/postTresor.js --require-active — rien sans partie lancée (cron)
//   node jeux/scripts/postTresor.js --force          — avance même si l'étape n'est pas finie
//   node jeux/scripts/postTresor.js --sans-pnj       — salon de test sans les 5 joueurs fictifs (PNJ)

import "../env.js";
import { arreterSiFerme } from "../phase.js";

import { postTresor } from "../discord/handlers/tresor.js";

const DRY_RUN = process.argv.includes("--dry-run");
const PUBLIC = process.argv.includes("--public");
// Phase d'ouverture (jeux/phase.js) : bloc fermé → arrêt sans erreur en public
arreterSiFerme("speciaux", { estPublic: PUBLIC });
const REQUIRE_ACTIVE = process.argv.includes("--require-active");
// Garde-fou utile seulement sur le salon public (seule cible du cron)
const FORCE = process.argv.includes("--force") || !PUBLIC;
// Jamais de ping hors salon public (verrouillé aussi dans postTresor)
const NO_PING = process.argv.includes("--no-ping") || !PUBLIC;
// Salon de test : 5 PNJ placent leurs pions après chaque indice (jamais sur le salon public)
const PNJ = !PUBLIC && !process.argv.includes("--sans-pnj");

const channelId = PUBLIC ? process.env.DISCORD_CHANNEL_JEUX_PUBLIC : process.env.DISCORD_CHANNEL_JEUX_TEST;
if (!channelId) {
  console.error(`Variable d'environnement manquante : ${PUBLIC ? "DISCORD_CHANNEL_JEUX_PUBLIC" : "DISCORD_CHANNEL_JEUX_TEST"}`);
  process.exit(1);
}

(async () => {
  try {
    const result = await postTresor(channelId, {
      dryRun: DRY_RUN,
      noPing: NO_PING,
      isPublic: PUBLIC,
      requireActiveState: REQUIRE_ACTIVE,
      force: FORCE,
      pnj: PNJ,
    });

    if (result.skipped) {
      console.log(
        result.reason === "pasEncore"
          ? `Rien à faire pour l'instant (« ${result.phase} » publié le ${result.publishedAt}). --force si l'avancée est volontaire.`
          : "Aucune partie active, rien à publier (cron sans lancement manuel préalable).",
      );
      return;
    }
    if (result.wrongChannel) {
      console.error(
        `Une partie est déjà active sur un AUTRE salon (${result.activeChannelId}), rien n'est publié ici. ` +
          `Partie de test oubliée ? "npm run tresor:reset" puis relance sur le bon salon.`,
      );
      process.exit(1);
    }
    if (result.termine) {
      console.log("Partie déjà terminée, rien à publier.");
      return;
    }
    const etape = (r) =>
      r.final ? "Révélation" : r.phase === "annonce" ? "Jour d'annonce" : `Jour ${r.jour} (${r.phase === "soir" ? "indice du soir" : "indice du matin"})`;
    if (DRY_RUN) {
      const quoi = etape(result);
      console.log(`DRY-RUN (salon ${channelId}) : ${quoi}`);
      console.log(JSON.stringify({ embeds: result.embeds, components: result.components || [] }, null, 2));
      return;
    }
    console.log(`${etape(result)} publié dans ${channelId} (message ${result.message.id}).`);
  } catch (err) {
    console.error("Échec de la publication :", err.message);
    process.exit(1);
  }
})();
