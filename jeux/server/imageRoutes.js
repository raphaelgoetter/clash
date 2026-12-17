// Routes HTTP des images de jeux (plateaux, cartes, illustrations), montées
// par le serveur Express qui expose les jeux.

import express from "express";
// Services chargés à la demande, route par route : un démarrage à froid de
// la fonction ne charge que le service de l'image demandée (charger les
// trente d'un coup coûtait ~90 ms de CPU à chaque démarrage). Chemins
// littéraux obligatoires : @vercel/nft ne trace que ceux-là dans le bundle.
const frames = () => import("../services/frames.js");
const zoom = () => import("../services/zoomImage.js");
const zoom2 = () => import("../services/zoom2Image.js");
const platpays = () => import("../services/platpaysImage.js");
const cachecache = () => import("../services/cachecacheImage.js");
const intrus = () => import("../services/intrusImage.js");
const sekoidon = () => import("../services/sekoidonImage.js");
const pelemele = () => import("../services/pelemeleImage.js");
const goblinhunters = () => import("../services/goblinhuntersImage.js");
const marioclash = () => import("../services/marioclashImage.js");
const meow = () => import("../services/meowImage.js");
const bac = () => import("../services/bacImage.js");
const pendu = () => import("../services/penduImage.js");
const frise = () => import("../services/friseImage.js");
const robinson = () => import("../services/robinsonImage.js");
const potato = () => import("../services/potatoImage.js");
const blackjack = () => import("../services/blackjackImage.js");
const gobelet = () => import("../services/gobeletImage.js");
const pontImage = () => import("../services/pontImage.js");
const pont = () => import("../services/pont.js");
const coffreImage = () => import("../services/coffreImage.js");
const coffre = () => import("../services/coffre.js");
const pokedexImage = () => import("../services/pokedexImage.js");
const pokedex = () => import("../services/pokedex.js");
const quatre = () => import("../services/quatreImage.js");

const router = express.Router();

// Cache des réponses 200 (jamais des 404 ni des erreurs) :
// - CACHE_IMMUABLE : l'URL désigne une manche déjà postée (`gameId`, et
//   `stage` pour Zoom) dont l'image ne change plus, contrôle anti-spoiler
//   déjà passé ;
// - CACHE_JOUR : illustration fixe (fichier Blob), rendu sans état ou image
//   figée pour la journée (plateau de Mario Clash) ;
// - no-store : image qui reflète l'état courant (Frame sans gameId,
//   Pêle-mêle, plateau de Goblin Hunters) ou dépend d'un état Redis absent
//   de l'URL (ordre des Pokémon de l'Intrus).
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
  const { getCurrentFrameImage, getFrameImageByGameId } = await frames();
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
  const { getZoomCardImage, getZoomHintImage, getZoomRevealImage } = await zoom();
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
  const { getZoom2CardImage, getZoom2HintImage, getZoom2RevealImage } = await zoom2();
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
  const { getPlatImage } = await platpays();
  const { gameId } = req.query;
  if (!gameId) return res.status(400).end();
  const image = await getPlatImage(String(gameId)).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_IMMUABLE);
  res.send(image.buffer);
});

