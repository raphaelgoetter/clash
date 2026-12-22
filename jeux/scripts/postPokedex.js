#!/usr/bin/env node
// postPokedex.js
// Publie (à la main ou par le cron, vers 8 h) le jour suivant du Pokédex.
// Premier lancement : présentation et premier marché. Ensuite : récap de la
// veille, top et marché du jour. La partie s'arrête d'elle-même à la
// victoire ; --pause suspend le cron sans rien effacer, un lancement manuel
// le relance.
//
// Usage :
//   node jeux/scripts/postPokedex.js                  — salon de test (clés pokedex:test:*)
//   node jeux/scripts/postPokedex.js --public         — salon public
//   node jeux/scripts/postPokedex.js --dry-run        — aperçu, sans écrire ni publier
//   node jeux/scripts/postPokedex.js --no-ping        — sans ping @MINI-JEUX (lancement)
//   node jeux/scripts/postPokedex.js --require-active — rien sans partie lancée, en pause ou terminée (cron)
//   node jeux/scripts/postPokedex.js --force          — publie même moins de 8 h après la veille
//   node jeux/scripts/postPokedex.js --sans-pnj       — salon de test sans les 5 joueurs fictifs (PNJ)
//   node jeux/scripts/postPokedex.js --public --pause — met le jeu public en pause

import "../env.js";
import { arreterSiFerme } from "../phase.js";

import { postPokedex, mettreEnPause } from "../discord/handlers/pokedex.js";

const DRY_RUN = process.argv.includes("--dry-run");
const PUBLIC = process.argv.includes("--public");
// Phase d'ouverture (jeux/phase.js) : bloc fermé → arrêt sans erreur en public
arreterSiFerme("pokedex", { estPublic: PUBLIC });
const PAUSE = process.argv.includes("--pause");
const REQUIRE_ACTIVE = process.argv.includes("--require-active");
// Garde-fou utile seulement sur le salon public (seule cible du cron)
const FORCE = process.argv.includes("--force") || !PUBLIC;
// Jamais de ping hors salon public (verrouillé aussi dans postPokedex)
const NO_PING = process.argv.includes("--no-ping") || !PUBLIC;
// Salon de test : 5 PNJ jouent chaque jour (jamais sur le salon public)
const PNJ = !PUBLIC && !process.argv.includes("--sans-pnj");

(async () => {
  try {
    if (PAUSE) {
      const ok = await mettreEnPause(PUBLIC ? "public" : "test");
      console.log(ok ? "Pokédex en pause : le cron ne publie plus. Relance par workflow_dispatch." : "Aucune partie lancée, rien à mettre en pause.");
      return;
    }

    const channelId = PUBLIC ? process.env.DISCORD_CHANNEL_JEUX_PUBLIC : process.env.DISCORD_CHANNEL_JEUX_TEST;
    if (!channelId) {
      console.error(`Variable d'environnement manquante : ${PUBLIC ? "DISCORD_CHANNEL_JEUX_PUBLIC" : "DISCORD_CHANNEL_JEUX_TEST"}`);
      process.exit(1);
    }

    const result = await postPokedex(channelId, {
      dryRun: DRY_RUN,
      noPing: NO_PING,
      isPublic: PUBLIC,
      requireActiveState: REQUIRE_ACTIVE,
      force: FORCE,
      pnj: PNJ,
    });

    if (result.skipped) {
      const raisons = {
        pasEncore: `Rien à faire pour l'instant (jour publié le ${result.publishedAt}). --force si la publication est volontaire.`,
        pause: "Jeu en pause, rien à publier (relance par workflow_dispatch).",
        termine: `Partie terminée (${result.termine?.username} a complété le Pokédex au jour ${result.termine?.jour}). Nouvelle partie : npm run pokedex:reset -- --public puis lancement manuel.`,
      };
      console.log(raisons[result.reason] ?? "Aucune partie lancée, rien à publier (cron sans lancement manuel préalable).");
      return;
    }
    if (result.wrongChannel) {
      console.error(`Le jeu tourne sur un AUTRE salon (${result.activeChannelId}), rien n'est publié ici.`);
      process.exit(1);
    }
    if (DRY_RUN) {
      console.log(`DRY-RUN (salon ${channelId}) : Pokédex jour ${result.jour}`);
      console.log(JSON.stringify({ embeds: result.embeds, components: result.components || [] }, null, 2));
      return;
    }
    console.log(`Pokédex jour ${result.jour} publié dans ${channelId} (message ${result.message.id}).`);
  } catch (err) {
    console.error("Échec de la publication du jour :", err.message);
    process.exit(1);
  }
})();
