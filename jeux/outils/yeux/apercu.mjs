// Relecture du catalogue « Dans les yeux » : planches des bandeaux de chaque
// entrée (serré = manche, normal = indice), rendus par yeuxImage.js depuis
// les images locales (sans Redis ni Blob), pour vérifier le cadrage avant un
// ajout au catalogue.
//
// Usage : npm run yeux:apercu [-- --depuis N] [--sans-nom]
// Sortie : temp/yeux-apercu/planche-serre.png et planche-normal.png
//          (numéro et nom sous chaque bandeau, numéro seul avec --sans-nom
//          pour se tester), ouvertes avec `open`.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { loadYeuxCatalog } from "../../services/yeux.js";
import { renderYeuxStages } from "../../services/yeuxImage.js";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const IMAGES = path.join(RACINE, "jeux", "data", "jeux-visuels", "yeux", "images");
const SORTIE = path.join(RACINE, "temp", "yeux-apercu");
const i = process.argv.indexOf("--depuis");
const depuis = i > 0 ? Number(process.argv[i + 1]) : 1;
const SANS_NOM = process.argv.includes("--sans-nom");

const catalogue = (await loadYeuxCatalog()).filter((e) => e.numero >= depuis);
fs.mkdirSync(SORTIE, { recursive: true });

const COLS = 3, VW = 450, VH = 150, PAS = 36;
const echapper = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const bandeaux = catalogue.map((e) => ({ e, ...renderYeuxStages(e, fs.readFileSync(path.join(IMAGES, e.image))) }));

for (const [nom, etape] of [["serre", "stage0"], ["normal", "stage1"]]) {
  const lignes = Math.ceil(bandeaux.length / COLS);
  const cases = bandeaux.map((b, n) => {
    const x = (n % COLS) * (VW + 8), y = Math.floor(n / COLS) * (VH + PAS);
    const href = `data:image/png;base64,${b[etape].buffer.toString("base64")}`;
    return `<image x="${x}" y="${y}" width="${VW}" height="${VH}" href="${href}"/><text x="${x + 4}" y="${y + VH + 26}" font-size="22" fill="#fff">${SANS_NOM ? b.e.numero : `${b.e.numero} · ${echapper(b.e.nom)}`}</text>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${COLS * (VW + 8)}" height="${lignes * (VH + PAS)}"><rect width="100%" height="100%" fill="#222"/>${cases.join("")}</svg>`;
  const fichier = path.join(SORTIE, `planche-${nom}${SANS_NOM ? "-sans-nom" : ""}.png`);
  fs.writeFileSync(fichier, new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng());
  console.log(fichier);
  execFileSync("open", [fichier]);
}
