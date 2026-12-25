#!/usr/bin/env node
// postPendu.js
// Poste manuellement une nouvelle manche du mini-jeu Pendu (le mot de la
// semaine, le même pour tous). En production, la publication passe par
// jeux/scripts/postJeuxDeLettres.js (orchestrateur du groupe) ; ce script
// sert aux tests et aux rattrapages.
//
// Usage :
//   node jeux/scripts/postPendu.js               — poste sur le salon de test
//   node jeux/scripts/postPendu.js --public       — poste sur le salon public
//   node jeux/scripts/postPendu.js --dry-run      — aperçu console, sans écrire ni poster
//   node jeux/scripts/postPendu.js --force        — ignore le garde-fou anti-double-post
//   node jeux/scripts/postPendu.js --no-ping      — poste sans pinger @MINI-JEUX

import "../env.js";

import { postPendu } from "../discord/handlers/pendu.js";

const DRY_RUN = process.argv.includes("--dry-run");
const PUBLIC = process.argv.includes("--public");
const FORCE = process.argv.includes("--force");
// Jamais de ping sur le salon de test, même sans --no-ping explicite.
const NO_PING = process.argv.includes("--no-ping") || !PUBLIC;

const channelId = PUBLIC ? process.env.DISCORD_CHANNEL_JEUX_PUBLIC : process.env.DISCORD_CHANNEL_JEUX_TEST;
if (!channelId) {
  console.error(`Variable d'environnement manquante : ${PUBLIC ? "DISCORD_CHANNEL_JEUX_PUBLIC" : "DISCORD_CHANNEL_JEUX_TEST"}`);
  process.exit(1);
}

(async () => {
  try {
    const result = await postPendu(channelId, { dryRun: DRY_RUN, noPing: NO_PING, isPublic: PUBLIC, force: FORCE });

    if (DRY_RUN) {
      // Mot tiré pour l'aperçu seulement : la vraie manche en tirera un autre
      console.log(`DRY-RUN — prochaine manche (salon ${channelId}) : mot de ${result.embed.description.match(/\*\*(\d+) lettres\*\*/)?.[1]} lettres`);
      console.log(`  Ping @MINI-JEUX : ${result.pingRoleId ? "oui" : "non"}`);
      console.log(JSON.stringify({ embeds: [result.embed], components: result.components }, null, 2));
      return;
    }

    if (result.skipped) {
      console.log(`Pas de publication cette fois-ci — raison : ${result.reason}`);
      return;
    }

    console.log(`Manche postée dans ${channelId} (message ${result.message.id})`);
  } catch (err) {
    console.error("Échec de la publication Pendu :", err.message);
    process.exit(1);
  }
})();
