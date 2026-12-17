// ============================================================
// tresorImage.js — Images de la Carte au trésor : île de 6 × 6 cases dessinée
// en 1200 × 1200 (carte carrée : Discord plafonne la hauteur d'une image,
// elle s'affiche donc aussi grande qu'un paysage sur ordinateur et plus
// grande sur mobile), rastérisée par @resvg/resvg-js en 600 px de large puis
// encodée en JPEG.
// - fond : `tresor/images/tresor-fond.png` (Vercel Blob), décor complet sans
//   pion (zones, obstacles, repères, coordonnées), produit par
//   `terrainSvg()` avec jeux/outils/tresor/genererFond.mjs, ou remplacé par
//   une illustration de même cadrage ;
// - carte du jour (message public) : le fond seul, rien de secret ;
// - pions d'un joueur (éphémère) : rendus sans état depuis `d` (encodePions,
//   aucun secret dans l'URL) ;
// - révélation : les 6 coffres, une fois la partie terminée.
// Lisibilité mobile : aucun texte de moins de 48 px sur 1200 px de large.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import jpeg from "jpeg-js";
import { readBlobAsset, readGameFontPaths } from "@clash/commun/blobAssets.js";
import { COLS, TAILLE, ZONES, ZONES_GRILLE, OBSTACLES, REPERES, PIRATES, K, NB_PIRATES, ligne, col, indexDe, estCreusable } from "./tresorCarte.js";

export const FOND_PATH = "tresor/images/tresor-fond.png";
// Illustration d'annonce (900 × 507), servie telle quelle
const ILLUSTRATION_PATH = "tresor/images/tresor-start.webp";
const FONT_FAMILY = "Inter";
const S = 1200;
const X0 = 110;
const Y0 = 110;
const C = 165; // côté d'une case
const LARGEUR_RENDU = 600;
const QUALITE_JPEG = 85;

// Teinte et motif de chaque zone
const STYLE_ZONES = {
  F: { fond: "#a8977c", motif: "roche" },
  J: { fond: "#3f8a3c", motif: "feuilles" },
  M: { fond: "#6e8a5c", motif: "flaques" },
  R: { fond: "#a99aae", motif: "briques" },
  V: { fond: "#d49a55", motif: "paves" },
  P: { fond: "#efd496", motif: "sable" },
};
// Étiquettes de zone : centre (en cases, 0 = bord ouest/nord)
const ETIQUETTES = { F: [1.0, 1.22], J: [4.0, 1.22], M: [5.0, 2.31], R: [1.0, 3.22], V: [3.0, 2.31], P: [3.5, 5.31] };

const zoneDe = (c, r) => ZONES_GRILLE[r][c];
const cx = (c) => X0 + c * C;
const cy = (r) => Y0 + r * C;

