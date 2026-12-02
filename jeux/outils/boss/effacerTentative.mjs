// Annule la tentative d'un joueur au Boss (partie bloquée par un incident) :
// tentative et partie supprimées, sans score ; le joueur relance une partie
// depuis son invitation (« Affronter Kévina ») ou « 🛂 Mon passeport ».
// Voir effacerTentative (jeux/services/boss.js).
//
// Usage :
//   node jeux/outils/boss/effacerTentative.mjs --saison 138 --joueur <pseudo|discordId>             — aperçu, n'écrit rien
//   node jeux/outils/boss/effacerTentative.mjs --saison 138 --joueur <pseudo|discordId> --effacer   — efface

import "../../env.js";

import { effacerTentative, lireBoss, listerTentatives } from "../../services/boss.js";

const arg = (nom) => {
  const i = process.argv.indexOf(nom);
  return i > 0 ? process.argv[i + 1] : null;
};
const seasonId = Number(arg("--saison"));
const joueur = arg("--joueur");
const effacer = process.argv.includes("--effacer");
if (!seasonId || !joueur) throw new Error("Usage : --saison <id> --joueur <pseudo|discordId> [--effacer]");

const boss = await lireBoss(seasonId);
if (!boss) throw new Error(`Aucun Boss pour la saison ${seasonId}`);

const tentatives = await listerTentatives(seasonId);
// NFKC : lettres stylisées (« 𝐋𝐮𝐟𝐟𝐲 ») ramenées aux lettres simples
const simple = (s) => s.normalize("NFKC").toLowerCase();
const cible = simple(joueur);
const trouves = tentatives.filter((t) => t.discordId === joueur || (t.pseudo && simple(t.pseudo).includes(cible)));
if (trouves.length !== 1) {
  console.log(`${trouves.length} tentative(s) pour « ${joueur} » :`);
  for (const t of trouves.length ? trouves : tentatives) console.log(`- ${t.discordId} ${t.pseudo} (${t.statut})`);
  process.exit(1);
}

const [t] = trouves;
console.log(`Tentative de ${t.pseudo} (${t.discordId}) :`, JSON.stringify(t));
if (!effacer) {
  console.log("Aperçu seulement : relancer avec --effacer pour la supprimer.");
} else {
  await effacerTentative(boss, t.discordId);
  console.log("Tentative effacée : le joueur peut relancer une partie.");
}