// Jeu L'Intrus du Pokédex : grille 2×2 des Pokémon d'une manche déjà
// postée, dans l'ordre A/B/C/D de la manche (garde-fou anti-spoiler
// isGamePosted dans services/intrus.js). Ordre lu dans Redis (absent de
// l'URL, retiré au bouclage du catalogue) : pas de cache.
router.get("/api/intrus/image", async (req, res) => {
  const { getIntrusImage } = await intrus();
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
  const { getSekoidonImage } = await sekoidon();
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
  const { getPeleMeleRackImage } = await pelemele();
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
  const { getBoardImage: getGoblinHuntersBoardImage } = await goblinhunters();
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
  const { getEndImage: getGoblinHuntersEndImage } = await goblinhunters();
  const image = await getGoblinHuntersEndImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Jeu Goblin Hunters : illustration statique d'inscription (même principe
// que end-image ci-dessus).
router.get("/api/goblinhunters/start-image", async (req, res) => {
  const { getStartImage: getGoblinHuntersStartImage } = await goblinhunters();
  const image = await getGoblinHuntersStartImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Jeu Mario Clash : sert l'image du plateau du jour `jour`, figé pour toute
// la journée (plateau vide au Jour 1, positions de la clôture de la veille
// ensuite, voir getBoardImage). Chaque publication a sa propre URL (`v`,
// horodatage) : cache CDN d'un jour sans risque d'image périmée, Discord
// re-télécharge la même URL plusieurs fois (miniature, vue agrandie, mobile).
router.get("/api/marioclash/image", async (req, res) => {
  const { getBoardImage: getMarioClashBoardImage } = await marioclash();
  const { jour } = req.query;
  if (!jour) return res.status(400).end();
  const image = await getMarioClashBoardImage(jour).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Jeu Mario Clash : illustration statique (jour de présentation / fin de
// course), servie telle quelle — même principe que /api/goblinhunters/end-image.
router.get("/api/marioclash/illustration", async (req, res) => {
  const { getIllustrationImage: getMarioClashIllustrationImage } = await marioclash();
  const image = await getMarioClashIllustrationImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Jeu Mario Clash : fiche technique d'un véhicule (choix du véhicule).
router.get("/api/marioclash/vehicule", async (req, res) => {
  const { getFicheVehiculeImage: getMarioClashFicheVehiculeImage } = await marioclash();
  const image = await getMarioClashFicheVehiculeImage(String(req.query.id || "")).catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
  res.send(image.buffer);
});

// Meow : carte de la maison, rendu sans état à partir de l'état encodé
// dans l'URL (d, voir encodeCarte), en JPEG.
router.get("/api/meow/carte", async (req, res) => {
  const { decodeCarte: decodeMeowCarte, getCarteImage: getMeowCarteImage } = await meow();
  const coins = decodeMeowCarte(req.query.d);
  const image = coins ? await getMeowCarteImage(coins).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Potato : vue d'un joueur (thermomètre, patate, événement) et vue publique
// (barre des chauffes), rendu sans état à partir de l'état encodé dans l'URL
// (d, voir encodeVue / encodePublic).
router.get("/api/potato/vue", async (req, res) => {
  const { decodeVue: decodePotatoVue, getVueImage: getPotatoVueImage } = await potato();
  const vue = decodePotatoVue(req.query.d);
  const image = vue ? await getPotatoVueImage(vue).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

router.get("/api/potato/public", async (req, res) => {
  const { decodePublic: decodePotatoPublic, getPublicImage: getPotatoPublicImage } = await potato();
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
  const { decodeGrille: decodeQuatreGrille, getGrilleImage: getQuatreGrilleImage } = await quatre();
  const grille = decodeQuatreGrille(req.query.d);
  const image = grille ? await getQuatreGrilleImage(grille).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

router.get("/api/quatre/bandeau", async (req, res) => {
  const { getBandeauImage: getQuatreBandeauImage } = await quatre();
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
  const { decodeMain: decodeBlackjackMain, getMainImage: getBlackjackMainImage } = await blackjack();
  const main = decodeBlackjackMain(req.query.d);
  const image = main ? await getBlackjackMainImage(main).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Blackjack Duel : image de fin de partie (d, voir encodeFin).
router.get("/api/blackjack/fin", async (req, res) => {
  const { decodeFin: decodeBlackjackFin, getFinImage: getBlackjackFinImage } = await blackjack();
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
  const { decodeManche: decodeBlackjackManche, getMancheImage: getBlackjackMancheImage } = await blackjack();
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
  ["main", "decodeMain", "getMainImage"],
  ["manche", "decodeManche", "getMancheImage"],
  ["fin", "decodeFin", "getFinImage"],
]) {
  router.get(`/api/gobelet/${chemin}`, async (req, res) => {
    const module = await gobelet();
    const donnees = module[decode](req.query.d);
    const image = donnees ? await module[rendu](donnees).catch(() => null) : null;
    if (!image) return res.status(404).end();
    res.setHeader("Content-Type", image.mimeType);
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    res.send(image.buffer);
  });
}

// Frise : la frise d'une partie (ids des cartes dans l'URL, voir
// encodeFrise), rendu sans état.
router.get("/api/frise/image", async (req, res) => {
  const { decodeFrise, getFriseImage } = await frise();
  // Pas de variable `frise` : elle masquerait le chargeur `frise()`
  const etat = decodeFrise(req.query);
  const image = etat ? await getFriseImage(etat).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Frise : frise horizontale décorative (récapitulatif de fin), image fixe.
router.get("/api/frise/decor", async (req, res) => {
  const { getDecorImage } = await frise();
  const image = await getDecorImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Pendu : vue d'un joueur (motif sans le mot, lettres fausses, potence),
// rendu sans état à partir de l'état encodé dans l'URL (d, voir encodeVue).
router.get("/api/pendu/vue", async (req, res) => {
  const { decodeVue: decodePenduVue, getVueImage: getPenduVueImage } = await pendu();
  const vue = decodePenduVue(req.query.d);
  const image = vue ? await getPenduVueImage(vue).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Pendu : les deux potences et le mot dévoilé (fin de partie).
router.get("/api/pendu/final", async (req, res) => {
  const { decodeFinal: decodePenduFinal, getFinalImage: getPenduFinalImage } = await pendu();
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
  const { decodePlateau: decodeRobinsonPlateau, getPlateauImage: getRobinsonPlateauImage } = await robinson();
  const plateau = decodeRobinsonPlateau(req.query.d);
  const image = plateau ? await getRobinsonPlateauImage(plateau).catch(() => null) : null;
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
  res.send(image.buffer);
});

// Meow : illustration statique (présentation et fin de partie).
router.get("/api/meow/illustration", async (req, res) => {
  const { getIllustrationImage: getMeowIllustrationImage } = await meow();
  const image = await getMeowIllustrationImage().catch(() => null);
  if (!image) return res.status(404).end();
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", CACHE_JOUR);
  res.send(image.buffer);
});

// Petit Bac : illustration statique du message de fin de partie.
router.get("/api/bac/illustration", async (req, res) => {
  const { getIllustrationImage: getBacIllustrationImage } = await bac();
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
  const [{ getMatinImage: getPontMatinImage }, { loadPontConfig, jourConfig }] = await Promise.all([pontImage(), pont()]);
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
  const [{ getResultatImage: getPontResultatImage }, { loadPontConfig, getHistoriqueEntry: getPontHistorique, readAvatars: readPontAvatars }] = await Promise.all([pontImage(), pont()]);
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
  const { getIllustrationImage: getPontIllustrationImage } = await pontImage();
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
  const { decodePlateau: decodeCoffrePlateau, getPlateauImage: getCoffrePlateauImage } = await coffreImage();
  const plateau = decodeCoffrePlateau(req.query.d);
  envoyerImage(res, plateau ? await getCoffrePlateauImage(plateau).catch(() => null) : null);
});

router.get("/api/coffre/jour", async (req, res) => {
  const [{ getJourImage: getCoffreJourImage }, { loadCoffreConfig }] = await Promise.all([coffreImage(), coffre()]);
  const jour = Number(req.query.jour);
  const config = await loadCoffreConfig().catch(() => null);
  if (!config || !Number.isInteger(jour) || jour < 1 || jour > config.duree_jours) return res.status(404).end();
  envoyerImage(res, await getCoffreJourImage(jour, config.duree_jours).catch(() => null));
});

router.get("/api/coffre/code", async (req, res) => {
  const [{ getCodeImage: getCoffreCodeImage }, { loadCoffreConfig, getHistoriqueEntry: getCoffreHistorique }] = await Promise.all([coffreImage(), coffre()]);
  const entry = await getCoffreHistorique(String(Number(req.query.jour))).catch(() => null);
  if (!entry || entry.partieId !== String(req.query.partie ?? "")) return res.status(404).end();
  const config = await loadCoffreConfig();
  envoyerImage(res, await getCoffreCodeImage(entry, config.duree_jours).catch(() => null));
});

router.get("/api/coffre/illustration", async (req, res) => {
  const { getIllustrationImage: getCoffreIllustrationImage } = await coffreImage();
  envoyerImage(res, await getCoffreIllustrationImage().catch(() => null));
});

// Pokédex : cartes (capture, Transformer, échange, marché) et collection,
// rendues sans état depuis `d` (aucun secret : rien à protéger dans l'URL).
router.get("/api/pokedex/cartes", async (req, res) => {
  const [{ decodeCartes: decodePokedexCartes, getCartesImage: getPokedexCartesImage }, { loadPokedex }] = await Promise.all([pokedexImage(), pokedex()]);
  const cartes = decodePokedexCartes(req.query.d);
  if (!cartes) return res.status(404).end();
  const { index } = await loadPokedex();
  envoyerImage(res, await getPokedexCartesImage(cartes, index).catch(() => null));
});

// Poké Balls de la Chance (`n` : 1 un jour Chance 100 %, 2 un Jour de
// Chance, 3 sinon), dessinées sans aucune lecture
router.get("/api/pokedex/pokeballs", async (req, res) => {
  const { getPokeballsImage } = await pokedexImage();
  const nb = req.query.n === undefined ? 3 : Number(req.query.n);
  if (![1, 2, 3].includes(nb)) return res.status(404).end();
  envoyerImage(res, await getPokeballsImage(nb).catch(() => null));
});

router.get("/api/pokedex/collection", async (req, res) => {
  const [{ decodeCollection: decodePokedexCollection, getCollectionImage: getPokedexCollectionImage }, { loadPokedex }] = await Promise.all([pokedexImage(), pokedex()]);
  const collection = decodePokedexCollection(req.query.d);
  if (!collection) return res.status(404).end();
  const { index } = await loadPokedex();
  envoyerImage(res, await getPokedexCollectionImage(collection, index).catch(() => null));
});

// Vitrine de /pokemon : les plus rares du joueur et ses badges
router.get("/api/pokedex/vitrine", async (req, res) => {
  const [{ decodeVitrine, getVitrineImage }, { loadPokedex }] = await Promise.all([pokedexImage(), pokedex()]);
  const vitrine = decodeVitrine(req.query.d);
  if (!vitrine) return res.status(404).end();
  const { index } = await loadPokedex();
  envoyerImage(res, await getVitrineImage(vitrine, index).catch(() => null));
});

// Galerie des skins de /pokemon skins : une image de 9 cartes au plus,
// avec le pseudo de leur premier détenteur
router.get("/api/pokedex/galerie", async (req, res) => {
  const [{ decodeGalerie, getGalerieImage }, { loadPokedex }] = await Promise.all([pokedexImage(), pokedex()]);
  const cartes = decodeGalerie(req.query.d);
  if (!cartes) return res.status(404).end();
  const { index } = await loadPokedex();
  envoyerImage(res, await getGalerieImage(cartes, index).catch(() => null));
});

// Cache-cache : plateau public (toile de taches). L'URL ne porte que la
// manche et le nombre d'essais (clé de cache) ; nombres proposés et record
// sont lus dans Redis au rendu, jamais le nombre caché.
router.get("/api/cachecache/plateau", async (req, res) => {
  const { lirePlateau: lireCacheCachePlateau, getPlateauImage: getCacheCachePlateauImage } = await cachecache();
  const plateau = lireCacheCachePlateau(req.query);
  envoyerImage(res, plateau ? await getCacheCachePlateauImage(plateau).catch(() => null) : null);
});

// Cache-cache : image de victoire, à la place du plateau une fois Kévina
// trouvée (sans état : l'URL n'est postée qu'à ce moment).
router.get("/api/cachecache/victoire", async (req, res) => {
  const { lireVictoire, getVictoireImage } = await cachecache();
  const victoire = lireVictoire(req.query);
  envoyerImage(res, victoire ? await getVictoireImage(victoire).catch(() => null) : null);
});

export default router;
