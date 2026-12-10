// ============================================================
// cachecacheImage.js — Plateau public de Cache-cache (900 × 600, PNG) :
// grille de 40 × 25 = 1000 points, chacun couvrant plage / 1000 nombres
// (10 à 10 000). Les `essais` premiers points s'allument (simple jauge du
// nombre de propositions, sans lien avec les nombres joués) ; une fois
// trouvé, le point qui contient le nombre caché s'allume en doré. Rendu sans état depuis l'URL (/api/cachecache/plateau) : rien de
// secret n'y figure tant que le nombre n'est pas trouvé.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import { readGameFontPaths } from "@clash/commun/blobAssets.js";
import { PLAGE_HISTORIQUE, milliers } from "./cachecache.js";

const FONT_FAMILY = "Inter";
const W = 900;
const H = 600;
const FOND = "#161b33";
const OR = "#f5c542";
const BLANC = "#ffffff";
const GRIS = "#aab2d6";
const POINT = "#4a5488";
const ALLUME = "#dfe4ff";

// Grille numérotée de gauche à droite puis de haut en bas
const POINTS = 1000;
const PLAGES = [1000, 10000];
const COLS = 40;
const PAS = 13.5;
const X0 = 48;
const Y0 = 190;
const R = 4;

function position(n) {
  const i = n - 1;
  return { x: X0 + (i % COLS) * PAS, y: Y0 + Math.floor(i / COLS) * PAS };
}

const entier = (v, min, max) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/** Paramètres du plateau lus dans l'URL : { essais, joueurs, record, trouve, plage }
 * ou null. Sans `p`, plage de 1000 (anciennes URL). */
export function lirePlateau(query = {}) {
  const essais = entier(query.e ?? 0, 0, 100000);
  if (essais == null) return null;
  const plage = query.p == null ? PLAGE_HISTORIQUE : Number(query.p);
  if (!PLAGES.includes(plage)) return null;
  return {
    essais,
    joueurs: entier(query.j, 1, 100000),
    record: entier(query.r, 1, 100000),
    trouve: entier(query.t, 1, plage),
    plage,
  };
}

/** Query string du plateau (inverse de lirePlateau). */
export function queryPlateau({ essais, joueurs, record, trouve, plage = PLAGE_HISTORIQUE }) {
  const p = new URLSearchParams({ e: String(essais ?? 0) });
  if (plage !== PLAGE_HISTORIQUE) p.set("p", String(plage));
  if (trouve) {
    p.set("t", String(trouve));
    if (joueurs) p.set("j", String(joueurs));
  }
  if (record) p.set("r", String(record));
  return p.toString();
}

function grille(trouve, essais, plage) {
  const allumes = Math.min(essais, POINTS);
  // Point qui contient le nombre caché
  const dore = trouve ? Math.ceil(trouve / (plage / POINTS)) : null;
  let s = "";
  for (let n = 1; n <= POINTS; n++) {
    if (n === dore) continue;
    const { x, y } = position(n);
    s +=
      n <= allumes
        ? `<circle cx="${x}" cy="${y}" r="${R + 1}" fill="${ALLUME}"/>`
        : `<circle cx="${x}" cy="${y}" r="${R}" fill="${POINT}"${trouve ? ' opacity=".55"' : ""}/>`;
  }
  if (trouve) {
    const { x, y } = position(dore);
    // Étiquette au-dessus du point, décalée vers l'intérieur près des bords
    const texte = milliers(trouve);
    const largeur = 40 + 22 * texte.length;
    const ex = Math.min(Math.max(x, X0 + largeur / 2 - 12), X0 + (COLS - 1) * PAS - largeur / 2 + 12);
    const haut = y - 78 < 150;
    const ey = haut ? y + 28 : y - 78;
    const pointe = haut ? `${x - 9},${y + 29} ${x + 9},${y + 29} ${x},${y + 18}` : `${x - 9},${y - 29} ${x + 9},${y - 29} ${x},${y - 18}`;
    s += `<circle cx="${x}" cy="${y}" r="22" fill="${OR}" opacity=".25"/>
    <circle cx="${x}" cy="${y}" r="9" fill="${OR}"/>
    <rect x="${ex - largeur / 2}" y="${ey}" width="${largeur}" height="50" rx="12" fill="${OR}"/>
    <polygon points="${pointe}" fill="${OR}"/>
    <text x="${ex}" y="${ey + 37}" text-anchor="middle" font-size="34" font-weight="800" fill="${FOND}">${texte}</text>`;
  }
  return s;
}

// Étoile dorée du record (les emojis ne sont pas rendus par resvg)
function etoile(cx, cy) {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 7 : 16;
    p.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${p.join(" ")}" fill="${OR}"/>`;
}

const pluriel = (n, mot) => `${mot}${n > 1 ? "s" : ""}`;

/** SVG du plateau (pur). */
export function buildPlateauSvg({ essais = 0, joueurs = null, record = null, trouve = null, plage = PLAGE_HISTORIQUE }) {
  const xd = 770;
  const texte = (y, contenu, { taille = 32, couleur = BLANC, gras = false } = {}) =>
    `<text x="${xd}" y="${y}" text-anchor="middle" font-size="${taille}"${gras ? ' font-weight="800"' : ""} fill="${couleur}">${contenu}</text>`;
  const droite = trouve
    ? [
        texte(240, "Trouvé !", { taille: 40, couleur: OR, gras: true }),
        texte(350, String(essais), { taille: 96, couleur: OR, gras: true }),
        texte(398, pluriel(essais, "essai")),
        joueurs ? texte(446, `par ${joueurs} ${pluriel(joueurs, "joueur")}`, { taille: 30 }) : "",
      ]
    : [texte(340, String(essais), { taille: 96, couleur: OR, gras: true }), texte(388, pluriel(essais, "proposition"))];
  const ligneRecord = record
    ? `${etoile(698, 503)}<text x="720" y="514" font-size="30" fill="${GRIS}">Record : ${record}</text>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT_FAMILY}">
  <rect width="${W}" height="${H}" fill="${FOND}"/>
  <text x="40" y="78" font-size="52" font-weight="800" fill="${BLANC}">Cache-cache</text>
  <text x="40" y="126" font-size="30" fill="${GRIS}">${trouve ? "Kévina était cachée ici" : `${milliers(plage)} cachettes, un seul nombre`}</text>
  ${grille(trouve, essais, plage)}
  <line x1="650" y1="190" x2="650" y2="514" stroke="${POINT}" stroke-width="2"/>
  ${droite.join("")}
  ${ligneRecord}
</svg>`;
}

/** Image PNG du plateau. */
export async function getPlateauImage(plateau) {
  const fontPaths = await readGameFontPaths();
  const png = new Resvg(buildPlateauSvg(plateau), {
    fitTo: { mode: "width", value: W },
    font: { fontFiles: fontPaths, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  })
    .render()
    .asPng();
  return { buffer: Buffer.from(png), mimeType: "image/png" };
}
