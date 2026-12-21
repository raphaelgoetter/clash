#!/usr/bin/env node
// resetYeux.js
// Remet à zéro le jeu Dans les yeux : plus de manche active (la prochaine
// repart au début du catalogue), participants, classements et archives
// effacés. Destructif, à utiliser avec précaution une fois le jeu en
// production.
//
// Usage : node jeux/scripts/resetYeux.js

import "../env.js";

import { resetGame } from "../services/yeux.js";

(async () => {
  try {
    await resetGame();
    console.log("Jeu Dans les yeux remis à zéro : plus de manche active, historique effacé.");
  } catch (err) {
    console.error("Échec de la remise à zéro :", err.message);
    process.exit(1);
  }
})();
