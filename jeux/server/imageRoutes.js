// Routes HTTP des images de jeux (plateaux, cartes, illustrations), montées
// par le serveur Express qui expose les jeux.

import express from "express";
import { getCurrentFrameImage, getFrameImageByGameId } from "../services/frames.js";
import { getZoomCardImage, getZoomHintImage, getZoomRevealImage } from "../services/zoomImage.js";
import { getZoom2CardImage, getZoom2HintImage, getZoom2RevealImage } from "../services/zoom2Image.js";
import { getPlatImage } from "../services/platpaysImage.js";
import { getIntrusImage } from "../services/intrusImage.js";
import { getSekoidonImage } from "../services/sekoidonImage.js";
import { getPeleMeleRackImage } from "../services/pelemeleImage.js";
import {
  getBoardImage as getGoblinHuntersBoardImage,
  getEndImage as getGoblinHuntersEndImage,
  getStartImage as getGoblinHuntersStartImage,
} from "../services/goblinhuntersImage.js";
import {
  getBoardImage as getMarioClashBoardImage,
  getIllustrationImage as getMarioClashIllustrationImage,
  getFicheVehiculeImage as getMarioClashFicheVehiculeImage,
} from "../services/marioclashImage.js";
import {
  decodeGrille as decodeQuiEstCeGrille,
  decodeEnquetes as decodeQuiEstCeEnquetes,
  getEnquetesImage as getQuiEstCeEnquetesImage,
  getGrilleImage as getQuiEstCeGrilleImage,
  getIllustrationImage as getQuiEstCeIllustrationImage,
} from "../services/quiestceImage.js";
import {
  decodeCarte as decodeMeowCarte,
  getCarteImage as getMeowCarteImage,
  getIllustrationImage as getMeowIllustrationImage,
} from "../services/meowImage.js";
import { getIllustrationImage as getBacIllustrationImage } from "../services/bacImage.js";
import {
  decodeResultat as decodeMascaradeResultat,
  decodeTable as decodeMascaradeTable,
  getResultatImage as getMascaradeResultatImage,
  getTableImage as getMascaradeTableImage,
} from "../services/mascaradeImage.js";
import {
  decodeFinal as decodePenduFinal,
  decodeVue as decodePenduVue,
  getFinalImage as getPenduFinalImage,
  getVueImage as getPenduVueImage,
} from "../services/penduImage.js";
import { decodeFrise, getDecorImage, getFriseImage } from "../services/friseImage.js";
import { decodePlateau as decodeRobinsonPlateau, getPlateauImage as getRobinsonPlateauImage } from "../services/robinsonImage.js";
import {
  decodePublic as decodePotatoPublic,
  decodeVue as decodePotatoVue,
  getPublicImage as getPotatoPublicImage,
  getVueImage as getPotatoVueImage,
} from "../services/potatoImage.js";
import {
  decodeFin as decodeBlackjackFin,
  decodeMain as decodeBlackjackMain,
  decodeManche as decodeBlackjackManche,
  getFinImage as getBlackjackFinImage,
  getMainImage as getBlackjackMainImage,
  getMancheImage as getBlackjackMancheImage,
} from "../services/blackjackImage.js";
import {
  decodeFin as decodeGobeletFin,
  decodeMain as decodeGobeletMain,
  decodeManche as decodeGobeletManche,
  getFinImage as getGobeletFinImage,
  getMainImage as getGobeletMainImage,
  getMancheImage as getGobeletMancheImage,
} from "../services/gobeletImage.js";
import {
  getMatinImage as getPontMatinImage,
  getResultatImage as getPontResultatImage,
  getIllustrationImage as getPontIllustrationImage,
} from "../services/pontImage.js";
import { loadPontConfig, jourConfig, getHistoriqueEntry as getPontHistorique, readAvatars as readPontAvatars } from "../services/pont.js";
import {
  decodePlateau as decodeCoffrePlateau,
  getPlateauImage as getCoffrePlateauImage,
  getJourImage as getCoffreJourImage,
  getCodeImage as getCoffreCodeImage,
  getIllustrationImage as getCoffreIllustrationImage,
} from "../services/coffreImage.js";
import { loadCoffreConfig, getHistoriqueEntry as getCoffreHistorique } from "../services/coffre.js";
import {
  decodePlateau as decodePilePoilPlateau,
  getPlateauImage as getPilePoilPlateauImage,
  getRecapImage as getPilePoilRecapImage,
} from "../services/pilepoilImage.js";
import { loadPilePoilConfig, getHistoriqueEntry as getPilePoilHistorique, espaceDuCode as pilePoilEspace } from "../services/pilepoil.js";
import { decodeGrille as decodeQuatreGrille, getBandeauImage as getQuatreBandeauImage, getGrilleImage as getQuatreGrilleImage } from "../services/quatreImage.js";

