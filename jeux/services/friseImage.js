// ============================================================
// friseImage.js — Image de la frise de Frise (`/frise`) : ligne du temps
// verticale, années dans des pastilles sur la ligne, cartes en zigzag
// (alternativement à gauche et à droite), fond bleu ou rouge selon le
// joueur qui l'a posée (gris : carte de départ). La carte du dernier coup a
// une bordure dorée et un badge ✓ (bien placée) ou ✗ (rangée après une
// erreur) : le sens est porté par la forme, jamais par le rouge (couleur
// d'un joueur). Fonds sombres, texte blanc : contraste ≈ 7,5:1 (AAA).
// Même technique que penduImage.js : SVG généré à la volée, rastérisé en
// PNG via @resvg/resvg-js, police Inter embarquée (servie depuis Vercel
// Blob, aucune police système sur Vercel).
//
// Rendu sans état : la frise est passée dans l'URL sous forme d'ids de
// cartes (index dans jeux/data/frise/cartes.json), l'URL change avec
// l'état, ce qui contourne le cache d'images de Discord.
// ============================================================

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Resvg } from "@resvg/resvg-js";
import jpeg from "jpeg-js";
import { texteAffichable } from "@clash/commun/texteImage.js";
import { readGameFontPaths } from "@clash/commun/blobAssets.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CARTES_JSON_PATH = path.resolve(__dirname, "..", "data", "frise", "cartes.json");

const FONT_FAMILY = "Inter";

const LARGEUR = 800;
const MARGE_HAUT = 28;
const MARGE_BAS = 40;
// Écart vertical entre deux cartes (les boîtes alternent de côté : elles
// peuvent être plus hautes que ce pas sans se chevaucher)
const PAS = 62;
const BOITE_H = 58;
const BOITE_L = 300;
const CENTRE = LARGEUR / 2;
const ECART_LIGNE = 70;

const FOND = "#1f2a30";
const LIGNE = "#c9a86a";
const PASTILLE = "#e0b25c";
const PASTILLE_TEXTE = "#2b1d0e";
const TEXTE = "#ffffff";
// Fond et bordure de chaque carte selon son auteur
const FONDS = {
  n: { fond: "#3a4a53", bord: "#5c707b" },
  b: { fond: "#1f4e8c", bord: "#5b8fd6" },
  r: { fond: "#9b2c2c", bord: "#e07070" },
};
const SURLIGNE = "#f5c242";
const BADGE_JUSTE = "#2e7d32";
const BADGE_FAUX = "#ef8f00";

// Limite de cartes dans une URL (une frise ne dépasse pas le paquet)
const CARTES_MAX = 200;

let _cartes = null;
function cartes() {
  if (!_cartes) _cartes = JSON.parse(fs.readFileSync(CARTES_JSON_PATH, "utf8"));
  return _cartes;
}

function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const formatAnnee = (a) => (a < 0 ? `${-a} av. J.-C.` : String(a));

// ── Encodage dans l'URL ─────────────────────────────────────────────
// Paramètres : c (ids de la frise dans l'ordre, séparés par « - »),
// p (auteur de chaque carte : b bleu, r rouge, n départ), d (id de la carte
// du dernier coup, facultatif), j (1 bien placée, 0 non). `bleu` : siège
// affiché en bleu (le joueur de la vue, ou le premier joueur en public).

export function encodeFrise(d, bleu = "joueur") {
  const params = new URLSearchParams({
    c: d.frise.map((c) => c.id).join("-"),
    p: d.frise.map((c) => (!c.par ? "n" : c.par === bleu ? "b" : "r")).join(""),
  });
  if (d.dernier) {
    params.set("d", String(d.dernier.carte.id));
    params.set("j", d.dernier.juste ? "1" : "0");
  }
  return params.toString();
}

// Depuis la requête ({ c, p, d, j }) : { frise: [{ libelle, annee, auteur,
// marque }] }
// ou null si illisible.
export function decodeFrise(query) {
  const ids = String(query?.c ?? "").split("-").filter(Boolean).map(Number);
  const liste = cartes();
  if (!ids.length || ids.length > CARTES_MAX || ids.some((i) => !Number.isInteger(i) || !liste[i])) return null;
  const dernier = query?.d != null ? Number(query.d) : null;
  const marque = query?.j === "1" ? "juste" : "faux";
  const auteurs = String(query?.p ?? "");
  return {
    frise: ids.map((i, k) => ({
      libelle: liste[i].libelle,
      annee: liste[i].annee,
      auteur: FONDS[auteurs[k]] ? auteurs[k] : "n",
      marque: i === dernier ? marque : null,
    })),
  };
}

