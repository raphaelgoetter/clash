#!/usr/bin/env node
// pokedexStatus.js
// État courant du Pokédex sans Discord : jour et événements, gagnant
// éventuel, élu du tirage au sort, top 3 détaillé par rareté, skins reçus
// ce jour, joueurs du jour, joueurs d'hier pas encore revenus et
// retardataires.
//
// Usage :
//   node jeux/scripts/pokedexStatus.js           — partie publique
//   node jeux/scripts/pokedexStatus.js --test    — salon de test (clés pokedex:test:*)

import "../env.js";

import { loadPokedex, readState, lireJoueursActifs, lireInactivites, lireEvenements, estPnj } from "../services/pokedex.js";
import { bilan, classement, RARETES, INFO_RARETE, NB_A_COLLECTIONNER, SKINS, INFO_SKIN } from "../services/pokedexRules.js";
import { nomsEvenementsDuJour } from "../discord/handlers/pokedex.js";

const espace = process.argv.includes("--test") ? "test" : "public";
const liste = (noms) => (noms.length ? noms.join(", ") : "aucun");

(async () => {
  try {
    const { config, index } = await loadPokedex();
    const state = await readState(espace);
    if (!state) {
      console.log(`Aucune partie lancée (${espace}).`);
      return;
    }
    const jour = state.jour;
    const evenements = nomsEvenementsDuJour(state, config);
    console.log(`[${espace}] Jour ${jour}${evenements.length ? ` · ${evenements.join(" · ")}` : ""}${state.pause ? " · EN PAUSE" : ""}`);
    if (state.termine) console.log(`Partie terminée : ${state.termine.username} (jour ${state.termine.jour}).`);

    const joueurs = (await lireJoueursActifs(espace))
      .map(({ discordId, joueur }) => ({ discordId: String(discordId), nom: `${joueur.n || discordId}${estPnj(discordId) ? " (PNJ)" : ""}`, joueur }))
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

    // Tirage au sort du jour : élu et bonus reçu ou non
    if (state.tirage) {
      const elu = joueurs.find((j) => j.discordId === String(state.tirage.discordId));
      console.log(`Tirage au sort : ${state.tirage.username} (${elu?.joueur.tb === jour ? "bonus reçu" : "bonus pas encore reçu"})`);
    }

    // Top 3 actuel : « 137/150 ⚪ 65/65 (2) · 🟢 47/50 (2) · 🔵 22/30 · 🟡 3/5 »
    // (doubles entre parenthèses)
    const top = classement(
      joueurs.map(({ nom, joueur }) => {
        const b = bilan(joueur, index);
        return { username: nom, total: b.total, legendaires: b.parRarete.legendaire.a, b };
      }),
    ).slice(0, 3);
    const detail = ({ b }) =>
      RARETES.map((r) => {
        const { a, n, doubles } = b.parRarete[r];
        return `${INFO_RARETE[r].emoji} ${a}/${n}${doubles ? ` (${doubles})` : ""}`;
      }).join(" · ");
    console.log(`\nTop ${top.length} :`);
    for (const [i, r] of top.entries()) console.log(`${i + 1}. ${r.username} : ${r.total}/${NB_A_COLLECTIONNER} ${detail(r)}`);

    // Skins reçus ce jour (événements du récap, toutes sources), les Dorés
    // d'abord ; ligne toujours affichée, « aucun » sinon
    const skins = (await lireEvenements(espace, jour))
      .filter((e) => e.type === "skin" && INFO_SKIN[e.skin])
      .sort((a, b) => SKINS.indexOf(b.skin) - SKINS.indexOf(a.skin) || String(a.username).localeCompare(String(b.username), "fr"))
      .map((e) => `${e.username} (${INFO_SKIN[e.skin].emoji} ${INFO_SKIN[e.skin].nom} ${index.nom(e.id)})`);
    console.log(`\nSkins reçus ce jour (${skins.length}) : ${liste(skins)}`);

    // Joueurs ayant capturé aujourd'hui
    const duJour = joueurs.filter(({ joueur }) => joueur.j === jour).map(({ nom }) => nom);
    console.log(`\nJoueurs du jour ${jour} (${duJour.length}/${joueurs.length}) : ${liste(duJour)}`);

    // Joueurs d'hier qui n'ont pas encore capturé aujourd'hui
    const enAttente = joueurs.filter(({ joueur }) => joueur.j === jour - 1).map(({ nom }) => nom);
    console.log(`\nJoués hier, pas encore aujourd'hui (${enAttente.length}) : ${liste(enAttente)}`);

    // Retardataires : aucune capture ni aujourd'hui, ni hier, ni avant-hier
    // (dernière capture avant le jour − 2, ou jamais), de la plus récente
    // dernière capture à la plus ancienne
    const absents = joueurs.filter(({ joueur }) => !joueur.j || joueur.j < jour - 2);
    // Inactivité d'après le TTL de la clé : toute action la relance, la
    // collection est perdue après `inactivite_jours` d'affilée
    const inactivites = await lireInactivites(espace, absents.map((j) => j.discordId), config);
    const retards = absents
      .map(({ nom, joueur }, i) => ({ nom, dernier: joueur.j || 0, inactivite: inactivites[i] }))
      .sort((a, b) => b.dernier - a.dernier || a.nom.localeCompare(b.nom, "fr"));
    // Moins d'un jour : en heures (« perte dans 0 j » ne dit rien)
    const jours = (n) => (n < 1 ? `${Math.round(n * 24)} h` : `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} j`);
    const libelleInactivite = (inactivite) => (inactivite ? `, inactif depuis ${jours(inactivite.depuis)}, perte dans ${jours(inactivite.reste)}` : "");
    const libelle = ({ nom, dernier, inactivite }) => `${nom} (${dernier ? `dernière capture jour ${dernier}` : "jamais capturé"}${libelleInactivite(inactivite)})`;
    console.log(`\nRetardataires, rien depuis avant-hier (${retards.length}) : ${liste(retards.map(libelle))}`);
  } catch (err) {
    console.error("Échec :", err.message);
    process.exit(1);
  }
})();
