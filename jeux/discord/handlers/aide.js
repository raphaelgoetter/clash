// /aide de Kévina : liste de ses commandes slash. Contenu statique (aucune
// lecture Redis) : réponse directe (type 4, éphémère), sans différé.
// Toute commande de JEUX_COMMANDS (scripts/registerCommands.js) y figure
// (test : aide.test.js).

const LIGNES = [
  "# ❓ Commandes de Kévina",
  "## Mini-jeux",
  "- `/mini-jeux` : jeux en cours, ton passeport et les stats",
  "- `/mini-jeux-champions` : champions du Boss de chaque mois",
  "## Pokédex",
  "- `/pokemon vitrine` : ta vitrine (option `favori` pour choisir ton Pokémon favori)",
  "- `/pokemon classement` : classement du dernier jour",
  "- `/pokemon skins` : galerie des skins",
  "## Duels (rôle MINI-JEUX)",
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
];

export function buildAideMessage() {
  return { content: LIGNES.join("\n"), flags: 64 };
}