// ── Icônes (centrées sur 0,0, taille ~100) ─────────────────────
const ICONES = {
  palmier: `
    <path d="M6 48 C 2 20, -4 0, 2 -18" stroke="#7a4b24" stroke-width="12" fill="none" stroke-linecap="round"/>
    <path d="M2 -18 C -20 -40, -44 -34, -54 -16 C -36 -30, -18 -26, 2 -18Z" fill="#2f7d2a"/>
    <path d="M2 -18 C 22 -42, 46 -36, 56 -14 C 36 -30, 20 -26, 2 -18Z" fill="#3c9a33"/>
    <path d="M2 -18 C -6 -48, 10 -60, 26 -58 C 12 -50, 6 -36, 2 -18Z" fill="#46a83a"/>
    <path d="M2 -18 C -14 -14, -32 2, -34 20 C -22 4, -10 -6, 2 -18Z" fill="#2f7d2a"/>
    <path d="M2 -18 C 18 -14, 34 0, 38 18 C 24 4, 14 -6, 2 -18Z" fill="#3c9a33"/>
    <circle cx="-4" cy="-14" r="6" fill="#6b3d1c"/><circle cx="8" cy="-12" r="6" fill="#6b3d1c"/>
    <ellipse cx="6" cy="52" rx="26" ry="7" fill="#000" opacity=".18"/>`,
  rocher: `
    <ellipse cx="0" cy="48" rx="62" ry="12" fill="#000" opacity=".22"/>
    <path d="M-62 44 L-50 -6 L-22 -40 L12 -48 L44 -20 L62 40 Z" fill="#6f6a66" stroke="#3d3936" stroke-width="5" stroke-linejoin="round"/>
    <path d="M-22 -40 L-8 0 L-50 -6 M-8 0 L30 10 L44 -20 M30 10 L62 40" stroke="#3d3936" stroke-width="4" fill="none"/>
    <path d="M-22 -40 L12 -48 L-8 0 Z" fill="#8d8781"/>`,
  cascade: `
    <path d="M-56 -60 h112 v120 h-112 z" fill="#2c84c4"/>
    <path d="M-40 -60 v120 M-14 -60 v120 M12 -60 v120 M38 -60 v120" stroke="#bfe6ff" stroke-width="7" stroke-dasharray="26 14"/>
    <ellipse cx="0" cy="56" rx="62" ry="16" fill="#e8f7ff"/>`,
  puits: `
    <ellipse cx="0" cy="46" rx="56" ry="12" fill="#000" opacity=".2"/>
    <circle cx="0" cy="0" r="50" fill="#8e8a86" stroke="#4a4643" stroke-width="6"/>
    <circle cx="0" cy="0" r="30" fill="#1b2a3a" stroke="#4a4643" stroke-width="5"/>
    <path d="M-50 0 h20 M30 0 h20 M0 -50 v20 M0 30 v20 M-35 -35 l14 14 M35 35 l-14 -14 M35 -35 l-14 14 M-35 35 l14 -14" stroke="#4a4643" stroke-width="4"/>`,
  sables: `
    <ellipse cx="0" cy="4" rx="64" ry="44" fill="#b99a5e"/>
    <ellipse cx="0" cy="4" rx="46" ry="30" fill="none" stroke="#7d6235" stroke-width="6"/>
    <ellipse cx="0" cy="4" rx="26" ry="16" fill="none" stroke="#7d6235" stroke-width="6"/>
    <circle cx="0" cy="4" r="6" fill="#5b4422"/>`,
  canon: `
    <ellipse cx="0" cy="40" rx="50" ry="9" fill="#000" opacity=".2"/>
    <path d="M-48 -4 L40 -30 L48 -14 L-38 18 Z" fill="#2b2b2e" stroke="#111" stroke-width="4" stroke-linejoin="round"/>
    <circle cx="44" cy="-22" r="10" fill="#111"/>
    <circle cx="-14" cy="20" r="20" fill="#7a4b24" stroke="#3f2410" stroke-width="5"/>
    <circle cx="-14" cy="20" r="5" fill="#3f2410"/>`,
  crane: `
    <path d="M-38 -4 C -38 -50, 38 -50, 38 -4 C 38 14, 26 20, 24 30 L-24 30 C -26 20, -38 14, -38 -4Z" fill="#f4efe2" stroke="#4a4038" stroke-width="5"/>
    <ellipse cx="-15" cy="-6" rx="11" ry="12" fill="#2a2420"/><ellipse cx="15" cy="-6" rx="11" ry="12" fill="#2a2420"/>
    <path d="M0 6 l-6 12 h12 z" fill="#2a2420"/>
    <path d="M-16 30 v14 M0 30 v14 M16 30 v14 M-24 44 h48" stroke="#4a4038" stroke-width="5"/>`,
  tonneaux: `
    <ellipse cx="0" cy="46" rx="58" ry="10" fill="#000" opacity=".2"/>
    <g transform="translate(-24 4)"><rect x="-24" y="-40" width="48" height="80" rx="14" fill="#9a5f2c" stroke="#4d2c10" stroke-width="5"/>
    <path d="M-24 -18 h48 M-24 18 h48" stroke="#3a3a3a" stroke-width="7"/></g>
    <g transform="translate(26 10)"><rect x="-24" y="-36" width="48" height="72" rx="14" fill="#b06e33" stroke="#4d2c10" stroke-width="5"/>
    <path d="M-24 -14 h48 M-24 14 h48" stroke="#3a3a3a" stroke-width="7"/></g>`,
  statue: `
    <ellipse cx="0" cy="50" rx="44" ry="9" fill="#000" opacity=".2"/>
    <path d="M-30 50 L-34 -30 C -34 -56, 34 -56, 34 -30 L30 50 Z" fill="#8f8a84" stroke="#4a4643" stroke-width="5"/>
    <path d="M-22 -14 h14 M8 -14 h14" stroke="#3a3633" stroke-width="7" stroke-linecap="round"/>
    <path d="M0 -10 v24 h-8" stroke="#3a3633" stroke-width="5" fill="none"/>
    <path d="M-14 30 h28" stroke="#3a3633" stroke-width="6" stroke-linecap="round"/>`,
  epave: `
    <path d="M-60 18 L52 -6 L44 30 L-48 42 Z" fill="#7a4b24" stroke="#3f2410" stroke-width="5" stroke-linejoin="round"/>
    <path d="M-40 26 L40 10 M-30 36 L30 24" stroke="#3f2410" stroke-width="4"/>
    <path d="M-6 12 L-18 -52" stroke="#3f2410" stroke-width="7" stroke-linecap="round"/>
    <path d="M-18 -52 L18 -34 L-12 -24 Z" fill="#e9e2cf" stroke="#6b6355" stroke-width="3"/>
    <path d="M-70 44 q 20 -10 40 0 t 40 0 t 40 0 t 30 0" stroke="#e8f7ff" stroke-width="5" fill="none"/>`,
  drapeau: `
    <path d="M-20 54 V-54" stroke="#3a2412" stroke-width="9" stroke-linecap="round"/>
    <path d="M-20 -54 L46 -34 L-20 -12 Z" fill="#e8413c" stroke="#7d1512" stroke-width="5" stroke-linejoin="round"/>
    <ellipse cx="-20" cy="56" rx="22" ry="7" fill="#000" opacity=".25"/>`,
};

