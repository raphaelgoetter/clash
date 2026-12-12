#!/usr/bin/env node
// pokedexStatus.js
// État courant du Pokédex sans Discord : jour, marché, gagnant éventuel,
// joueurs du jour, joueurs d'hier pas encore revenus, détenteurs de
// légendaires et retardataires.
//
// Usage :
//   node jeux/scripts/pokedexStatus.js           — partie publique
//   node jeux/scripts/pokedexStatus.js --test    — salon de test (clés pokedex:test:*)

import "../env.js";

import { loadPokedex, readState, lireJoueursActifs, estPnj } from "../services/pokedex.js";
import { exemplaires } from "../services/pokedexRules.js";

const espace = process.argv.includes("--test") ? "test" : "public";
const liste = (noms) => (noms.length ? noms.join(", ") : "aucun");

(async () => {
  try {
    const { index } = await loadPokedex();
    const state = await readState(espace);
    if (!state) {
      console.log(`Aucune partie lancée (${espace}).`);
      return;
    }
    const jour = state.jour;
    console.log(`[${espace}] Jour ${jour}${state.pause ? " · EN PAUSE" : ""} · marché : ${state.marche.map((id) => index.nom(id)).join(", ")}`);
    if (state.termine) console.log(`Partie terminée : ${state.termine.username} (jour ${state.termine.jour}).`);

    const joueurs = (await lireJoueursActifs(espace))
      .map(({ discordId, joueur }) => ({ nom: `${joueur.n || discordId}${estPnj(discordId) ? " (PNJ)" : ""}`, joueur }))
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

    // Joueurs ayant capturé aujourd'hui
    const duJour = joueurs.filter(({ joueur }) => joueur.j === jour).map(({ nom }) => nom);
    console.log(`\nJoueurs du jour ${jour} (${duJour.length}/${joueurs.length}) : ${liste(duJour)}`);

    // Joueurs d'hier qui n'ont pas encore capturé aujourd'hui
    const enAttente = joueurs.filter(({ joueur }) => joueur.j === jour - 1).map(({ nom }) => nom);
    console.log(`\nJoués hier, pas encore aujourd'hui (${enAttente.length}) : ${liste(enAttente)}`);

    // Détenteurs de légendaires (×N pour les doubles)
    const legendaires = joueurs
      .map(({ nom, joueur }) => ({
        nom,
        ids: index.parRarete.legendaire.filter((id) => exemplaires(joueur, id) > 0),
        joueur,
      }))
      .filter(({ ids }) => ids.length)
      .sort((a, b) => b.ids.length - a.ids.length);
    // Total des légendaires différents de chaque joueur (doubles non comptés), puis détenteurs
    const nbLegendaires = legendaires.reduce((s, { ids }) => s + ids.length, 0);
    console.log(`\nLégendaires (${nbLegendaires}, chez ${legendaires.length} joueur${legendaires.length > 1 ? "s" : ""}) :`);
    if (!legendaires.length) console.log("aucun");
    for (const { nom, ids, joueur } of legendaires) {
      console.log(`- ${nom} : ${ids.map((id) => `${index.nom(id)}${exemplaires(joueur, id) > 1 ? ` ×${exemplaires(joueur, id)}` : ""}`).join(", ")}`);
    }

    // Retardataires : ni aujourd'hui ni hier (au moins un jour manqué)
    const retards = joueurs
      .filter(({ joueur }) => joueur.j < jour - 1)
      .map(({ nom, joueur }) => ({ nom, dernier: joueur.j, manques: jour - 1 - joueur.j }))
      .sort((a, b) => b.manques - a.manques);
    console.log(`\nRetardataires (${retards.length}) :`);
    if (!retards.length) console.log("aucun");
    for (const r of retards) {
      console.log(`- ${r.nom} : ${r.dernier ? `dernière capture jour ${r.dernier} (${r.manques} jour${r.manques > 1 ? "s" : ""} manqué${r.manques > 1 ? "s" : ""})` : "jamais capturé"}`);
    }
  } catch (err) {
    console.error("Échec :", err.message);
    process.exit(1);
  }
})();
