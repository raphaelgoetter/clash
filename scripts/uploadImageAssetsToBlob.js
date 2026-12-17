#!/usr/bin/env node
// uploadImageAssetsToBlob.js — Migration ponctuelle des assets binaires
// (images de rendu resvg, police embarquée) de data/ vers Vercel Blob.
//
// Pourquoi : une Vercel Function n'a aucun accès au dépôt Git au runtime,
// seulement aux fichiers tracés dans son bundle au build (@vercel/nft). Les
// lectures dynamiques (fs.readFile avec un nom de fichier venu d'un
// catalogue JSON, comme dans zoomImage.js) forcent le
// traceur à embarquer le RÉPERTOIRE ENTIER, pas juste le fichier réellement
// utilisé (jeux/data/jeux-visuels/ pèse plusieurs dizaines de Mo),
// réembarqués à CHAQUE déploiement retenu (30j vivant + 30j de récupération
// après suppression). Cause principale du dépassement de Functions Storage
// (voir mémoire projet, sept. 2026). Ces fichiers restent versionnés dans
// Git (source de vérité, regénérables via generateZoomCatalog.js…) — Blob n'est qu'une copie servie au runtime.
//
// Access "private" (comme championPredictions.js) : pas juste une
// convention, une NÉCESSITÉ pour les jeux visuels — ces images sont
// anti-spoiler (la carte de la manche en cours ne doit pas être devinable
// via une URL publique avant sa résolution).
//
// Idempotent : addRandomSuffix=false + allowOverwrite=true, donc relançable
// sans créer de doublons — à refaire après chaque régénération de catalogue
// (nouvelle carte Zoom, changement de police, etc.).
//
// Deux stockages : celui de TrustRoyale (`BLOB_READ_WRITE_TOKEN`) et celui
// de Kévina, projet Vercel `kevina` (`JEUX_BLOB_READ_WRITE_TOKEN`). Chaque
// entrée de TARGETS dit où elle va (`stores`) ; un stockage sans jeton dans
// .env est ignoré (avertissement).
//
// Usage : npm run assets:upload-blob
//        npm run assets:upload-blob -- avatars   — seulement les chemins
//        commençant par l'un des préfixes donnés (ex. nouvel asset d'un jeu)
// ============================================================

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { put } from "@vercel/blob";

dotenv.config({ path: "./.env" });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "data");
const JEUX_DATA_DIR = path.resolve(__dirname, "..", "jeux", "data");

