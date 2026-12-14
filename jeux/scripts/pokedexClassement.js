#!/usr/bin/env node
// pokedexClassement.js
// Classement complet figé d'un jour clos du Pokédex (enregistré à la
// publication du lendemain, avant toute capture). Sans Discord.
//
// Usage :
//   node jeux/scripts/pokedexClassement.js             — dernier jour clos, partie publique
//   node jeux/scripts/pokedexClassement.js --jour 8    — jour 8
//   node jeux/scripts/pokedexClassement.js --test      — salon de test (clés pokedex:test:*)

import "../env.js";

import { readState, lireClassement } from "../services/pokedex.js";
import { lignesTop } from "../discord/handlers/pokedex.js";

const args = process.argv.slice(2);
const espace = args.includes("--test") ? "test" : "public";
const iJour = args.indexOf("--jour");

(async () => {
  try {
    let jour = iJour >= 0 ? Number(args[iJour + 1]) : null;
    if (jour === null) {
      const state = await readState(espace);
      if (!state) {
        console.log(`Aucune partie lancée (${espace}).`);
        return;
      }
      jour = state.jour - 1;
    }
    if (!Number.isInteger(jour) || jour < 1) {
      console.log("Aucun jour clos.");
      return;
    }
    const fige = await lireClassement(espace, jour);
    if (!fige) {
      console.log(`Aucun classement enregistré pour le jour ${jour} (${espace}).`);
      return;
    }
    console.log(`[${espace}] Classement à la fin du jour ${jour} (figé le ${fige.at}, ${fige.classement.length} collectionneurs)\n`);
    // Rang écrit « 1\. » pour Discord : point non échappé en console
    for (const ligne of lignesTop(fige.classement, Infinity)) console.log(ligne.replace("\\.", "."));
  } catch (err) {
    console.error("Échec :", err.message);
    process.exit(1);
  }
})();