// ── Dessin ──────────────────────────────────────────────────────────

// Coupe un libellé en 2 lignes au plus (largeur estimée en caractères),
// « … » si ça ne tient pas.
export function couperLignes(texte, max = 29) {
  const mots = texte.split(" ");
  const lignes = [""];
  for (const mot of mots) {
    const cur = lignes[lignes.length - 1];
    if (!cur) lignes[lignes.length - 1] = mot;
    else if ((cur + " " + mot).length <= max) lignes[lignes.length - 1] = `${cur} ${mot}`;
    else lignes.push(mot);
  }
  if (lignes.length <= 2) return lignes;
  const seconde = lignes.slice(1).join(" ");
  return [lignes[0], `${seconde.slice(0, max - 1).trimEnd()}…`];
}

function carteSvg(c, i) {
  const y = MARGE_HAUT + i * PAS + BOITE_H / 2;
  const gauche = i % 2 === 0;
  const x = gauche ? CENTRE - ECART_LIGNE - BOITE_L : CENTRE + ECART_LIGNE;
  const { fond, bord: bordAuteur } = FONDS[c.auteur ?? "n"];
  const bord = c.marque ? SURLIGNE : bordAuteur;
  const epaisseur = c.marque ? 4 : 1.5;
  const lignes = couperLignes(c.libelle);
  const tailleTexte = 17;
  const yTexte = y - (lignes.length - 1) * 10 + 6;
  const textes = lignes
    .map(
      (l, k) =>
        `<text x="${x + BOITE_L / 2}" y="${yTexte + k * 21}" font-family="${FONT_FAMILY}" font-size="${tailleTexte}" text-anchor="middle" fill="${TEXTE}">${escapeXml(l)}</text>`,
    )
    .join("");
  // Pastille de l'année, centrée sur la ligne
  const annee = formatAnnee(c.annee);
  // Année longue (« 52 av. J.-C. ») : police réduite, la pastille ne
  // déborde pas sur les cartes
  const taillePastille = annee.length > 6 ? 15 : 19;
  const lp = Math.max(78, annee.length * (taillePastille * 0.6) + 22);
  const xRelie = gauche ? x + BOITE_L : x;
  return [
    `<line x1="${xRelie}" y1="${y}" x2="${CENTRE}" y2="${y}" stroke="${bord}" stroke-width="${c.marque ? 3 : 2}"/>`,
    `<rect x="${x}" y="${y - BOITE_H / 2}" width="${BOITE_L}" height="${BOITE_H}" rx="10" fill="${fond}" stroke="${bord}" stroke-width="${epaisseur}"/>`,
    textes,
    `<rect x="${CENTRE - lp / 2}" y="${y - 16}" width="${lp}" height="32" rx="16" fill="${PASTILLE}" stroke="${c.marque ? SURLIGNE : "none"}" stroke-width="3"/>`,
    `<text x="${CENTRE}" y="${y + taillePastille / 2.7}" font-family="${FONT_FAMILY}" font-size="${taillePastille}" text-anchor="middle" fill="${PASTILLE_TEXTE}">${escapeXml(annee)}</text>`,
    c.marque ? badgeSvg(gauche ? x : x + BOITE_L, y - BOITE_H / 2, c.marque === "juste") : "",
  ].join("\n");
}

// Badge rond au coin extérieur de la carte : ✓ ou ✗ dessinés (la police
// embarquée n'a pas ces glyphes), contour blanc.
function badgeSvg(cx, cy, juste) {
  const r = 14;
  const trait = `stroke="#ffffff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
  const signe = juste
    ? `<path d="M ${cx - 6} ${cy} L ${cx - 1.5} ${cy + 5} L ${cx + 7} ${cy - 5}" ${trait}/>`
    : `<path d="M ${cx - 5} ${cy - 5} L ${cx + 5} ${cy + 5} M ${cx + 5} ${cy - 5} L ${cx - 5} ${cy + 5}" ${trait}/>`;
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${juste ? BADGE_JUSTE : BADGE_FAUX}" stroke="#ffffff" stroke-width="2.5"/>${signe}`;
}