const CONTENT_TYPES = {
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

// Chaque entrée : un fichier précis, ou un dossier entier (tous ses
// fichiers directs, non récursif — suffisant ici). Le chemin relatif sert
// aussi de clé Blob : il ne dépend pas du dossier source (data/ ou
// jeux/data/), pour que les clés lues au runtime restent inchangées.
// Stockages : "trustroyale" (BLOB_READ_WRITE_TOKEN), "jeux" (JEUX_BLOB_READ_WRITE_TOKEN).
const STORES = {
  trustroyale: "BLOB_READ_WRITE_TOKEN",
  jeux: "JEUX_BLOB_READ_WRITE_TOKEN",
};

// `stores` absent = assets des jeux (stockage de Kévina seulement).
const TARGETS = [
  { file: "fonts/Inter-Bold.ttf", root: DATA_DIR, stores: ["trustroyale", "jeux"] },
  { file: "fonts/NotoSansMath-subset.ttf", root: DATA_DIR, stores: ["trustroyale", "jeux"] },
  { file: "fonts/NotoSansSymbols2-subset.ttf", root: DATA_DIR, stores: ["trustroyale", "jeux"] },
  { file: "fonts/NotoEmoji-subset.ttf", root: DATA_DIR, stores: ["trustroyale", "jeux"] },
  { file: "goblinhunters/images/board.jpg" },
  { file: "goblinhunters/images/end.webp" },
  { file: "goblinhunters/images/start.webp" },
  { file: "marioclash/images/mario-clash-board.jpg" },
  { file: "marioclash/images/mario-clash.webp" },
  { dir: "marioclash/vehicules" },
  { dir: "avatars" },
  { file: "meow/images/meow-map.jpg" },
  { file: "meow/images/meow-launch.webp" },
  { file: "bac/images/bac-game.webp" },
  { dir: "pont/images" },
  { dir: "coffre/images" },
  { dir: "cachecache/images" },
  { dir: "jeux-visuels/zoom/images" },
  { dir: "jeux-visuels/zoom2/images" },
  { dir: "jeux-visuels/platpays/images" },
  { dir: "jeux-visuels/intrus/images" },
  { dir: "jeux-visuels/sekoidon/images" },
  { file: "pokedex/planche.png" },
  { file: "pokedex/planche-silhouettes.png" },
  { file: "pokedex/artworks-shiny.bin" },
  { dir: "card-art", root: DATA_DIR, stores: ["trustroyale"] },
];

// Dossier source d'un chemin relatif : data/ pour les assets communs
// (police, illustrations de cartes), jeux/data/ pour tout le reste.
const SOURCE_DIRS = new Map();
// Stockages de destination d'un chemin relatif.
const DESTINATIONS = new Map();

async function collectFiles() {
  const relPaths = [];
  for (const target of TARGETS) {
    const root = target.root ?? JEUX_DATA_DIR;
    const stores = target.stores ?? ["jeux"];
    if (target.file) {
      relPaths.push(target.file);
      SOURCE_DIRS.set(target.file, root);
      DESTINATIONS.set(target.file, stores);
      continue;
    }
    const abs = path.join(root, target.dir);
    const entries = await fs.readdir(abs, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const relPath = path.join(target.dir, entry.name);
      relPaths.push(relPath);
      SOURCE_DIRS.set(relPath, root);
      DESTINATIONS.set(relPath, stores);
    }
  }
  return relPaths;
}

async function uploadOne(relPath, token) {
  const absPath = path.join(SOURCE_DIRS.get(relPath), relPath);
  const buffer = await fs.readFile(absPath);
  const ext = path.extname(relPath).toLowerCase();
  const contentType = CONTENT_TYPES[ext] || "application/octet-stream";

  const blob = await put(relPath, buffer, {
    access: "private",
    contentType,
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 31536000, // 1 an — ces assets ne changent qu'en re-runnant ce script
    token,
  });
  return blob;
}

async function main() {
  const prefixes = process.argv.slice(2);
  const relPaths = (await collectFiles()).filter((p) => !prefixes.length || prefixes.some((prefix) => p.startsWith(prefix)));

  let failed = 0;
  for (const [store, envName] of Object.entries(STORES)) {
    const paths = relPaths.filter((p) => DESTINATIONS.get(p).includes(store));
    if (!paths.length) continue;
    const token = process.env[envName];
    if (!token) {
      console.warn(`⚠️ ${envName} manquant dans .env : ${paths.length} fichiers non envoyés au stockage « ${store} ».`);
      failed += paths.length;
      continue;
    }
    console.log(`${paths.length} fichiers à uploader vers le stockage « ${store} » (private)...`);
    let ok = 0;
    let totalBytes = 0;
    for (const relPath of paths) {
      try {
        await uploadOne(relPath, token);
        totalBytes += (await fs.stat(path.join(SOURCE_DIRS.get(relPath), relPath))).size;
        ok++;
        if (ok % 25 === 0 || ok === paths.length) console.log(`  ${ok}/${paths.length}...`);
      } catch (err) {
        failed++;
        console.error(`  ÉCHEC ${relPath}: ${err.message}`);
      }
    }
    console.log(`Stockage « ${store} » : ${ok} uploadés, ${(totalBytes / 1024 / 1024).toFixed(1)} Mo.\n`);
  }

  if (failed > 0) {
    console.error(`${failed} fichiers non envoyés.`);
    process.exit(1);
  }
}

main();
