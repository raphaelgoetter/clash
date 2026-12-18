#!/usr/bin/env node
// resetTresor.js
// Remet à zéro la Carte au trésor : plus de partie active, partie (solution
// et indices), pions, points et pseudos effacés. L'archive des parties
// (tresor:manches) est conservée, sauf avec --manches.
//
// Usage :
//   node jeux/scripts/resetTresor.js            — garde l'archive des parties
//   node jeux/scripts/resetTresor.js --manches  — efface aussi l'archive et la rotation des îles

import "../env.js";

import { resetTresor } from "../services/tresor.js";

const CLEAR_MANCHES = process.argv.includes("--manches");

(async () => {
  try {
    await resetTresor({ clearManches: CLEAR_MANCHES });
    console.log(`Carte au trésor remise à zéro${CLEAR_MANCHES ? ", archive des parties effacée" : " (archive des parties conservée)"}.`);
  } catch (err) {
    console.error("Échec de la remise à zéro :", err.message);
    process.exit(1);
  }
})();