export function buildFriseSvg({ frise }) {
  const hauteur = MARGE_HAUT + (frise.length - 1) * PAS + BOITE_H + MARGE_BAS;
  const yFin = hauteur - 14;
  const ligne = [
    `<line x1="${CENTRE}" y1="${MARGE_HAUT / 2}" x2="${CENTRE}" y2="${yFin - 10}" stroke="${LIGNE}" stroke-width="5" stroke-linecap="round"/>`,
    // Flèche du temps, vers le bas
    `<path d="M ${CENTRE - 11} ${yFin - 16} L ${CENTRE + 11} ${yFin - 16} L ${CENTRE} ${yFin} Z" fill="${LIGNE}"/>`,
  ].join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGEUR}" height="${hauteur}" viewBox="0 0 ${LARGEUR} ${hauteur}">
<rect width="${LARGEUR}" height="${hauteur}" rx="18" fill="${FOND}"/>
${ligne}
${frise.map(carteSvg).join("\n")}
</svg>`;
}

// ── Frise décorative (récapitulatif de fin) ─────────────────────────
// Purement décorative : ligne du temps horizontale sur fond parchemin,
// quelques dates fixes, chacune avec un pictogramme d'époque dans un
// médaillon (alternés au-dessus et au-dessous de la ligne, l'année de
// l'autre côté). Image identique pour toutes les parties : changer
// `IMAGE_DECOR` (friseDuel.js, paramètre v) quand le dessin change, Discord
// gardant l'ancienne image en cache. Encodée en JPEG (fond en dégradé) :
// coins droits, le JPEG n'ayant pas de transparence.
const ENCRE = "#5b3b1e";
const PARCHEMIN = "#f3e6c6";
const TRAIT = `stroke="${ENCRE}" stroke-linecap="round" stroke-linejoin="round"`;
// Pictogrammes dessinés dans une boîte d'environ 44×44 centrée sur (0, 0)
const PICTOS = {
  temple: `<path d="M -20 -10 L 0 -21 L 20 -10 Z" fill="${ENCRE}"/><rect x="-20" y="-8" width="40" height="5" fill="${ENCRE}"/>
    <path d="M -13 -1 V 15 M 0 -1 V 15 M 13 -1 V 15" ${TRAIT} stroke-width="5"/><rect x="-22" y="16" width="44" height="5" fill="${ENCRE}"/>`,
  couronne: `<path d="M -20 10 L -22 -12 L -10 0 L 0 -18 L 10 0 L 22 -12 L 20 10 Z" fill="${ENCRE}"/><rect x="-20" y="13" width="40" height="6" rx="2" fill="${ENCRE}"/>
    <circle cx="-22" cy="-14" r="3" fill="${ENCRE}"/><circle cx="0" cy="-20" r="3" fill="${ENCRE}"/><circle cx="22" cy="-14" r="3" fill="${ENCRE}"/>`,
  caravelle: `<path d="M -22 8 L 22 8 L 15 18 L -16 18 Z" fill="${ENCRE}"/><path d="M -1 8 V -22" ${TRAIT} stroke-width="3"/>
    <path d="M 2 -19 Q 16 -12 2 -4 Z M 2 -2 Q 20 2 2 6 Z" fill="${ENCRE}"/><path d="M -4 -16 L -18 4 L -4 4 Z" fill="${ENCRE}"/>`,
  bastille: `<path d="M -16 20 V -10 H -10 V -16 H -4 V -10 H 4 V -16 H 10 V -10 H 16 V 20 Z" fill="${ENCRE}"/>
    <path d="M -5 20 V 10 A 5 5 0 0 1 5 10 V 20 Z" fill="${PARCHEMIN}"/><rect x="-2" y="-4" width="4" height="7" fill="${PARCHEMIN}"/>`,
  biplan: `<path d="M -22 -2 Q 0 -6 22 -2 L 22 2 Q 0 0 -22 2 Z" fill="${ENCRE}"/><path d="M -2 -14 L 2 -14 L 3 18 L -3 18 Z" fill="${ENCRE}"/>
    <path d="M -10 14 H 10" ${TRAIT} stroke-width="4"/><path d="M -22 -12 Q 0 -16 22 -12 L 22 -8 Q 0 -10 -22 -8 Z" fill="${ENCRE}"/>
    <path d="M -16 -9 V -1 M 16 -9 V -1" ${TRAIT} stroke-width="2"/>`,
  fusee: `<path d="M 0 -22 Q 10 -12 9 8 L -9 8 Q -10 -12 0 -22 Z" fill="${ENCRE}"/><circle cx="0" cy="-6" r="4" fill="${PARCHEMIN}"/>
    <path d="M -9 0 L -16 12 L -9 10 Z M 9 0 L 16 12 L 9 10 Z" fill="${ENCRE}"/><path d="M -4 12 L 0 22 L 4 12 Z" fill="#d9822b"/>`,
  telephone: `<rect x="-12" y="-21" width="24" height="42" rx="5" fill="${ENCRE}"/><rect x="-8.5" y="-15" width="17" height="27" rx="1.5" fill="${PARCHEMIN}"/>
    <circle cx="0" cy="16.5" r="2" fill="${PARCHEMIN}"/>`,
};
const JALONS_DECOR = [
  [-52, "temple"],
  [800, "couronne"],
  [1492, "caravelle"],
  [1789, "bastille"],
  [1903, "biplan"],
  [1969, "fusee"],
  [2016, "telephone"],
];

export function buildDecorSvg() {
  const h = 320;
  const y = h / 2;
  const x0 = 95;
  // Dernier jalon à distance de la flèche
  const x1 = 690;
  const pas = (x1 - x0) / (JALONS_DECOR.length - 1);
  const jalons = JALONS_DECOR.map(([a, picto], k) => {
    const x = x0 + k * pas;
    const haut = k % 2 === 0;
    const cy = haut ? y - 82 : y + 82;
    const yAnnee = haut ? y + 56 : y - 30;
    return [
      `<line x1="${x}" y1="${y}" x2="${x}" y2="${haut ? cy + 38 : cy - 38}" stroke="${ENCRE}" stroke-width="2.5" stroke-dasharray="4 4"/>`,
      `<circle cx="${x}" cy="${cy}" r="38" fill="${PARCHEMIN}" stroke="${ENCRE}" stroke-width="3"/>`,
      `<g transform="translate(${x} ${cy})">${PICTOS[picto]}</g>`,
      `<circle cx="${x}" cy="${y}" r="9" fill="#b5651d" stroke="${ENCRE}" stroke-width="3"/>`,
      `<text x="${x}" y="${yAnnee}" font-family="${FONT_FAMILY}" font-size="${a < 0 ? 26 : 34}" text-anchor="middle" fill="${ENCRE}">${escapeXml(formatAnnee(a))}</text>`,
    ].join("");
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGEUR}" height="${h}" viewBox="0 0 ${LARGEUR} ${h}">
<defs><radialGradient id="parchemin" cx="50%" cy="50%" r="75%"><stop offset="0%" stop-color="#f6ead0"/><stop offset="70%" stop-color="#ead7ad"/><stop offset="100%" stop-color="#c9a873"/></radialGradient></defs>
<rect width="${LARGEUR}" height="${h}" fill="url(#parchemin)"/>
<rect x="10" y="10" width="${LARGEUR - 20}" height="${h - 20}" rx="12" fill="none" stroke="${ENCRE}" stroke-width="2" stroke-opacity="0.5"/>
<line x1="40" y1="${y}" x2="${LARGEUR - 50}" y2="${y}" stroke="${ENCRE}" stroke-width="6" stroke-linecap="round"/>
<path d="M ${LARGEUR - 56} ${y - 13} L ${LARGEUR - 56} ${y + 13} L ${LARGEUR - 34} ${y} Z" fill="${ENCRE}"/>
${jalons.join("\n")}
</svg>`;
}

async function rasterize(svg) {
  const fontPaths = await readGameFontPaths();
  const resvg = new Resvg(Buffer.from(texteAffichable(svg), "utf8"), {
    fitTo: { mode: "width", value: LARGEUR },
    font: { fontFiles: fontPaths, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  });
  return { buffer: Buffer.from(resvg.render().asPng()), mimeType: "image/png" };
}

export const getFriseImage = (frise) => rasterize(buildFriseSvg(frise));
const QUALITE_JPEG = 85;

export async function getDecorImage() {
  const fontPaths = await readGameFontPaths();
  const rendu = new Resvg(Buffer.from(buildDecorSvg(), "utf8"), {
    fitTo: { mode: "width", value: LARGEUR },
    font: { fontFiles: fontPaths, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  }).render();
  const buffer = Buffer.from(jpeg.encode({ data: rendu.pixels, width: rendu.width, height: rendu.height }, QUALITE_JPEG).data);
  return { buffer, mimeType: "image/jpeg" };
}