const router = express.Router();

// Cache des réponses 200 (jamais des 404 ni des erreurs) :
// - CACHE_IMMUABLE : l'URL désigne une manche déjà postée (`gameId`, et
//   `stage` pour Zoom) dont l'image ne change plus, contrôle anti-spoiler
//   déjà passé ;
// - CACHE_JOUR : illustration fixe (fichier Blob) ou rendu sans état ;
// - no-store : image qui reflète l'état courant (Frame sans gameId,
//   Pêle-mêle, plateaux des jeux spéciaux) ou dépend d'un état Redis absent
//   de l'URL (ordre des objets de l'Intrus).
const CACHE_IMMUABLE = "public, max-age=31536000, s-maxage=31536000, immutable";
const CACHE_JOUR = "public, max-age=86400, s-maxage=86400";

// Jeu Frame : sert l'image d'une manche précise (?gameId=), ou par défaut
// celle de la partie active — jamais une image future par nom de fichier
// deviné (jeux/data/frames/images n'est pas exposé statiquement, seule cette
// route y donne accès). Le paramètre gameId permet aux anciens posts
// Discord de continuer à afficher LEUR image même après que la partie ait
// avancé (voir getFrameImageByGameId, gardé par un registre des gameId déjà
// postés — jamais une manche qui n'a pas encore eu lieu).
router.get("/api/frames/image", async (req, res) => {
  const { gameId } = req.query;
  const image = await (gameId
    ? getFrameImageByGameId(String(gameId))
    : getCurrentFrameImage()
  ).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", "image/webp");
  res.setHeader("Cache-Control", gameId ? CACHE_IMMUABLE : "no-store");
  res.send(image.buffer);
});

// Jeu Zoom truc : sert l'image en zoom extrême de la manche en cours
// (embed public), ou dézoomée (indice, ?stage=hint), ou la photo entière
// (révélation, ?stage=reveal) — jamais un fichier brut de jeux/data/jeux-visuels/zoom/images
// (non exposé statiquement, seule cette route y donne accès). Anti-spoiler :
// les trois fonctions vérifient que gameId a réellement été posté (voir
// isGamePosted dans services/zoom.js), même garde-fou que Frame.
router.get("/api/zoom/image", async (req, res) => {
  const { gameId, stage } = req.query;
  if (!gameId) return res.status(400).end();
  const getImage = stage === "hint" ? getZoomHintImage : stage === "reveal" ? getZoomRevealImage : getZoomCardImage;
  const image = await getImage(String(gameId)).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", CACHE_IMMUABLE);
  res.send(image.buffer);
});

// Jeu Zoom logo : mêmes trois étapes que Zoom truc, même garde-fou
// anti-spoiler (isGamePosted dans services/zoom2.js).
router.get("/api/zoom2/image", async (req, res) => {
  const { gameId, stage } = req.query;
  if (!gameId) return res.status(400).end();
  const getImage = stage === "hint" ? getZoom2HintImage : stage === "reveal" ? getZoom2RevealImage : getZoom2CardImage;
  const image = await getImage(String(gameId)).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", CACHE_IMMUABLE);
  res.send(image.buffer);
});

// Jeu Plat Pays : photo du plat d'une manche déjà postée (garde-fou
// anti-spoiler isGamePosted dans services/platpays.js). Une seule image : la
// photo est montrée entière dès le post, les indices sont textuels.
router.get("/api/platpays/image", async (req, res) => {
  const { gameId } = req.query;
  if (!gameId) return res.status(400).end();
  const image = await getPlatImage(String(gameId)).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_IMMUABLE);
  res.send(image.buffer);
});

// Jeu Intrus de l'inventaire : grille 2×2 des objets d'une manche déjà
// postée, dans l'ordre A/B/C/D de la manche (garde-fou anti-spoiler
// isGamePosted dans services/intrus.js). Ordre lu dans Redis (absent de
// l'URL, retiré au bouclage du catalogue) : pas de cache.
router.get("/api/intrus/image", async (req, res) => {
  const { gameId } = req.query;
  if (!gameId) return res.status(400).end();
  const image = await getIntrusImage(String(gameId)).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "no-store");
  res.send(image.buffer);
});

