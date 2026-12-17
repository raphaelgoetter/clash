// ============================================================
// genererFond.mjs — Produit le fond de la Carte au trésor
// (jeux/data/tresor/images/tresor-fond.png, 1200 × 1200) à partir du décor
// vectoriel `terrainSvg()` de jeux/services/tresorImage.js. Une illustration
// peut le remplacer, à condition de garder le cadrage (grille, cases, repères).
// Puis : npm run assets:upload-blob -- tresor/images
//
//   node jeux/outils/tresor/genererFond.mjs [--police <chemin Inter-Bold.ttf>]
// ============================================================

import "../../env.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { terrainSvg, rendreSvg } from "../../services/tresorImage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SORTIE = path.resolve(__dirname, "..", "..", "data", "tresor", "images", "tresor-fond.png");
const args = process.argv.slice(2);
const police = args.includes("--police") ? [args[args.indexOf("--police") + 1]] : null;

const rendu = await rendreSvg(terrainSvg(), { largeur: 1200, fontFiles: police });
fs.writeFileSync(SORTIE, rendu.asPng());
console.log(`Fond écrit : ${SORTIE}`);
