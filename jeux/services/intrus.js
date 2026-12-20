// ============================================================
// intrus.js — Jeu "L'Intrus du Pokédex" (4 Pokémon : 3 partagent un critère
// caché, le 4e non), groupe "Culture geek" du lundi en alternance avec
// Trivia Geek (voir refonte.js). Instance du moteur commun triviaEngine.js :
// préfixe Redis `intrus:`, publication le lundi, un seul essai, 1 pt si
// l'intrus est trouvé.
//
// Catalogue jeux/data/jeux-visuels/intrus/intrus.json : manches validées à
// la main (`numero`, `critere`, `intrus` = n° de Pokédex, `pokemons` = 4
// fiches `{ id, nom, energie, types, evolue, legendaire, generation }`).
// Parcourues dans l'ordre du fichier, en boucle ; gameId = `i` + numéro sur
// 3 chiffres. Ne jamais réordonner, ajouter en fin. Manches générées par
// jeux/outils/intrus/genererManches.mjs.
//
// L'intrus est toujours options[0] (convention du moteur) ; l'ordre affiché
// A/B/C/D est mélangé par manche (`intrus:order:<gameId>`), et l'image 2×2
// est composée dans cet ordre par intrusImage.js.
// ============================================================

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { createTriviaService } from "./triviaEngine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Chemin de fichier explicite, sans constante de répertoire : @vercel/nft
// embarque tout dossier référencé (images comprises, servies par Blob) dans
// chaque fonction et chaque déploiement retenu (Functions Storage).
const MANCHES_PATH = path.resolve(__dirname, "..", "data", "jeux-visuels", "intrus", "intrus.json");

export const QUESTION = "Quel Pokémon est l'intrus ?";

// Critères dans l'ordre des masques de `isolements()`.
export const CRITERES = ["energie", "type", "evolution", "legendaire", "generation"];

// Critère d'une manche : un ou plusieurs critères qui isolent l'intrus.
// Libellés affichés (récap, historique).
export const LIBELLES_CRITERE = {
  "energie+type": "type et Énergie",
  energie: "Énergie",
  type: "type",
  legendaire: "légendaire",
  evolution: "évolution",
  generation: "génération",
};

export const CRITERES_MANCHE = {
  "energie+type": ["energie", "type"],
  energie: ["energie"],
  type: ["type"],
  legendaire: ["legendaire"],
  evolution: ["evolution"],
  generation: ["generation"],
};

export const ENERGIES = ["Plante", "Feu", "Eau", "Électrique", "Psy", "Combat", "Obscurité", "Métal", "Dragon", "Fée", "Incolore"];

// Valeurs d'un Pokémon par critère, chacune en ensemble (un Pokémon a un ou
// deux types ; les autres critères ont une seule valeur).
function valeurs(p) {
  return {
    energie: new Set([p.energie]),
    type: new Set(p.types),
    evolution: new Set([p.evolue ? "évolué" : "base"]),
    legendaire: new Set([p.legendaire ? "légendaire" : "non"]),
    generation: new Set([p.generation]),
  };
}

// Fonction pure : pour chaque Pokémon, les critères sur lesquels il est
// isolé (les 3 autres partagent une valeur qu'il n'a pas). Une manche est
// valide si un seul Pokémon est isolé, quel que soit le critère regardé.
export function isolements(pokemons) {
  const v = pokemons.map(valeurs);
  return pokemons.map((_, i) => {
    const autres = v.filter((_, k) => k !== i);
    return CRITERES.filter((c) => [...autres[0][c]].some((x) => autres.every((a) => a[c].has(x)) && !v[i][c].has(x)));
  });
}

export function gameIdFor(numero) {
  return `i${String(numero).padStart(3, "0")}`;
}

const ordinal = (g) => (g === 1 ? "1re" : `${g}e`);
const liste = (noms) => `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}`;