// Coffre (couleur du pirate, lettre de 48 px)
function coffre(couleur, lettre, tresor) {
  const halo = tresor
    ? `<circle r="78" fill="#ffe27a" opacity=".55"/><circle r="64" fill="#fff4b8" opacity=".6"/>`
    : "";
  return `${halo}
    <ellipse cx="0" cy="46" rx="58" ry="10" fill="#000" opacity=".25"/>
    <rect x="-56" y="-14" width="112" height="60" rx="8" fill="${couleur}" stroke="#2a1606" stroke-width="6"/>
    <path d="M-56 -14 C -56 -52, 56 -52, 56 -14 Z" fill="${couleur}" stroke="#2a1606" stroke-width="6" stroke-linejoin="round"/>
    <path d="M-56 -14 h112" stroke="#e5b53c" stroke-width="8"/>
    <rect x="-34" y="0" width="68" height="40" rx="6" fill="#fff" opacity=".92"/>
    <text x="0" y="36" text-anchor="middle" font-family="Inter" font-size="48" fill="#2a1606">${lettre}</text>`;
}

// ── Motifs de terrain ───────────────────────────────────────────
const DEFS = `
  <pattern id="roche" width="60" height="60" patternUnits="userSpaceOnUse">
    <path d="M6 18 l14 -8 l12 6 M34 44 l12 -6 l10 8 M40 14 l8 4" stroke="#7d6f58" stroke-width="4" fill="none" stroke-linecap="round"/></pattern>
  <pattern id="feuilles" width="56" height="56" patternUnits="userSpaceOnUse">
    <ellipse cx="14" cy="16" rx="9" ry="5" fill="#2f6f2c" transform="rotate(-30 14 16)"/>
    <ellipse cx="42" cy="40" rx="9" ry="5" fill="#357a31" transform="rotate(25 42 40)"/></pattern>
  <pattern id="flaques" width="70" height="70" patternUnits="userSpaceOnUse">
    <ellipse cx="20" cy="22" rx="14" ry="6" fill="#4f7a76"/><ellipse cx="52" cy="54" rx="10" ry="4" fill="#4f7a76"/>
    <path d="M44 20 v-12 M50 22 v-14" stroke="#4d6b3c" stroke-width="3"/></pattern>
  <pattern id="briques" width="60" height="40" patternUnits="userSpaceOnUse">
    <path d="M0 20 h60 M0 40 h60 M20 0 v20 M50 20 v20" stroke="#8b7c90" stroke-width="3"/></pattern>
  <pattern id="paves" width="40" height="40" patternUnits="userSpaceOnUse">
    <circle cx="10" cy="10" r="3" fill="#b77f40"/><circle cx="30" cy="30" r="3" fill="#b77f40"/></pattern>
  <pattern id="sable" width="36" height="36" patternUnits="userSpaceOnUse">
    <circle cx="8" cy="8" r="2.4" fill="#d6b675"/><circle cx="26" cy="22" r="2.4" fill="#d6b675"/></pattern>
  <pattern id="vagues" width="120" height="60" patternUnits="userSpaceOnUse">
    <path d="M10 30 q 15 -12 30 0 t 30 0" stroke="#3d8fc0" stroke-width="4" fill="none" stroke-linecap="round"/></pattern>`;


// ── Terrain (décor du fond) ─────────────────────────────────────

