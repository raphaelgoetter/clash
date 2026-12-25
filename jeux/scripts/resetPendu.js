#!/usr/bin/env node
// resetPendu.js
// Remet à zéro le mini-jeu Pendu : plus de manche active, mots déjà joués
// oubliés, parties, classements et archives effacés. Destructif, à utiliser
// avec précaution une fois le jeu en production. Le duel `/pendu`
// (clés penduduel:*) n'est pas touché.
//
// Usage : node jeux/scripts/resetPendu.js

import "../env.js";

import { resetGame } from "../services/pendu.js";

(async () => {
  try {
    await resetGame();
    console.log("Mini-jeu Pendu remis à zéro : plus de manche active, historique effacé.");
  } catch (err) {
    console.error("Échec de la remise à zéro :", err.message);
    process.exit(1);
  }
})();
