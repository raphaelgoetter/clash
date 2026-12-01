#!/usr/bin/env node
// pokedexStatus.js
// État courant du Pokédex sans Discord : jour, marché, gagnant éventuel,
// classement de tous les collectionneurs (par rareté et doubles).
//
// Usage :
//   node jeux/scripts/pokedexStatus.js           — partie publique
//   node jeux/scripts/pokedexStatus.js --test    — salon de test (clés pokedex:test:*)

import "../env.js";

import { loadPokedex, readState, lireJoueursActifs, estPnj } from "../services/pokedex.js";
import { bilan, classement, memeRang, ligneRaretes, ligneDoubles, NB_A_COLLECTIONNER } from "../services/pokedexRules.js";
import { rangExAequo } from "@clash/commun/classement.js";

const espace = process.argv.includes("--test") ? "test" : "public";

(async () => {
  try {
    const { index } = await loadPokedex();
    const state = await readState(espace);
    if (!state) {
      console.log(`Aucune partie lancée (${espace}).`);
      return;
    }
    console.log(`[${espace}] Salon ${state.channelId} · message ${state.messageId} · publié le ${state.publishedAt}${state.pause ? " · EN PAUSE" : ""}`);
    console.log(`Jour ${state.jour} · marché : ${state.marche.map((id) => index.nom(id)).join(", ")}`);
    if (state.termine) console.log(`Partie terminée : ${state.termine.username} (jour ${state.termine.jour}).`);

    const entrees = (await lireJoueursActifs(espace)).map(({ discordId, joueur }) => {
      const b = bilan(joueur, index);
      return { discordId, username: `${joueur.n || discordId}${estPnj(discordId) ? " (PNJ)" : ""}`, total: b.total, legendaires: b.parRarete.legendaire.a, b, joueur };
    });
    const ranking = classement(entrees);
    console.log(`\n${ranking.length} collectionneur(s) :`);
    ranking.forEach((r, i) =>
      console.log(`${rangExAequo(ranking, i, memeRang)}. ${r.username} : ${r.total}/${NB_A_COLLECTIONNER} · ${ligneRaretes(r.b)} · doubles ${ligneDoubles(r.b)} · dernière capture jour ${r.joueur.j}`),
    );
  } catch (err) {
    console.error("Échec :", err.message);
    process.exit(1);
  }
})();
