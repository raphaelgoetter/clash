// ============================================================
// marioclashImage.js — Synthèse de l'image du plateau pour Mario Clash :
// compose le décor statique (jeux/data/marioclash/images/mario-clash-board.jpg)
// avec les pions des joueurs positionnés sur leur case (0 à 48). Même
// technique que goblinhuntersImage.js/zoomImage.js : SVG avec un
// `<image href="data:...">` de fond, rastérisé via @resvg/resvg-js puis
// encodé en JPEG (jpeg-js).
//
// ⚠️ JPEG, ni WebP ni AVIF : les deux échouent SILENCIEUSEMENT (aucune
// exception, l'image de fond reste simplement absente du rendu) — resvg/
// usvg ne sait décoder que PNG/JPEG/GIF en `<image>` embarqué. Même piège
// que documenté dans goblinhuntersImage.js. `mario-clash-board.webp` (asset
// original généré) est conservé pour archive uniquement ; le rendu utilise
// `mario-clash-board.jpg` (qualité 85, converti via
// `sips -s format jpeg -s formatOptions 85`).
//
// ⚠️ Coordonnées des 49 cases : la grille serpentin 7×7 dessinée par l'IA
// n'est PAS parfaitement régulière (rangées et colonnes d'espacement
// variable) — une simple formule linéaire (marge + pas constant) plaçait
// les pions visiblement à côté du centre réel de la case, en particulier
// sur les rangées du milieu. Les positions ci-dessous viennent d'une
// détection par pixels (piste tan vs herbe verte, par rangée) sur l'image
// source, pas d'une estimation à l'œil — voir le calibrage réel avant de
// modifier `mario-clash-board.jpg` sous peine de désynchroniser CASE_ANCHORS.
//
// ⚠️ Police embarquée OBLIGATOIRE (data/fonts/Inter-Bold.ttf, numéros et
// badges des cases) : l'initiale des anciens pions ne s'affichait pas en
// production — la cause réelle était le même piège que documenté dans
// pelemeleImage.js/goblinhuntersImage.js : resvg-js n'a aucune police
// système disponible sur le runtime serverless Vercel (contrairement à une
// machine de dev locale, où "Inter, system-ui, sans-serif" retombe
// silencieusement sur une police système présente) — le texte ne
// s'affichait pas du tout en production, sans erreur levée. Corrigé
// avec `font: { fontFiles, loadSystemFonts: false }` dans rasterize().
//
// mario-clash-board.jpg/mario-clash.webp et la police sont servis depuis
// Vercel Blob (voir blobAssets.js) et non plus depuis data/ — évite qu'ils
// soient réembarqués dans le bundle de fonction à chaque déploiement. Les
// fichiers sources restent dans jeux/data/marioclash/images/, mais data/ n'est
// plus lu au runtime.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import jpeg from "jpeg-js";
import { texteAffichable } from "@clash/commun/texteImage.js";
import { readJoueurs, loadMarioClashConfig, getHistoriqueEntry } from "./marioclash.js";
import { readBlobAsset, readGameFontPaths } from "@clash/commun/blobAssets.js";
import { avatarDataUrl } from "./avatarsDiscord.js";

const BOARD_IMAGE_PATH = "marioclash/images/mario-clash-board.jpg";
const ILLUSTRATION_IMAGE_PATH = "marioclash/images/mario-clash.webp";
const FONT_FAMILY = "Inter";

// Dimensions natives de mario-clash-board.jpg — à ajuster si l'asset est
// remplacé par une image de résolution différente (et à recalibrer les
// coordonnées ci-dessous en conséquence).
const BOARD_WIDTH = 840;
const BOARD_HEIGHT = 840;
const BACKGROUND = "#0f172a";
// Plateau encodé en JPEG (jpeg-js, comme Meow et le Pont) : ~1,5 Mo en PNG
const QUALITE_JPEG = 82;

// Y mesuré par rangée (1 à 7) — bandes détectées par pixel, pas régulières.
const ROW_Y = [126.8, 231.7, 330.7, 431, 530, 626.7, 724.3];

