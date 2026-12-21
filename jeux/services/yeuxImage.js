// ============================================================
// yeuxImage.js — Synthèse d'image du jeu "Dans les yeux" : bandeau 3:1
// recadré sur les yeux de la personnalité (SVG rasterisé via
// @resvg/resvg-js). Photos JPEG lues depuis Vercel Blob (voir blobAssets.js
// et scripts/uploadImageAssetsToBlob.js), jamais depuis data/ au runtime.
//
// Cadrage par entrée du catalogue : `yeux.x`, `yeux.y` = centre entre les
// deux yeux (fraction de la largeur et de la hauteur), `yeux.largeur` =
// largeur du bandeau « normal » (yeux et sourcils) en fraction de la largeur
// de la photo.
// - manche : bandeau serré (SERRE × largeur normale) ;
// - indice : bandeau normal ;
// - révélation : photo entière.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import { loadYeuxCatalog, resolveYeuxEntry, isGamePosted } from "./yeux.js";
import { readBlobAsset } from "@clash/commun/blobAssets.js";

const YEUX_IMAGES_DIR = "jeux-visuels/yeux/images";

const BANDEAU_LARGEUR = 600;
const BANDEAU_HAUTEUR = 200; // format 3:1
const REVELATION_LARGEUR = 600;
export const SERRE = 0.65;

const PHOTO_CACHE = new Map();

async function readPhotoDataUrl(filename) {
  if (PHOTO_CACHE.has(filename)) return PHOTO_CACHE.get(filename);
  const buffer = await readBlobAsset(`${YEUX_IMAGES_DIR}/${filename}`);
  const dataUrl = `data:image/jpeg;base64,${buffer.toString("base64")}`;
  PHOTO_CACHE.set(filename, dataUrl);
  return dataUrl;
}

// Rectangle 3:1 de largeur `facteur × largeur normale`, centré sur les yeux et
// ramené dans la photo (jamais de bande vide près d'un bord).
export function cadrageBandeau(entry, facteur) {
  const { width: w, height: h, yeux } = entry;
  const cw = Math.min(yeux.largeur * facteur * w, w, 3 * h);
  const ch = cw / 3;
  const x = Math.max(0, Math.min(w - cw, yeux.x * w - cw / 2));
  const y = Math.max(0, Math.min(h - ch, yeux.y * h - ch / 2));
  return { x, y, cw, ch };
}

function buildBandeauSvg(dataUrl, entry, facteur) {
  const { x, y, cw, ch } = cadrageBandeau(entry, facteur);
  return `<svg width="${BANDEAU_LARGEUR}" height="${BANDEAU_HAUTEUR}" viewBox="${x} ${y} ${cw} ${ch}" xmlns="http://www.w3.org/2000/svg">
  <image width="${entry.width}" height="${entry.height}" href="${dataUrl}"/>
</svg>`;
}

function buildRevealSvg(dataUrl, entry) {
  const h = Math.round((REVELATION_LARGEUR * entry.height) / entry.width);
  return `<svg width="${REVELATION_LARGEUR}" height="${h}" viewBox="0 0 ${entry.width} ${entry.height}" xmlns="http://www.w3.org/2000/svg">
  <image width="${entry.width}" height="${entry.height}" href="${dataUrl}"/>
</svg>`;
}

function rasterize(svg) {
  const resvg = new Resvg(Buffer.from(svg, "utf8"));
  return { buffer: Buffer.from(resvg.render().asPng()), mimeType: "image/png" };
}

// null si la manche n'a jamais été postée (anti-spoiler) ou n'existe pas.
async function loadPostedEntry(gameId) {
  if (!(await isGamePosted(gameId))) return null;
  return resolveYeuxEntry(await loadYeuxCatalog(), gameId);
}

async function bandeau(gameId, facteur) {
  const entry = await loadPostedEntry(gameId);
  if (!entry) return null;
  return rasterize(buildBandeauSvg(await readPhotoDataUrl(entry.image), entry, facteur));
}

// Image publique de la manche (fixe, partagée par tout le salon).
export function getYeuxCardImage(gameId) {
  return bandeau(gameId, SERRE);
}

// Indice : bandeau normal (yeux et sourcils).
export function getYeuxHintImage(gameId) {
  return bandeau(gameId, 1);
}

// Révélation (DM après résolution, manche précédente) : photo entière.
export async function getYeuxRevealImage(gameId) {
  const entry = await loadPostedEntry(gameId);
  if (!entry) return null;
  return rasterize(buildRevealSvg(await readPhotoDataUrl(entry.image), entry));
}

// Rendu d'une entrée depuis un buffer local, sans Redis ni Blob : outil de
// relecture du catalogue (jeux/outils/yeux/apercu.mjs) uniquement.
export function renderYeuxStages(entry, buffer) {
  const dataUrl = `data:image/jpeg;base64,${buffer.toString("base64")}`;
  return {
    stage0: rasterize(buildBandeauSvg(dataUrl, entry, SERRE)),
    stage1: rasterize(buildBandeauSvg(dataUrl, entry, 1)),
    reveal: rasterize(buildRevealSvg(dataUrl, entry)),
  };
}
