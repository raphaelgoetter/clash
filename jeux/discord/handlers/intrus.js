// ============================================================
// intrus.js — Handlers Discord du jeu "L'Intrus du Pokédex" (trouver le
// Pokémon qui ne partage pas le critère caché), groupe "Culture geek" du lundi (voir
// jeux/services/refonte.js). Instance de triviaEngine.js : l'image de la
// manche (grille 2×2 A/B/C/D) est servie par /api/intrus/image, gardée par
// le registre anti-spoiler du moteur (isGamePosted).
// ============================================================

import * as svc from "../../services/intrus.js";
import { createTriviaHandlers } from "./triviaEngine.js";
import { URL_JEUX } from "../../services/urlJeux.js";


const handlers = createTriviaHandlers(svc, {
  name: "L'Intrus du Pokédex",
  emoji: "📕",
  color: 0xe67e22,
  jour: "lundi",
  answerPrefix: "intrus_answer",
  bannerPath: null,
  imageUrl: (gameId) => `${URL_JEUX}/api/intrus/image?gameId=${encodeURIComponent(gameId)}`,
  // Noms des Pokémon sur l'image seulement ; le critère caché est l'un des
  // cinq annoncés dans la consigne (fiches à la révélation).
  afficherPropositions: false,
  consigne:
    "Trois Pokémon ont un point commun, le quatrième non. Critères possibles : Énergie (JCC), type, évolution (base ou évolué), légendaire, génération.",
});

export const { post: postIntrus, postSeasonRecap, handleAnswerButton, handleManchePrecedente } = handlers;