// Décor complet sans pion : mer, île, zones, obstacles, repères, étiquettes,
// coordonnées et boussole. Sert à produire le fond PNG
// (jeux/outils/tresor/genererFond.mjs).
export function terrainSvg() {
  const p = [];
  p.push(`<rect width="${S}" height="${S}" fill="#2273a8"/><rect width="${S}" height="${S}" fill="url(#vagues)"/>`);
  // Côte : écume puis sable
  p.push(`<rect x="${X0 - 22}" y="${Y0 - 22}" width="${6 * C + 44}" height="${6 * C + 44}" rx="54" fill="#cfeefc" opacity=".7"/>`);
  p.push(`<rect x="${X0 - 12}" y="${Y0 - 12}" width="${6 * C + 24}" height="${6 * C + 24}" rx="40" fill="#efd496"/>`);
  p.push(`<clipPath id="ile"><rect x="${X0}" y="${Y0}" width="${6 * C}" height="${6 * C}" rx="30"/></clipPath><g clip-path="url(#ile)">`);
  for (let r = 0; r < TAILLE; r++)
    for (let c = 0; c < TAILLE; c++) {
      const z = STYLE_ZONES[zoneDe(c, r)];
      p.push(`<rect x="${cx(c)}" y="${cy(r)}" width="${C}" height="${C}" fill="${z.fond}"/>`);
      p.push(`<rect x="${cx(c)}" y="${cy(r)}" width="${C}" height="${C}" fill="url(#${z.motif})"/>`);
    }
  // Obstacles : case assombrie
  for (const n of Object.keys(OBSTACLES)) {
    const i = indexDe(n);
    p.push(`<rect x="${cx(col(i))}" y="${cy(ligne(i))}" width="${C}" height="${C}" fill="#1a1208" opacity=".28"/>`);
  }
  // Quadrillage fin
  for (let i = 1; i < TAILLE; i++) {
    p.push(`<path d="M${X0 + i * C} ${Y0} v${6 * C} M${X0} ${Y0 + i * C} h${6 * C}" stroke="#2a1d10" stroke-opacity=".35" stroke-width="3"/>`);
  }
  // Frontières de zones (épaisses)
  const f = [];
  for (let r = 0; r < TAILLE; r++)
    for (let c = 0; c < TAILLE; c++) {
      if (c < 5 && zoneDe(c, r) !== zoneDe(c + 1, r)) f.push(`M${cx(c + 1)} ${cy(r)} v${C}`);
      if (r < 5 && zoneDe(c, r) !== zoneDe(c, r + 1)) f.push(`M${cx(c)} ${cy(r + 1)} h${C}`);
    }
  p.push(`<path d="${f.join(" ")}" stroke="#2a1606" stroke-width="10" stroke-linecap="round"/>`);
  p.push(`</g>`);
  p.push(`<rect x="${X0}" y="${Y0}" width="${6 * C}" height="${6 * C}" rx="30" fill="none" stroke="#2a1606" stroke-width="10"/>`);

  const icone = (n, nom) => {
    const i = indexDe(n);
    p.push(`<g transform="translate(${cx(col(i)) + C / 2} ${cy(ligne(i)) + C / 2 + 18}) scale(.95)">${ICONES[nom]}</g>`);
  };
  for (const [n, nom] of Object.entries(OBSTACLES)) icone(n, nom);
  for (const [n, nom] of Object.entries(REPERES)) icone(n, nom);

  for (const [k, [ex, ey]] of Object.entries(ETIQUETTES)) {
    p.push(
      `<text x="${X0 + ex * C}" y="${Y0 + ey * C}" text-anchor="middle" font-size="48" fill="#fff" stroke="#2a1606" stroke-width="10" paint-order="stroke" stroke-linejoin="round" letter-spacing="2">${ZONES[k].nom.toUpperCase()}</text>`,
    );
  }
  for (let i = 0; i < TAILLE; i++) {
    const txt = (x, y, t) =>
      `<text x="${x}" y="${y}" text-anchor="middle" font-size="56" fill="#fff" stroke="#123c5a" stroke-width="10" paint-order="stroke">${t}</text>`;
    p.push(txt(X0 + i * C + C / 2, 76, COLS[i]));
    p.push(txt(52, Y0 + i * C + C / 2 + 20, i + 1));
  }
  p.push(`<g transform="translate(1150 52)"><path d="M0 -34 L12 4 L0 -4 L-12 4 Z" fill="#fff" stroke="#123c5a" stroke-width="4" stroke-linejoin="round"/>
    <text x="0" y="48" text-anchor="middle" font-size="48" fill="#fff" stroke="#123c5a" stroke-width="10" paint-order="stroke">N</text></g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" font-family="${FONT_FAMILY}" font-weight="700"><defs>${DEFS}</defs>${p.join("")}</svg>`;
}

// ── Pions dans l'URL (sans état) ────────────────────────────────

// `pions` : case de chaque pirate (index 0..35) ou null, dans l'ordre de
// PIRATES. 6 caractères : case en base 36, « x » sans pion.
export const encodePions = (pions) => PIRATES.map((_, p) => (estCreusable(pions?.[p]) ? pions[p].toString(36) : "x")).join("");

// Décode et valide (null si invalide : longueur, case inconnue ou obstacle)
export function decodePions(param) {
  const s = String(param ?? "");
  if (!/^[0-9a-zx]+$/.test(s) || s.length !== NB_PIRATES) return null;
  const pions = [...s].map((ch) => (ch === "x" ? null : parseInt(ch, 36)));
  return pions.every((c) => c === null || estCreusable(c)) ? pions : null;
}

// ── Calques ─────────────────────────────────────────────────────

// Positions des pions d'une même case (décalés quand ils sont plusieurs)
function positionsDansCase(n) {
  if (n === 1) return [[0, 0]];
  if (n === 2) return [[-36, 0], [36, 0]];
  if (n === 3) return [[-36, -20], [36, -20], [0, 38]];
  return Array.from({ length: n }, (_, k) => [(k % 2 ? 38 : -38), -36 + Math.floor(k / 2) * 40]);
}

function pionSvg(p, x, y, grand) {
  const r = grand ? 52 : 38;
  const { couleur, cle } = PIRATES[p];
  return `<circle cx="${x}" cy="${y + 6}" r="${r}" fill="#000" opacity=".3"/>
    <circle cx="${x}" cy="${y}" r="${r}" fill="${couleur}" stroke="#1b1206" stroke-width="6"/>
    <text x="${x}" y="${y + (grand ? 20 : 17)}" text-anchor="middle" font-size="${grand ? 56 : 48}" fill="#fff" stroke="#1b1206" stroke-width="8" paint-order="stroke">${cle}</text>`;
}

export function calquePions(pions) {
  const parCase = new Map();
  PIRATES.forEach((_, p) => {
    const c = pions?.[p];
    if (estCreusable(c)) parCase.set(c, [...(parCase.get(c) ?? []), p]);
  });
  let out = "";
  for (const [c, liste] of parCase) {
    const x0 = cx(col(c)) + C / 2;
    const y0 = cy(ligne(c)) + C / 2;
    const pos = positionsDansCase(liste.length);
    liste.forEach((p, k) => (out += pionSvg(p, x0 + pos[k][0], y0 + pos[k][1], liste.length === 1)));
  }
  return out;
}

// Coffres de la solution, celui de Kévina auréolé
export function calqueCoffres(solution) {
  return solution
    .map((c, p) => `<g transform="translate(${cx(col(c)) + C / 2} ${cy(ligne(c)) + C / 2 + 18})">${coffre(PIRATES[p].couleur, PIRATES[p].cle, p === K)}</g>`)
    .join("");
}

// Fond (PNG en base64) et calque par-dessus
export const cadre = (fond, calque = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" font-family="${FONT_FAMILY}" font-weight="700">
  <image href="data:image/png;base64,${fond}" x="0" y="0" width="${S}" height="${S}"/>${calque}</svg>`;

// ── Rendu ─────────────────────────────────────────────────────────

let fondCache = null;
async function fondBase64() {
  if (!fondCache) fondCache = (await readBlobAsset(FOND_PATH)).toString("base64");
  return fondCache;
}

export async function rendreSvg(svg, { largeur = LARGEUR_RENDU, fontFiles = null } = {}) {
  const rendu = new Resvg(svg, {
    fitTo: { mode: "width", value: largeur },
    font: { fontFiles: fontFiles ?? (await readGameFontPaths()), loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  }).render();
  return rendu;
}

async function rendreJpeg(svg) {
  const rendu = await rendreSvg(svg);
  const buffer = Buffer.from(jpeg.encode({ data: rendu.pixels, width: rendu.width, height: rendu.height }, QUALITE_JPEG).data);
  return { buffer, mimeType: "image/jpeg" };
}

export async function getCarteImage() {
  return rendreJpeg(cadre(await fondBase64()));
}

export async function getPionsImage(pions) {
  return rendreJpeg(cadre(await fondBase64(), calquePions(pions)));
}

export async function getRevelationImage(solution) {
  return rendreJpeg(cadre(await fondBase64(), calqueCoffres(solution)));
}

export async function getIllustrationImage() {
  return { buffer: await readBlobAsset(ILLUSTRATION_PATH), mimeType: "image/webp" };
}
