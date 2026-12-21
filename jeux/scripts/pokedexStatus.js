#!/usr/bin/env node
// pokedexStatus.js
// État courant du Pokédex sans Discord : jour et événements, gagnant
// éventuel, élu du tirage au sort, joueurs du jour, joueurs d'hier pas encore revenus et
// retardataires.
//
// Usage :
//   node jeux/scripts/pokedexStatus.js           — partie publique
//   node jeux/scripts/pokedexStatus.js --test    — salon de test (clés pokedex:test:*)

import "../env.js";

import { loadPokedex, readState, lireJoueursActifs, lireJoueursDuJour, lireInactivites, estPnj } from "../services/pokedex.js";
import { nomsEvenementsDuJour } from "../discord/handlers/pokedex.js";

const espace = process.argv.includes("--test") ? "test" : "public";
const liste = (noms) => (noms.length ? noms.join(", ") : "aucun");

(async () => {
  try {
    const { config } = await loadPokedex();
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

    // Joueurs ayant capturé aujourd'hui
    const duJour = joueurs.filter(({ joueur }) => joueur.j === jour).map(({ nom }) => nom);
    console.log(`\nJoueurs du jour ${jour} (${duJour.length}/${joueurs.length}) : ${liste(duJour)}`);

    // Joueurs d'hier qui n'ont pas encore capturé aujourd'hui
    const enAttente = joueurs.filter(({ joueur }) => joueur.j === jour - 1).map(({ nom }) => nom);
    console.log(`\nJoués hier, pas encore aujourd'hui (${enAttente.length}) : ${liste(enAttente)}`);

    // Retardataires : au moins un jour terminé (1 à jour − 1) sans capture
    // depuis la première capture, même s'ils sont revenus depuis. Un jour
    // sans aucun joueur (clé expirée) n'est pas compté.
    const parJour = [];
    for (let d = 1; d < jour; d++) parJour.push(new Set(await lireJoueursDuJour(espace, d)));
    // Inactivité d'après le TTL de la clé : toute action la relance, la
    // collection est perdue après `inactivite_jours` d'affilée
    const inactivites = await lireInactivites(espace, joueurs.map((j) => j.discordId), config);
    const retards = joueurs
      .map(({ discordId, nom, joueur }, i) => {
        const inactivite = inactivites[i];
        if (!joueur.j) return { nom, manques: Infinity, inactivite };
        const premier = parJour.findIndex((s) => s.has(discordId));
        const debut = premier === -1 ? joueur.j - 1 : premier;
        const manques = parJour.slice(debut).filter((s) => s.size && !s.has(discordId)).length;
        return { nom, manques, inactivite };
      })
      .filter(({ manques }) => manques > 0)
      .sort((a, b) => a.manques - b.manques || a.nom.localeCompare(b.nom, "fr"));
    // Moins d'un jour : en heures (« perte dans 0 j » ne dit rien)
    const jours = (n) => (n < 1 ? `${Math.round(n * 24)} h` : `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} j`);
    const libelleInactivite = (inactivite) => (inactivite ? `, inactif depuis ${jours(inactivite.depuis)}, perte dans ${jours(inactivite.reste)}` : "");
    const libelle = ({ nom, manques, inactivite }) =>
      `${nom} (${manques === Infinity ? "jamais capturé" : `${manques} jour${manques > 1 ? "s" : ""} manqué${manques > 1 ? "s" : ""}`}${libelleInactivite(inactivite)})`;
    console.log(`\nRetardataires (${retards.length}) : ${liste(retards.map(libelle))}`);
  } catch (err) {
    console.error("Échec :", err.message);
    process.exit(1);
  }
})();