// X mesuré par rangée, dans l'ordre PHYSIQUE gauche→droite (7 valeurs par
// rangée) — centre de chaque dalle détecté par pixels (segments de piste
// tan sur plusieurs lignes autour de ROW_Y), pas d'espacement constant
// (~89 px entre dalles droites, une première calibration à ~100 px
// décalait les pions de plus en plus vers la droite). Dalles spéciales
// (glace, feu, coffre, chevrons) interpolées entre leurs voisines ; dalles
// de virage : centre de leur partie droite.
const ROW_X = [
  [175, 253, 340, 418, 502, 586, 675], // rangée 1 (cases 0-6)
  [136, 229, 322, 412, 500, 588, 685], // rangée 2 (cases 7-13, sens inverse)
  [138, 233, 321, 411, 501, 590, 693], // rangée 3 (cases 14-20)
  [142, 235, 324, 412, 501, 588, 689], // rangée 4 (cases 21-27, sens inverse)
  [144, 236, 324, 412, 501, 589, 681], // rangée 5 (cases 28-34)
  [150, 241, 328, 413, 501, 593, 692], // rangée 6 (cases 35-41, sens inverse)
  [148, 228, 316, 410, 501, 584, 705], // rangée 7 (cases 42-48)
];

// Grille serpentin : rangée paire (0-indexée) = sens gauche→droite, rangée
// impaire = sens inverse (le tracé remonte visuellement dans l'autre sens).
// Case 0 = la couronne sur fond bleu (départ, tous les joueurs y
// commencent), case 48 = le damier (arrivée, config.case_arrivee) : 49
// cases dessinées, numérotées 0 à 48. Une numérotation 1-49 laissait la
// position de départ (0) sans case propre, dessinée sur la couronne comme
// la case 1.
export const CASE_COUNT = 49;
const CASE_ANCHORS = [];
for (let r = 0; r < 7; r++) {
  const y = ROW_Y[r];
  for (let i = 0; i < 7; i++) {
    const x = r % 2 === 0 ? ROW_X[r][i] : ROW_X[r][6 - i];
    CASE_ANCHORS.push({ x, y });
  }
}

function anchorForCase(position) {
  const clamped = Math.min(CASE_COUNT - 1, Math.max(0, Math.round(position)));
  return CASE_ANCHORS[clamped];
}

// 30 couleurs choisies à la main (pas une rotation mécanique de teinte, qui
// regroupe trop de verts/cyans proches et rendait certains joueurs
// indiscernables — voir le retour utilisateur). Les 15 premières couvrent
// tout le cercle chromatique avec un écart perceptuel maximal (cas normal,
// jusqu'à 15 joueurs) ; les 15 suivantes sont des variantes assombries des
// mêmes teintes, pour l'improbable cas où plus de 15 joueurs participent le
// même jour (toujours distinctes entre elles, et de leur "jumelle" claire).
const PAWN_COLORS = [
  "#e6194b", "#f58231", "#f2c614", "#9acd32", "#3cb44b",
  "#17a589", "#42d4f4", "#4363d8", "#1b1f8a", "#911eb4",
  "#f032e6", "#e6007e", "#9a6324", "#800000", "#6b6b0a",
  "#8f102f", "#98511e", "#967b0c", "#5f7f1f", "#25702f",
  "#0e6655", "#298397", "#2a3d86", "#111356", "#5a1370",
  "#951f8f", "#8f004e", "#5f3d16", "#4f0000", "#424206",
];
// Pion = avatar Discord dans un anneau de la couleur du joueur. Rayon
// lisible sur mobile (plateau réduit à ~360 px) ; les pions d'une même case
// se chevauchent volontairement (écart < diamètre).
const TOKEN_RADIUS = 22;
const TOKEN_RING = 4;
const TOKEN_SPREAD = 30; // écart horizontal entre pions partageant une case

// Attribution par ORDRE D'ARRIVÉE (`joueur.colorIndex`, assigné une fois
// pour toutes à la création du joueur — voir ensureJoueur() dans
// marioclash.js), jamais par hash : un hash sur discordId peut faire
// collision entre deux joueurs bien avant d'épuiser la palette (paradoxe
// des anniversaires — même avec 30 couleurs, ~20 joueurs hashés au hasard
// ont une probabilité de collision proche de 100%). L'index garantit zéro
// collision tant que le nombre de joueurs ne dépasse pas la palette.
function colorForPlayer(colorIndex) {
  const i = Number.isInteger(colorIndex) ? colorIndex : 0;
  return PAWN_COLORS[i % PAWN_COLORS.length];
}