// Explication de la révélation, déduite des fiches (jamais saisie à la main).
export function expliquer(manche) {
  const intrus = manche.pokemons.find((p) => p.id === manche.intrus);
  const trio = manche.pokemons.filter((p) => p.id !== manche.intrus);
  const noms = liste(trio.map((p) => p.nom));
  const typeCommun = trio[0].types.find((t) => trio.every((p) => p.types.includes(t)));
  const phrases = {
    energie: `${noms} sont des Pokémon ${trio[0].energie} dans le JCC ; ${intrus.nom} est un Pokémon ${intrus.energie}.`,
    type: `${noms} ont le type ${typeCommun} ; ${intrus.nom} ne l'a pas (${intrus.types.join("/")}).`,
    legendaire: `${intrus.nom} est le seul Pokémon légendaire ou fabuleux.`,
    evolution: intrus.evolue
      ? `${intrus.nom} est le seul Pokémon évolué ; ${noms} sont des formes de base.`
      : `${intrus.nom} est la seule forme de base ; ${noms} sont des Pokémon évolués.`,
    generation: `${noms} sont apparus en ${ordinal(trio[0].generation)} génération ; ${intrus.nom} en ${ordinal(intrus.generation)}.`,
  };
  if (manche.critere === "energie+type") {
    return `${noms} sont de type ${typeCommun} (Énergie ${trio[0].energie}) ; ${intrus.nom} est de type ${intrus.types.join("/")} (Énergie ${intrus.energie}).`;
  }
  return phrases[manche.critere];
}

// Précision affichée à côté de chaque nom à la révélation.
export function fiche(p) {
  return `Énergie ${p.energie}, ${p.types.join("/")}, ${p.evolue ? "évolué" : "base"}${p.legendaire ? ", légendaire" : ""}, ${ordinal(p.generation)} gén.`;
}

// Fonction pure : manche brute → entrée du moteur (intrus en options[0]).
export function parseIntrusEntry(manche) {
  const intrus = manche.pokemons.find((p) => p.id === manche.intrus);
  if (!intrus) throw new Error(`Intrus du Pokédex : intrus inconnu « ${manche.intrus} » (manche ${manche.numero})`);
  const pokemons = [intrus, ...manche.pokemons.filter((p) => p !== intrus)];
  return {
    id: gameIdFor(manche.numero),
    numero: manche.numero,
    titre: null,
    question: QUESTION,
    options: pokemons.map((p) => p.nom),
    optionNotes: pokemons.map(fiche),
    images: pokemons.map((p) => `${p.id}.png`),
    explication: expliquer(manche),
    label: `${intrus.nom} (critère : ${LIBELLES_CRITERE[manche.critere]})`,
    source: null,
    erratum: manche.erratum ?? null,
  };
}

export async function loadManches() {
  return JSON.parse(await fs.readFile(MANCHES_PATH, "utf-8"));
}

async function loadIntrusCatalog() {
  return (await loadManches()).map(parseIntrusEntry);
}

const svc = createTriviaService({
  prefix: "intrus",
  weekday: 1, // lundi, créneau du groupe jeuxaveugle
  loadCatalog: loadIntrusCatalog,
});

export const {
  prefix,
  LETTERS,
  loadTriviaCatalog,
  resolveTriviaEntry,
  readState,
  writeState,
  resetGame,
  getCurrentSeasonId,
  pickNextTriviaIndex,
  alreadyPostedThisWeek,
  computeSeasonMancheTotal,
  previewSeasonManche,
  getSeasonManches,
  getSeasonMancheNumber,
  getTriviaRoundLabel,
  startNewGame,
  isGamePosted,
  readRoundOrder,
  checkAnswer,
  getCorrectLetter,
  computeScore,
  readParticipant,
  countPlayers,
  recordAnswer,
  archiveAnswer,
  getGameParticipants,
  computeSeasonRanking,
  getAllArchivedResults,
  grantErratumPoint,
  claimErratumAnnouncement,
  releaseErratumAnnouncement,
  findRank,
  findTiedRank,
} = svc;
