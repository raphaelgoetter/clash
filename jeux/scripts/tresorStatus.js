#!/usr/bin/env node
// tresorStatus.js
// État courant de la Carte au trésor sans Discord : étape, solution SECRÈTE,
// indices publiés, pions et points de chaque chasseur, classement provisoire.
//
// Usage : node jeux/scripts/tresorStatus.js

import "../env.js";

import {
  loadTresorConfig,
  nombreIndices,
  numeroIndice,
  readState,
  readPartie,
  listPions,
  lirePions,
  readPoints,
  readUsernames,
  buildRanking,
  memeRang,
  coffresTrouves,
  pionsBloques,
  estPnj,
  readLonguevues,
  readCoutsLonguevue,
} from "../services/tresor.js";
import { nomCase, carteIle } from "../services/tresorCarte.js";
import { resolveDisplayName } from "@clash/commun/discordUsers.js";
import { rangExAequo } from "@clash/commun/classement.js";

(async () => {
  try {
    const config = await loadTresorConfig();
    const state = await readState();
    if (!state) {
      console.log("Aucune partie en cours.");
      return;
    }
    console.log(`Salon ${state.channelId} · message ${state.messageId} · publié le ${state.publishedAt} · ${carteIle(state.ile).nom}`);
    if (state.phase === "annonce") {
      console.log("Jour d'annonce.");
      return;
    }
    const partie = await readPartie();
    if (!partie) {
      console.log("Partie introuvable (tresor:partie).");
      return;
    }
    const n = numeroIndice(state.phase, state.jour);
    console.log(
      state.termine
        ? "Partie terminée."
        : `Jour ${state.jour}/${config.duree_jours} · indice ${n}/${nombreIndices(config)} (${state.phase}) · ${pionsBloques(state, config) ? "pions bloqués" : "pions ouverts"}`,
    );
    console.log(`Solution SECRÈTE : ${carteIle(partie.ile).pirates.map((p, i) => `${p.nom} ${nomCase(partie.solution[i])}`).join(", ")}`);
    console.log("\nIndices publiés :");
    partie.indices.slice(0, state.termine ? partie.indices.length : n).forEach((ind, i) => console.log(`${i + 1}. ${ind.texte}`));

    const usernames = await readUsernames();
    const nom = async (id) => (estPnj(id) ? `${usernames[id]} (PNJ)` : resolveDisplayName(id, usernames[id]));
    const pions = await listPions();
    const longuevues = await readLonguevues();
    console.log(`\n${Object.keys(pions).length} chasseur(s) :`);
    for (const [id, texte] of Object.entries(pions)) {
      const p = lirePions(texte);
      const liste = p.map((c, i) => `${carteIle(partie.ile).pirates[i].cle} ${c === null ? "-" : nomCase(c)}`).join(" ");
      const lv = longuevues[id] ? ` · 🔭 ${longuevues[id]}` : "";
      console.log(`- ${await nom(id)} : ${liste} · ${coffresTrouves(p, partie.solution)}/6 justes${lv}`);
    }

    const ranking = buildRanking(await readPoints(), pions, partie.solution, {}, await readCoutsLonguevue(config.longuevue_prix));
    console.log("\nClassement provisoire (points des relevés déjà faits) :");
    if (!ranking.length) console.log("(vide)");
    for (const [i, r] of ranking.entries()) {
      console.log(`${rangExAequo(ranking, i, memeRang)}. ${await nom(r.discordId)} : ${r.points} pièces, ${r.coffres}/6 coffres`);
    }
  } catch (err) {
    console.error("Échec :", err.message);
    process.exit(1);
  }
})();
