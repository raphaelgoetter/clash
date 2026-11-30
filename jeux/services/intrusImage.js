// ============================================================
// intrusImage.js — Image d'une manche "L'Intrus du Pokédex" : les 4
// Pokémon en grille 2×2, dans l'ordre A/B/C/D de la manche
// (`intrus:order:<gameId>`), chacun avec sa pastille de lettre et son nom. Rendu SVG →
// PNG via @resvg/resvg-js, police embarquée (sinon texte invisible sur
// Vercel). Icônes lues depuis Vercel Blob (voir blobAssets.js et
// scripts/uploadImageAssetsToBlob.js), jamais depuis data/ au runtime :
// artworks officiels réduits à 220 px par jeux/outils/intrus/genererManches.mjs.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import { loadTriviaCatalog, resolveTriviaEntry, isGamePosted, readRoundOrder, LETTERS } from "./intrus.js";
import { readBlobAsset, readBlobFontPath } from "@clash/commun/blobAssets.js";
import { texteAffichable } from "@clash/commun/texteImage.js";

const INTRUS_IMAGES_DIR = "jeux-visuels/intrus/images";
const FONT_PATH = "fonts/Inter-Bold.ttf";
const FONT_FAMILY = "Inter";

const BACKGROUND = "#0f172a";
const CARD_FILL = "#e2e8f0";
const BADGE_FILL = "#FFD700";
const BADGE_TEXT = "#0f172a";
const CELL_SIZE = 300; // largeur d'une case
const CELL_HEIGHT = 340; // artwork + nom dessous
const ICON_SIZE = 220;
const NAME_SIZE = 30; // ≥ 24 px sur 600 px de large : lisible sur mobile
const NAME_FILL = "#0f172a";
const GAP = 20;
const PADDING = 24;
const BADGE_RADIUS = 26;

const ICON_CACHE = new Map();

async function readIconDataUrl(filename) {
  if (ICON_CACHE.has(filename)) return ICON_CACHE.get(filename);
  const buffer = await readBlobAsset(`${INTRUS_IMAGES_DIR}/${filename}`);
  const dataUrl = `data:image/png;base64,${buffer.toString("base64")}`;
  ICON_CACHE.set(filename, dataUrl);
  return dataUrl;
}

const echapper = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Fonction pure : SVG de la grille. `cells` = [{ letter, dataUrl, nom }]
// dans l'ordre d'affichage (A, B, C, D).
export function buildGridSvg(cells) {
  const width = PADDING * 2 + CELL_SIZE * 2 + GAP;
  const height = PADDING * 2 + CELL_HEIGHT * 2 + GAP;
  const parts = cells.map(({ letter, dataUrl, nom = "" }, i) => {
    const x = PADDING + (i % 2) * (CELL_SIZE + GAP);
    const y = PADDING + Math.floor(i / 2) * (CELL_HEIGHT + GAP);
    const iconOffset = (CELL_SIZE - ICON_SIZE) / 2;
    const bx = x + BADGE_RADIUS + 12;
    const by = y + BADGE_RADIUS + 12;
    return `
  <rect x="${x}" y="${y}" width="${CELL_SIZE}" height="${CELL_HEIGHT}" rx="20" ry="20" fill="${CARD_FILL}"/>
  <image x="${x + iconOffset}" y="${y + iconOffset}" width="${ICON_SIZE}" height="${ICON_SIZE}" href="${dataUrl}"/>
  <text x="${x + CELL_SIZE / 2}" y="${y + CELL_HEIGHT - 26}" font-family="${FONT_FAMILY}" font-size="${NAME_SIZE}" text-anchor="middle" fill="${NAME_FILL}">${echapper(texteAffichable(nom))}</text>
  <circle cx="${bx}" cy="${by}" r="${BADGE_RADIUS}" fill="${BADGE_FILL}"/>
  <text x="${bx}" y="${by + 11}" font-family="${FONT_FAMILY}" font-size="32" text-anchor="middle" fill="${BADGE_TEXT}">${letter}</text>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${BACKGROUND}"/>${parts.join("")}
</svg>`;
}

export async function rasterizeGrid(svg, fontPath) {
  const resvg = new Resvg(Buffer.from(svg, "utf8"), {
    background: BACKGROUND,
    font: { fontFiles: [fontPath], loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  });
  return { buffer: Buffer.from(resvg.render().asPng()), mimeType: "image/png" };
}

// null si la manche n'a jamais été postée (anti-spoiler) ou n'existe pas.
export async function getIntrusImage(gameId) {
  if (!(await isGamePosted(gameId))) return null;
  const entry = resolveTriviaEntry(await loadTriviaCatalog(), gameId);
  const order = await readRoundOrder(gameId);
  if (!entry || !order) return null;
  const cells = await Promise.all(
    order.map(async (optionIdx, i) => ({
      letter: LETTERS[i],
      dataUrl: await readIconDataUrl(entry.images[optionIdx]),
      nom: entry.options[optionIdx],
    })),
  );
  return rasterizeGrid(buildGridSvg(cells), await readBlobFontPath(FONT_PATH));
}
