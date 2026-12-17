#!/usr/bin/env node
// resetPokedex.js
// Remet à zéro le Pokédex. Par défaut, seulement les clés du salon de test
// (pokedex:test:*).
//
// Usage :
//   node jeux/scripts/resetPokedex.js            — efface les clés de test
//   node jeux/scripts/resetPokedex.js --public   — DESTRUCTIF : efface aussi la partie publique
//                                                  (collections, gagnant, état)
//   … --galerie                                  — efface aussi la galerie des skins (permanente,
//                                                  gardée sinon) des espaces remis à zéro

import "../env.js";

import { resetPokedex, effacerGalerie } from "../services/pokedex.js";

const PUBLIC = process.argv.includes("--public");
const GALERIE = process.argv.includes("--galerie");

(async () => {
  try {
    await resetPokedex("test");
    if (PUBLIC) await resetPokedex("public");
    if (GALERIE) await effacerGalerie("test");
    if (GALERIE && PUBLIC) await effacerGalerie("public");
    console.log(PUBLIC ? "Pokédex remis à zéro (test ET public)." : "Pokédex : clés de test effacées (partie publique intacte).");
    console.log(GALERIE ? "Galerie des skins effacée." : "Galerie des skins conservée.");
  } catch (err) {
    console.error("Échec de la remise à zéro :", err.message);
    process.exit(1);
  }
})();
