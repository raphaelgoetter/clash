#!/usr/bin/env node
// postTrivia.js
// Poste manuellement (ou via cron) une nouvelle manche du jeu Trivia (QCM de
// culture Clash Royale, 4 propositions A/B/C/D). En alternance une saison
// sur deux avec Frame — voir jeux/services/jeuxculture.js et
// jeux/scripts/postJeuxCulture.js, seul point d'entrée en production. Ce script
// reste utile pour tester Trivia seul, en dehors de l'orchestrateur (comme
// postPalette.js pour Palette).
//
// Usage :
//   node jeux/scripts/postTrivia.js               — poste sur le salon de test
//   node jeux/scripts/postTrivia.js --public       — poste sur le salon public
//   node jeux/scripts/postTrivia.js --dry-run      — aperçu console, sans écrire ni poster
//   node jeux/scripts/postTrivia.js --force        — ignore le garde-fou anti-double-post
//   node jeux/scripts/postTrivia.js --public --dry-run
//   node jeux/scripts/postTrivia.js --no-ping      — poste sans pinger @MINI-JEUX
//   node jeux/scripts/postTrivia.js --geek         — Trivia Geek au lieu de Trivia (cumulable)
//   node jeux/scripts/postTrivia.js --intrus       — Intrus de l'inventaire au lieu de Trivia (cumulable)
//   node jeux/scripts/postTrivia.js --sekoidon     — Sékoidon au lieu de Trivia (cumulable)

import "../env.js";

import { postTrivia } from "../discord/handlers/trivia.js";
import { postTriviaGeek } from "../discord/handlers/triviageek.js";
import { postIntrus } from "../discord/handlers/intrus.js";
import { postSekoidon } from "../discord/handlers/sekoidon.js";

const DRY_RUN = process.argv.includes("--dry-run");
const PUBLIC = process.argv.includes("--public");
const FORCE = process.argv.includes("--force");
const GEEK = process.argv.includes("--geek");
const INTRUS = process.argv.includes("--intrus");
const SEKOIDON = process.argv.includes("--sekoidon");
const post = SEKOIDON ? postSekoidon : INTRUS ? postIntrus : GEEK ? postTriviaGeek : postTrivia;
const LABEL = SEKOIDON ? "Sékoidon" : INTRUS ? "Intrus de l'inventaire" : GEEK ? "Trivia Geek" : "Trivia";
// Jamais de ping sur le salon de test, même sans --no-ping explicite (voir
// postPalette.js pour le même garde-fou).
const NO_PING = process.argv.includes("--no-ping") || !PUBLIC;

const channelId = PUBLIC
  ? process.env.DISCORD_CHANNEL_JEUX_PUBLIC
  : process.env.DISCORD_CHANNEL_JEUX_TEST;

if (!channelId) {
  console.error(
    `Variable d'environnement manquante : ${PUBLIC ? "DISCORD_CHANNEL_JEUX_PUBLIC" : "DISCORD_CHANNEL_JEUX_TEST"}`,
  );
  process.exit(1);
}

(async () => {
  try {
    const result = await post(channelId, { dryRun: DRY_RUN, noPing: NO_PING, isPublic: PUBLIC, force: FORCE });

    if (DRY_RUN) {
      console.log(`DRY-RUN — prochaine manche (salon ${channelId}) :`);
      console.log(`  Ping @MINI-JEUX : ${result.pingRoleId ? "oui" : "non"}`);
      console.log(JSON.stringify({ embeds: [result.embed], components: result.components }, null, 2));
      return;
    }

    if (result.skipped) {
      console.log(`Pas de publication cette fois-ci — raison : ${result.reason}`);
      return;
    }

    console.log(`Manche postée dans ${channelId} — "${result.entry.label ?? result.entry.question}" (message ${result.message.id})`);
  } catch (err) {
    console.error(`Échec de la publication ${LABEL} :`, err.message);
    process.exit(1);
  }
})();
