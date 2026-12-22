#!/usr/bin/env node
// postCacheCache.js
// Publie la manche de Cache-cache du jeudi (bilan de la manche précédente
// puis nouveau nombre caché). Point d'entrée du cron (jeux-cachecache.yml) :
// hors paires, pas d'orchestrateur.
//
// Usage :
//   node jeux/scripts/postCacheCache.js               — poste sur le salon de test
//   node jeux/scripts/postCacheCache.js --public       — poste sur le salon public
//   node jeux/scripts/postCacheCache.js --dry-run      — aperçu console, sans écrire ni poster
//   node jeux/scripts/postCacheCache.js --force        — ignore le jour et le garde-fou anti-double-post
//   node jeux/scripts/postCacheCache.js --no-ping      — poste sans pinger @MINI-JEUX

import "../env.js";
import { arreterSiFerme } from "../phase.js";

import { postCacheCache } from "../discord/handlers/cachecache.js";

const DRY_RUN = process.argv.includes("--dry-run");
const PUBLIC = process.argv.includes("--public");
// Phase d'ouverture (jeux/phase.js) : bloc fermé → arrêt sans erreur en public
arreterSiFerme("minijeux", { estPublic: PUBLIC });
const FORCE = process.argv.includes("--force");
// Jamais de ping sur le salon de test, même sans --no-ping explicite.
const NO_PING = process.argv.includes("--no-ping") || !PUBLIC;
// Jour de publication : jeudi (UTC, comme le cron)
const JEUDI = 4;

const channelId = PUBLIC ? process.env.DISCORD_CHANNEL_JEUX_PUBLIC : process.env.DISCORD_CHANNEL_JEUX_TEST;
if (!channelId) {
  console.error(`Variable d'environnement manquante : ${PUBLIC ? "DISCORD_CHANNEL_JEUX_PUBLIC" : "DISCORD_CHANNEL_JEUX_TEST"}`);
  process.exit(1);
}

(async () => {
  try {
    if (!DRY_RUN && !FORCE && new Date().getUTCDay() !== JEUDI) {
      console.log("Pas de publication : Cache-cache se publie le jeudi (--force pour passer outre).");
      return;
    }
    const result = await postCacheCache(channelId, { dryRun: DRY_RUN, noPing: NO_PING, isPublic: PUBLIC, force: FORCE });

    if (DRY_RUN) {
      console.log(`DRY-RUN — prochaine manche de Cache-cache (salon ${channelId})`);
      console.log(`  Ping @MINI-JEUX : ${result.pingRoleId ? "oui" : "non"}`);
      console.log(`  Bilan : ${result.bilan ?? "aucun (pas de manche précédente)"}`);
      console.log(JSON.stringify({ embeds: [result.embed], components: result.components }, null, 2));
      return;
    }

    if (result.skipped) {
      console.log(`Pas de publication cette fois-ci — raison : ${result.reason}`);
      return;
    }

    console.log(`Manche de Cache-cache postée dans ${channelId} (message ${result.message.id}).`);
  } catch (err) {
    console.error("Échec de la publication de Cache-cache :", err.message);
    process.exit(1);
  }
})();