function escapeText(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

let boardDataUrlCache = null;

async function loadBoardDataUrl() {
  if (boardDataUrlCache) return boardDataUrlCache;
  const buffer = await readBlobAsset(BOARD_IMAGE_PATH);
  boardDataUrlCache = `data:image/jpeg;base64,${buffer.toString("base64")}`;
  return boardDataUrlCache;
}

// Regroupe les joueurs par case, puis répartit les pions d'une même case
// horizontalement (taille FIXE, jamais réduite — un rétrécissement variable
// donnait des pions d'aspect incohérent d'une case à l'autre). Avatar
// Discord (`j.avatar` « id/hash »), créature Clay à défaut.
async function buildTokensSvg(joueurs) {
  const avatars = new Map(
    await Promise.all(joueurs.map(async (j) => [j, await avatarDataUrl(j.avatar, j.colorIndex ?? 0)])),
  );
  const parCase = new Map();
  for (const j of joueurs) {
    const list = parCase.get(j.position) || [];
    list.push(j);
    parCase.set(j.position, list);
  }

  const circles = [];
  for (const [position, occupants] of parCase.entries()) {
    const anchor = anchorForCase(position);
    occupants.forEach((j, index) => {
      const dx = occupants.length > 1 ? (index - (occupants.length - 1) / 2) * TOKEN_SPREAD : 0;
      const cx = anchor.x + dx;
      const cy = CASES_REPERES.includes(Number(position)) ? anchor.y - REPERE_TOKEN_SHIFT : anchor.y;
      const id = `pion${circles.length}`;
      const r = TOKEN_RADIUS - TOKEN_RING;
      circles.push(
        `<circle cx="${cx}" cy="${cy}" r="${TOKEN_RADIUS}" fill="${colorForPlayer(j.colorIndex)}" stroke="#1e293b" stroke-width="2"/>`,
        `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`,
        `<image x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" href="${avatars.get(j)}" clip-path="url(#${id})" preserveAspectRatio="xMidYMid slice"/>`,
      );
    });
  }
  return circles.join("\n");
}

// Badge d'effet en haut de chaque case spéciale (config.cases_speciales) :
// l'illustration du plateau montre déjà la case (chevrons, glace, feu,
// coffre), le badge précise juste l'effet chiffré. Placé au-dessus du
// centre pour ne jamais être masqué par les pions (centrés sur l'ancre).
function badgeTexte(c) {
  if (c.avance) return c.avance > 0 ? `+${c.avance}` : `−${-c.avance}`;
  if (c.or) return c.or > 0 ? `+${c.or} Or` : `−${-c.or} Or`;
  return "";
}

function buildCasesSpecialesSvg(casesSpeciales) {
  const badges = [];
  for (const [numero, c] of Object.entries(casesSpeciales || {})) {
    const texte = badgeTexte(c);
    if (!texte) continue;
    const anchor = anchorForCase(Number(numero));
    const positif = (c.avance || c.or) > 0;
    const largeur = texte.length * 8 + 12;
    const x = anchor.x - largeur / 2;
    const y = anchor.y - 38;
    badges.push(
      `<rect x="${x}" y="${y}" width="${largeur}" height="18" rx="9" fill="${positif ? "#15803d" : "#b91c1c"}" stroke="#ffffff" stroke-width="1.5"/>`,
      `<text x="${anchor.x}" y="${y + 13.5}" font-family="${FONT_FAMILY}" font-size="12" text-anchor="middle" fill="#ffffff">${escapeText(texte)}</text>`,
    );
  }
  return badges.join("\n");
}

// Numéros de quelques cases-repères (10, 20, 30, 40) pour se situer sur le
// parcours : texte brun semi-transparent, comme gravé dans la piste, sans
// fond ni bordure, centré dans la case (y + 9 ≈ 0,35 × font-size pour
// centrer verticalement les chiffres). Dessiné sous les pions (par-dessus,
// il rendait illisible le numéro) : quand la case
// est occupée, ce sont les pions qui remontent (REPERE_TOKEN_SHIFT, voir
// buildTokensSvg) pour laisser le numéro visible.
const CASES_REPERES = [10, 20, 30, 40];
const REPERE_TOKEN_SHIFT = 32;

function buildCasesReperesSvg() {
  return CASES_REPERES.map((numero) => {
    const anchor = anchorForCase(numero);
    return `<text x="${anchor.x}" y="${anchor.y + 9}" font-family="${FONT_FAMILY}" font-size="26" text-anchor="middle" fill="#5b3a1a" fill-opacity="0.75">${numero}</text>`;
  }).join("\n");
}

async function buildBoardSvg(joueurs) {
  const dataUrl = await loadBoardDataUrl();
  const config = await loadMarioClashConfig();
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${BOARD_WIDTH}" height="${BOARD_HEIGHT}" viewBox="0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${BACKGROUND}"/>
  <image x="0" y="0" width="${BOARD_WIDTH}" height="${BOARD_HEIGHT}" href="${dataUrl}"/>
  ${buildCasesReperesSvg()}
  ${buildCasesSpecialesSvg(config.cases_speciales)}
  ${await buildTokensSvg(joueurs)}
</svg>`;
}

async function rasterize(svg) {
  const fontPaths = await readGameFontPaths();
  const resvg = new Resvg(Buffer.from(texteAffichable(svg), "utf8"), {
    fitTo: { mode: "width", value: BOARD_WIDTH },
    background: BACKGROUND,
    font: {
      fontFiles: fontPaths,
      loadSystemFonts: false,
      defaultFontFamily: FONT_FAMILY,
    },
  });
  const rendu = resvg.render();
  const buffer = Buffer.from(jpeg.encode({ data: rendu.pixels, width: rendu.width, height: rendu.height }, QUALITE_JPEG).data);
  return { buffer, mimeType: "image/jpeg" };
}

// Rendu du plateau pour un état de jeu donné — `joueurs` = liste de
// { discordId, username, position, colorIndex, avatar } (position 0-48). Ne dépend d'aucun
// state Redis : l'appelant (jeux/services/marioclash.js, à venir) est
// responsable de lire l'état et d'appeler cette fonction avec les joueurs
// vivants du jour.
export async function renderBoardImage(joueurs) {
  const svg = await buildBoardSvg(joueurs || []);
  return rasterize(svg);
}

// Rendu du plateau du message public (l'ancien message est supprimé avant
// chaque repost, voir publishAndWriteState du handler).
// `jour` : le Jour 1 affiche systématiquement le plateau VIDE (aucun pion),
// quel que soit qui a déjà cliqué un bouton ce jour-là — personne n'a encore
// de position significative avant la toute première clôture (tout le monde
// est à la case 0), afficher des pions bunchés à la case 1 avant même de
// connaître l'effectif final de la course serait trompeur.
// Jour N > 1 : positions FIGÉES à la clôture de la veille (instantané de
// l'historique), pas l'état courant — Discord re-télécharge l'image à des
// moments différents (miniature, vue agrandie, mobile), qui montraient sinon
// les dés déjà lancés aujourd'hui. Les inscrits du jour, absents de
// l'instantané, n'apparaissent qu'au plateau suivant. Sans instantané
// (manche antérieure à ce mécanisme), retombe sur l'état courant.
export async function getBoardImage(jour) {
  if (Number(jour) === 1) return renderBoardImage([]);
  const [joueurs, veille] = await Promise.all([readJoueurs(), getHistoriqueEntry(Number(jour) - 1)]);
  const figees = veille?.positions;
  const liste = Object.entries(joueurs)
    .filter(([discordId]) => !figees || figees[discordId])
    .map(([discordId, j]) => ({
      discordId,
      username: j.username,
      position: figees ? figees[discordId].position : j.position,
      colorIndex: j.colorIndex,
      avatar: j.avatar ?? null,
    }));
  return renderBoardImage(liste);
}

// Illustration statique du jour de présentation / de fin de course — servie
// TELLE QUELLE (pas de composition SVG/resvg ici, contrairement au
// plateau) : WebP fonctionne très bien pour un fichier servi directement
// par une route Express, seule sa décodabilité PAR resvg à l'intérieur d'un
// `<image>` embarqué posait problème (voir board.jpg plus haut) — deux
// contraintes différentes, pas de conflit ici. Même principe que
// getEndImage()/getStartImage() de goblinhuntersImage.js.
let illustrationCache = null;

export async function getIllustrationImage() {
  if (!illustrationCache) {
    illustrationCache = { buffer: await readBlobAsset(ILLUSTRATION_IMAGE_PATH), mimeType: "image/webp" };
  }
  return illustrationCache;
}

// ── Fiche technique d'un véhicule (choix du véhicule) ─────────────────
// 800×480 : image du véhicule à gauche sur un panneau à sa couleur, nom et
// statistiques fantaisistes en étoiles à droite (façon fiche de jeu vidéo).
// Textes ≥ 34 px pour rester lisibles sur mobile (embed réduit à ~330 px).
// Image source : Vercel Blob `marioclash/vehicules/<id>.png`
// (jeux/data/marioclash/vehicules/, `npm run assets:upload-blob -- marioclash`).
const FICHE_W = 800;
const FICHE_H = 480;

function etoileSvg(cx, cy, r, plein) {
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const rayon = k % 2 ? r * 0.45 : r;
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    pts.push(`${(cx + rayon * Math.cos(a)).toFixed(1)},${(cy + rayon * Math.sin(a)).toFixed(1)}`);
  }
  return plein
    ? `<polygon points="${pts.join(" ")}" fill="#ffe14d" stroke="#3a2f00" stroke-width="2.5" stroke-linejoin="round"/>`
    : `<polygon points="${pts.join(" ")}" fill="#ffffff" fill-opacity="0.12" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2" stroke-linejoin="round"/>`;
}

export function buildFicheVehiculeSvg(v, pngBuffer) {
  const couleur = v.couleur || "#e74c3c";
  const image = pngBuffer
    ? `<image x="40" y="100" width="280" height="280" href="data:image/png;base64,${pngBuffer.toString("base64")}"/>`
    : "";
  const stats = Object.entries(v.stats || {}).slice(0, 4);
  // Titre réduit si le nom est long (largeur utile ~390 px, ~0,6 em par lettre)
  const tailleTitre = Math.min(44, Math.floor(390 / (v.label.length * 0.6)));
  const lignes = stats.map(([nom, n], i) => {
    const y = 200 + i * 72;
    const etoiles = Array.from({ length: 5 }, (_, k) => etoileSvg(598 + k * 42, y - 12, 19, k < n)).join("");
    return `<text x="384" y="${y}" font-family="${FONT_FAMILY}" font-size="34" fill="#ffffff">${escapeText(nom)}</text>${etoiles}`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${FICHE_W}" height="${FICHE_H}" viewBox="0 0 ${FICHE_W} ${FICHE_H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${BACKGROUND}"/>
  <rect x="20" y="20" width="320" height="${FICHE_H - 40}" rx="28" fill="${couleur}" fill-opacity="0.35" stroke="${couleur}" stroke-width="4"/>
  ${image}
  <text x="384" y="104" font-family="${FONT_FAMILY}" font-size="${tailleTitre}" fill="${couleur}">${escapeText(v.label)}</text>
  <rect x="384" y="124" width="380" height="4" rx="2" fill="${couleur}" fill-opacity="0.6"/>
  ${lignes.join("\n  ")}
</svg>`;
}

const ficheCache = new Map();

export async function getFicheVehiculeImage(vehiculeId) {
  const config = await loadMarioClashConfig();
  const v = config.vehicules?.[vehiculeId];
  if (!v) return null;
  if (!ficheCache.has(vehiculeId)) {
    const png = await readBlobAsset(`marioclash/vehicules/${vehiculeId}.png`).catch(() => null);
    const fontPaths = await readGameFontPaths();
    const resvg = new Resvg(Buffer.from(texteAffichable(buildFicheVehiculeSvg(v, png)), "utf8"), {
      fitTo: { mode: "width", value: FICHE_W },
      background: BACKGROUND,
      font: { fontFiles: fontPaths, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
    });
    ficheCache.set(vehiculeId, { buffer: Buffer.from(resvg.render().asPng()), mimeType: "image/png" });
  }
  return ficheCache.get(vehiculeId);
}