// Jeu Sékoidon : photo de l'objet d'une manche déjà postée (garde-fou
// anti-spoiler isGamePosted dans services/sekoidon.js).
router.get("/api/sekoidon/image", async (req, res) => {
  const { gameId } = req.query;
  if (!gameId) return res.status(400).end();
  const image = await getSekoidonImage(String(gameId)).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_IMMUABLE);
  res.send(image.buffer);
});

// [TEST] Jeu Pêle-mêle : sert l'image du chevalet de tuiles pour
// la manche EN COURS (pas d'anti-spoiler ici, les lettres sont publiques dès
// la publication — voir pelemeleImage.js). gameId n'est qu'un
// cache-buster d'URL, comme `jour` pour Goblin Hunters ci-dessous.
router.get("/api/pelemele/image", async (req, res) => {
  const image = await getPeleMeleRackImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "no-store");
  res.send(image.buffer);
});

// Jeu Goblin Hunters : sert l'image du plateau (positions publiques). Le
// paramètre jour n'est PAS une clé de lookup (contrairement à gameId côté
// Frame/Zoom) : le rendu reflète toujours l'état COURANT de la partie —
// l'ancien message est supprimé avant chaque repost, donc aucune image
// passée ne reste jamais référencée ailleurs. jour sert uniquement à
// invalider le cache Discord (voir goblinhuntersImage.js).
router.get("/api/goblinhunters/image", async (req, res) => {
  const { jour } = req.query;
  if (!jour) return res.status(400).end();
  const image = await getGoblinHuntersBoardImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "no-store");
  res.send(image.buffer);
});

