// /aide de Kévina : liste de ses commandes slash. Contenu statique (aucune
// lecture Redis) : réponse directe (type 4, éphémère), sans différé.
// Toute commande de JEUX_COMMANDS (scripts/registerCommands.js) y figure
// (test : aide.test.js). Seuls les blocs ouverts à la phase en cours
// (jeux/phase.js) sont listés.

import { blocOuvert, PHASE } from "../../phase.js";
import { texteRoleJeux } from "../../services/notification.js";
import { SERVEUR_AVANT_PREMIERE_ID } from "../../serveur.js";

const SECTIONS = [
  [
    "minijeux",
    [
      "## Mini-jeux",
      "- `/kevina` : jeux en cours, ton passeport et les stats",
      "- `/kevina-champions` : champions du Boss de chaque mois",
    ],
  ],
  [
    "pokedex",
    [
      "## Pokédex",
      "- `/pokemon vitrine` : ta vitrine (option `favori` pour choisir ton Pokémon favori)",
      "- `/pokemon classement` : classement du dernier jour",
      "- `/pokemon skins` : galerie des skins",
    ],
  ],
  [
    "duels",
    [
      `## Duels (rôle ${texteRoleJeux()})`,
      "Contre Kévina (`adversaire:bot`) ou un autre joueur (`adversaire:1v1`).",
      "- `/blackjack` : approche-toi de 21 (option `manches`)",
      "- `/gobelet` : vise les meilleures combinaisons de dés (option `manches`)",
      "- `/bang` : pose tes dés et détruis ceux de l'adversaire",
      "- `/quatre` : aligne 4 pions",
      "- `/punto` : aligne 4 tuiles d'une couleur",
      "- `/frise` : classe des événements par date",
      "- `/potato` : patate chaude à température secrète",
      "- `/bac` : un thème, une lettre, une minute (option `difficulte`)",
      "- `/pendu` : trouve le mot, seul (`mode:solo`) ou en 1v1",
      "- `/pendu-generator` : image de fin du Pendu avec le mot de ton choix",
      // Pendant l'avant-première, /aide ne répond que hors du serveur de
      // Fortune Bredele, où la commande est refusée : pas listée.
      ...(SERVEUR_AVANT_PREMIERE_ID
        ? []
        : ["## Fortune Bredele", "- `/bredele` : ton bredele du jour et sa prédiction (une fois par jour)"]),
    ],
  ],
];

export function buildAideMessage(phase = PHASE) {
  const lignes = ["# ❓ Commandes de Kévina"];
  for (const [bloc, section] of SECTIONS)
    if (blocOuvert(bloc, phase)) lignes.push(...section);
  return { content: lignes.join("\n"), flags: 64, allowed_mentions: { parse: [] } };
}
