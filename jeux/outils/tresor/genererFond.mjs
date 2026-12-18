// ============================================================
// genererFond.mjs — Produit le fond de chaque île de la Carte au trésor
// (jeux/data/tresor/images/, 1200 × 1200, chemins `FONDS` de
// jeux/services/tresorImage.js) à partir du décor vectoriel `terrainSvg(ile)`.
// Une illustration peut le remplacer, à condition de garder le cadrage
// (grille, cases, repères).
// Puis : npm run assets:upload-blob -- tresor/images
//
//   node jeux/outils/tresor/genererFond.mjs [--ile hantee] [--police <chemin Inter-Bold.ttf>]
//   (sans --ile : toutes les îles)
// ============================================================

import "../../env.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { terrainSvg, rendreSvg, FONDS } from "../../services/tresorImage.js";
import { ILES } from "../../services/tresorCarte.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(__dirname, "..", "..", "data");
const args = process.argv.slice(2);
const police = args.includes("--police") ? [args[args.indexOf("--police") + 1]] : null;
const iles = args.includes("--ile") ? [args[args.indexOf("--ile") + 1]] : ILES;

for (const ile of iles) {
  if (!FONDS[ile]) throw new Error(`Île inconnue : ${ile} (${ILES.join(", ")})`);
  const sortie = path.join(DATA, FONDS[ile]);
  const rendu = await rendreSvg(terrainSvg(ile), { largeur: 1200, fontFiles: police });
  fs.writeFileSync(sortie, rendu.asPng());
  console.log(`Fond écrit : ${sortie}`);
}