// Jeu Goblin Hunters : illustration statique de fin de partie (servie telle
// quelle, jamais composée via resvg contrairement au plateau — voir
// goblinhuntersImage.js). Pas de paramètre : un seul fichier, inchangé
// pendant toute la manche.
router.get("/api/goblinhunters/end-image", async (req, res) => {
  const image = await getGoblinHuntersEndImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Jeu Goblin Hunters : illustration statique d'inscription (même principe
// que end-image ci-dessus).
router.get("/api/goblinhunters/start-image", async (req, res) => {
  const image = await getGoblinHuntersStartImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Jeu Mario Clash : sert l'image du plateau (positions publiques courantes).
// Même principe que /api/goblinhunters/image — jour sert uniquement à
// invalider le cache Discord, pas une clé de lookup.
router.get("/api/marioclash/image", async (req, res) => {
  const { jour } = req.query;
  if (!jour) return res.status(400).end();
  const image = await getMarioClashBoardImage(jour).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "no-store");
  res.send(image.buffer);
});

// Jeu Mario Clash : illustration statique (jour de présentation / fin de
// course), servie telle quelle — même principe que /api/goblinhunters/end-image.
router.get("/api/marioclash/illustration", async (req, res) => {
  const image = await getMarioClashIllustrationImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Jeu Mario Clash : fiche technique d'un véhicule (choix du véhicule).
router.get("/api/marioclash/vehicule", async (req, res) => {
  const image = await getMarioClashFicheVehiculeImage(String(req.query.id || "")).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
  res.send(image.buffer);
});

// Qui est-ce ? : grille des cartes de la partie (publique ou fiche
// d'enquête avec cartes barrées), rendu sans état à partir de l'état encodé
// dans l'URL (d = base64url, voir encodeGrille).
router.get("/api/quiestce/grille", async (req, res) => {
  const entrees = await decodeQuiEstCeGrille(req.query.d);
  const image = entrees ? await getQuiEstCeGrilleImage(entrees).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Qui est-ce ? : tableau des enquêtes (message officiel), rendu sans état à
// partir de l'état encodé dans l'URL (d = deflate + base64url, voir
// encodeEnquetes) ; avatars Discord téléchargés au rendu.
router.get("/api/quiestce/enquetes", async (req, res) => {
  const joueurs = decodeQuiEstCeEnquetes(req.query.d);
  const image = joueurs ? await getQuiEstCeEnquetesImage(joueurs).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Qui est-ce ? : illustration statique (présentation).
router.get("/api/quiestce/illustration", async (req, res) => {
  const image = await getQuiEstCeIllustrationImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Meow : carte de la maison, rendu sans état à partir de l'état encodé
// dans l'URL (d, voir encodeCarte), en JPEG.
router.get("/api/meow/carte", async (req, res) => {
  const coins = decodeMeowCarte(req.query.d);
  const image = coins ? await getMeowCarteImage(coins).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Mascarade : table (cartes écartées, jouées, main d'un joueur), rendu sans
// état à partir de l'état encodé dans l'URL (d, voir encodeTable).
router.get("/api/mascarade/table", async (req, res) => {
  const table = decodeMascaradeTable(req.query.d);
  const image = table ? await getMascaradeTableImage(table).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Mascarade : cartes décisives de la dernière manche (message de fin).
router.get("/api/mascarade/resultat", async (req, res) => {
  const resultat = decodeMascaradeResultat(req.query.d);
  const image = resultat ? await getMascaradeResultatImage(resultat).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Potato : vue d'un joueur (thermomètre, patate, événement) et vue publique
// (barre des chauffes), rendu sans état à partir de l'état encodé dans l'URL
// (d, voir encodeVue / encodePublic).
router.get("/api/potato/vue", async (req, res) => {
  const vue = decodePotatoVue(req.query.d);
  const image = vue ? await getPotatoVueImage(vue).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

router.get("/api/potato/public", async (req, res) => {
  const pub = decodePotatoPublic(req.query.d);
  const image = pub ? await getPotatoPublicImage(pub).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Quatre à la suite : grille (d, voir encodeGrille), rendu sans état, et
// bandeau du pion à jouer au-dessus de la colonne c (0 à 6) : sept images
// toujours identiques, cache immuable (déplacer le pion ne change que lui).
router.get("/api/quatre/grille", async (req, res) => {
  const grille = decodeQuatreGrille(req.query.d);
  const image = grille ? await getQuatreGrilleImage(grille).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

router.get("/api/quatre/bandeau", async (req, res) => {
  const colonne = Number(req.query.c);
  if (!Number.isInteger(colonne) || colonne < 0 || colonne > 6) return res.status(404).end();
  const image = await getQuatreBandeauImage(colonne).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
  res.send(image.buffer);
});

// Blackjack (jeu spécial et duel) : main d'un joueur et du Croupier /
// de Kévina, rendu sans état à partir de l'état encodé dans l'URL (d, voir
// encodeMain).
router.get("/api/blackjack/main", async (req, res) => {
  const main = decodeBlackjackMain(req.query.d);
  const image = main ? await getBlackjackMainImage(main).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Blackjack Duel : image de fin de partie (d, voir encodeFin).
router.get("/api/blackjack/fin", async (req, res) => {
  const fin = decodeBlackjackFin(req.query.d);
  const image = fin ? await getBlackjackFinImage(fin).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Blackjack Duel : dernière manche terminée, mains côte à côte (message
// public ; d, voir encodeManche).
router.get("/api/blackjack/manche", async (req, res) => {
  const manche = decodeBlackjackManche(req.query.d);
  const image = manche ? await getBlackjackMancheImage(manche).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Gobelet Duel : images sans état (d, voir gobeletImage.js) : main du
// joueur (éphémère), dernière manche (message public), fin de partie.
for (const [chemin, decode, rendu] of [
  ["main", decodeGobeletMain, getGobeletMainImage],
  ["manche", decodeGobeletManche, getGobeletMancheImage],
  ["fin", decodeGobeletFin, getGobeletFinImage],
]) {
  router.get(`/api/gobelet/${chemin}`, async (req, res) => {
    const donnees = decode(req.query.d);
    const image = donnees ? await rendu(donnees).catch(() => null) : null;
    if (!image) return res.status(404).end();
    res.setHeader("Content-Type", image.mimeType);
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    res.send(image.buffer);
  });
}

// Frise : la frise d'une partie (ids des cartes dans l'URL, voir
// encodeFrise), rendu sans état.
router.get("/api/frise/image", async (req, res) => {
  const frise = decodeFrise(req.query);
  const image = frise ? await getFriseImage(frise).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Frise : frise horizontale décorative (récapitulatif de fin), image fixe.
router.get("/api/frise/decor", async (req, res) => {
  const image = await getDecorImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Pendu : vue d'un joueur (motif sans le mot, lettres fausses, potence),
// rendu sans état à partir de l'état encodé dans l'URL (d, voir encodeVue).
router.get("/api/pendu/vue", async (req, res) => {
  const vue = decodePenduVue(req.query.d);
  const image = vue ? await getPenduVueImage(vue).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Pendu : les deux potences et le mot dévoilé (fin de partie).
router.get("/api/pendu/final", async (req, res) => {
  const final = decodePenduFinal(req.query.d);
  const image = final ? await getPenduFinalImage(final).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Robinson : plateau du jour (stocks, Radeau, constructions, récolte,
// frise), rendu sans état à partir de l'état encodé dans l'URL (d, voir
// encodePlateau). L'URL change avec l'état : cache CDN sans risque.
router.get("/api/robinson/plateau", async (req, res) => {
  const plateau = decodeRobinsonPlateau(req.query.d);
  const image = plateau ? await getRobinsonPlateauImage(plateau).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Meow : illustration statique (présentation et fin de partie).
router.get("/api/meow/illustration", async (req, res) => {
  const image = await getMeowIllustrationImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Petit Bac : illustration statique du message de fin de partie.
router.get("/api/bac/illustration", async (req, res) => {
  const image = await getBacIllustrationImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Pont du Troll : image du matin (multiplicateurs et événement du jour,
// tirés de la config : rien de secret), résultat d'un jour déjà résolu
// (historique de la partie `partie`, jamais le jour en cours : aucune
// répartition ne fuit avant le décompte), illustration d'annonce.
router.get("/api/pont/matin", async (req, res) => {
  const jour = Number(req.query.jour);
  const config = await loadPontConfig().catch(() => null);
  if (!config || !Number.isInteger(jour) || jour < 1 || jour > config.duree_jours) return res.status(404).end();
  const image = await getPontMatinImage(jourConfig(config, jour), config.duree_jours).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

router.get("/api/pont/resultat", async (req, res) => {
  const entry = await getPontHistorique(String(Number(req.query.jour))).catch(() => null);
  if (!entry || entry.partieId !== String(req.query.partie ?? "")) return res.status(404).end();
  const config = await loadPontConfig();
  const image = await getPontResultatImage(entry, config.duree_jours, await readPontAvatars()).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

router.get("/api/pont/illustration", async (req, res) => {
  const image = await getPontIllustrationImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Le Coffre : plateau privé rendu sans état depuis `d` (essais ET réponses
// déjà calculées par le serveur : l'URL ne sert pas d'oracle), image du jour
// (les 6 symboles, rien de secret), code d'un jour déjà résolu (historique
// de la partie `partie`, jamais le jour en cours), illustration d'annonce.
const envoyerImage = (res, image, cache = "public, max-age=86400, s-maxage=86400") => {
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", cache);
  res.send(image.buffer);
};

router.get("/api/coffre/plateau", async (req, res) => {
  const plateau = decodeCoffrePlateau(req.query.d);
  envoyerImage(res, plateau ? await getCoffrePlateauImage(plateau).catch(() => null) : null);
});

router.get("/api/coffre/jour", async (req, res) => {
  const jour = Number(req.query.jour);
  const config = await loadCoffreConfig().catch(() => null);
  if (!config || !Number.isInteger(jour) || jour < 1 || jour > config.duree_jours) return res.status(404).end();
  envoyerImage(res, await getCoffreJourImage(jour, config.duree_jours).catch(() => null));
});

router.get("/api/coffre/code", async (req, res) => {
  const entry = await getCoffreHistorique(String(Number(req.query.jour))).catch(() => null);
  if (!entry || entry.partieId !== String(req.query.partie ?? "")) return res.status(404).end();
  const config = await loadCoffreConfig();
  envoyerImage(res, await getCoffreCodeImage(entry, config.duree_jours).catch(() => null));
});

router.get("/api/coffre/illustration", async (req, res) => {
  envoyerImage(res, await getCoffreIllustrationImage().catch(() => null));
});

// Pile Poil : plateau privé rendu sans état depuis `d` (essais ET retours
// déjà calculés par le serveur : l'URL ne sert pas d'oracle), récap d'un
// jour déjà clos (grilles sans chiffres), 404 tant que le jour est en cours.
router.get("/api/pilepoil/plateau", async (req, res) => {
  const plateau = decodePilePoilPlateau(req.query.d);
  envoyerImage(res, plateau ? await getPilePoilPlateauImage(plateau).catch(() => null) : null);
});

router.get("/api/pilepoil/recap", async (req, res) => {
  if (!["p", "t"].includes(req.query.e)) return res.status(404).end();
  const entry = await getPilePoilHistorique(pilePoilEspace(req.query.e), String(Number(req.query.jour))).catch(() => null);
  if (!entry) return res.status(404).end();
  const config = await loadPilePoilConfig();
  envoyerImage(res, await getPilePoilRecapImage({ jour: entry.jour, grilles: entry.grilles ?? [], essaisMax: config.essais }).catch(() => null));
});

export default router;
