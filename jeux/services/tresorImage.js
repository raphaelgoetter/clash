// ============================================================
// tresorImage.js — Images de la Carte au trésor : île de 6 × 6 cases dessinée
// en 1200 × 1200 (carte carrée : Discord plafonne la hauteur d'une image,
// elle s'affiche donc aussi grande qu'un paysage sur ordinateur et plus
// grande sur mobile), rastérisée par @resvg/resvg-js en 600 px de large puis
// encodée en JPEG.
// - fond de chaque île (`FONDS`, Vercel Blob), décor complet sans pion
//   (zones, obstacles, repères, coordonnées), produit par `terrainSvg(ile)`
//   avec jeux/outils/tresor/genererFond.mjs, ou remplacé par une illustration
//   de même cadrage ;
// - carte du jour (message public) : le fond seul, rien de secret ;
// - pions d'un joueur (éphémère) : rendus sans état depuis `d` (encodePions,
//   aucun secret dans l'URL) ;
// - révélation : les 6 coffres, une fois la partie terminée.
// Lisibilité mobile : aucun texte de moins de 48 px sur 1200 px de large.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import jpeg from "jpeg-js";
import { readBlobAsset, readGameFontPaths } from "@clash/commun/blobAssets.js";
import { COLS, TAILLE, PIRATES, K, NB_PIRATES, ligne, col, indexDe, estCase, carteIle } from "./tresorCarte.js";

// Fond de chaque île (Blob)
export const FONDS = {
  tropicale: "tresor/images/tresor-fond.png",
  hantee: "tresor/images/tresor-fond-hantee.png",
  knacksheim: "tresor/images/tresor-fond-knacksheim.png",
};
// Illustration d'annonce de chaque île (900 × 507), servie telle quelle
const ILLUSTRATIONS = {
  tropicale: "tresor/images/tresor-start.webp",
  hantee: "tresor/images/tresor-hantee-start.webp",
  knacksheim: "tresor/images/tresor-knacksheim-start.webp",
};
const FONT_FAMILY = "Inter";
const S = 1200;
const X0 = 110;
const Y0 = 110;
const C = 165; // côté d'une case
const LARGEUR_RENDU = 600;
const QUALITE_JPEG = 85;

// Décor de chaque île : mer, côte, coordonnées, teinte et motif de chaque
// zone, étiquettes de zone (centre du texte en cases, 0 = bord ouest/nord).
// ⚠️ Ligne de base d'une étiquette posée sous une frontière : au moins 0.31
// case sous le haut de sa case (0.36 sur l'île hantée), sinon le texte
// couvre le trait de la frontière.
const STYLES = {
  tropicale: {
    mer: "#2273a8",
    vagues: "#3d8fc0",
    ecume: "#cfeefc",
    cote: "#efd496",
    coord: "#123c5a",
    zones: {
      F: { fond: "#a8977c", motif: "roche" },
      J: { fond: "#3f8a3c", motif: "feuilles" },
      M: { fond: "#6e8a5c", motif: "flaques" },
      R: { fond: "#a99aae", motif: "briques" },
      V: { fond: "#d49a55", motif: "paves" },
      P: { fond: "#efd496", motif: "sable" },
    },
    etiquettes: { F: [1.0, 1.22], J: [4.0, 1.22], M: [5.0, 2.31], R: [1.0, 3.22], V: [3.0, 2.31], P: [3.5, 5.31] },
  },
  hantee: {
    mer: "#1d2742",
    vagues: "#33456c",
    ecume: "#8fa3c2",
    cote: "#b9ae8e",
    coord: "#0b1222",
    zones: {
      O: { fond: "#5f5852", motif: "rocheSombre" },
      H: { fond: "#6c5180", motif: "planches" },
      C: { fond: "#7b8573", motif: "croix" },
      G: { fond: "#3f5f42", motif: "racines" },
      B: { fond: "#526e5c", motif: "flaques" },
      Q: { fond: "#c4b995", motif: "galets" },
    },
    etiquettes: { O: [1.0, 1.36], H: [3.0, 1.36], C: [5.0, 1.36], G: [1.0, 3.36], B: [3.5, 2.36], Q: [2.5, 5.36] },
  },
  // Village alsacien : prés autour du village (« mer »), chemin de terre (« côte »)
  knacksheim: {
    mer: "#5f8f3e",
    vagues: "#4f7c32",
    ecume: "#a9c98a",
    cote: "#d8c39a",
    coord: "#22361a",
    zones: {
      F: { fond: "#2f6b3a", motif: "sapins" },
      C: { fond: "#b9786a", motif: "gres" },
      V: { fond: "#93ab4e", motif: "vignes" },
      P: { fond: "#d6b98e", motif: "paves" },
      R: { fond: "#6f9a78", motif: "flaques" },
      H: { fond: "#a9c97c", motif: "choux" },
    },
    etiquettes: { F: [1.0, 1.22], C: [3.0, 1.22], V: [5.0, 2.22], P: [3.0, 3.22], R: [2.5, 5.36], H: [5.0, 3.36] },
  },
};
const cx = (c) => X0 + c * C;
const cy = (r) => Y0 + r * C;

// ── Icônes (centrées sur 0,0, taille ~100) ─────────────────────
const ICONES = {
  // Feuilles claires cernées de sombre : lisibles sur la jungle comme sur le sable
  palmier: `
    <ellipse cx="4" cy="50" rx="34" ry="10" fill="#ead59a" stroke="#8a6a32" stroke-width="3"/>
    <path d="M6 48 C 2 20, -4 0, 2 -18" stroke="#3a2210" stroke-width="18" fill="none" stroke-linecap="round"/>
    <path d="M6 48 C 2 20, -4 0, 2 -18" stroke="#9a6430" stroke-width="10" fill="none" stroke-linecap="round"/>
    <g stroke="#173d10" stroke-width="5" stroke-linejoin="round">
    <path d="M2 -18 C -20 -40, -44 -34, -54 -16 C -36 -30, -18 -26, 2 -18Z" fill="#6cc443"/>
    <path d="M2 -18 C 22 -42, 46 -36, 56 -14 C 36 -30, 20 -26, 2 -18Z" fill="#86d957"/>
    <path d="M2 -18 C -6 -48, 10 -60, 26 -58 C 12 -50, 6 -36, 2 -18Z" fill="#9be56a"/>
    <path d="M2 -18 C -14 -14, -32 2, -34 20 C -22 4, -10 -6, 2 -18Z" fill="#6cc443"/>
    <path d="M2 -18 C 18 -14, 34 0, 38 18 C 24 4, 14 -6, 2 -18Z" fill="#86d957"/></g>
    <circle cx="-4" cy="-14" r="7" fill="#6b3d1c" stroke="#2a1606" stroke-width="3"/><circle cx="9" cy="-12" r="7" fill="#6b3d1c" stroke="#2a1606" stroke-width="3"/>`,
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
  // Île hantée
  chaudron: `
    <ellipse cx="0" cy="48" rx="54" ry="10" fill="#000" opacity=".25"/>
    <path d="M-30 30 l-10 18 M30 30 l10 18" stroke="#0e0e12" stroke-width="7" stroke-linecap="round"/>
    <path d="M-50 -10 C -54 44, 54 44, 50 -10 Z" fill="#2a2a32" stroke="#0e0e12" stroke-width="5"/>
    <ellipse cx="0" cy="-10" rx="54" ry="14" fill="#5fd35a" stroke="#0e0e12" stroke-width="5"/>
    <circle cx="-16" cy="-24" r="9" fill="#8bf07f"/><circle cx="10" cy="-36" r="7" fill="#8bf07f"/><circle cx="26" cy="-22" r="5" fill="#8bf07f"/>`,
  cloche: `
    <ellipse cx="0" cy="50" rx="50" ry="9" fill="#000" opacity=".22"/>
    <path d="M-46 50 V-48 H46 V50" stroke="#5a3a1c" stroke-width="10" fill="none" stroke-linejoin="round"/>
    <path d="M0 -48 v12" stroke="#2e2e34" stroke-width="5"/>
    <path d="M-28 20 C -28 -22, -18 -36, 0 -36 C 18 -36, 28 -22, 28 20 L36 28 H-36 Z" fill="#c9a03a" stroke="#5c4310" stroke-width="5" stroke-linejoin="round"/>
    <circle cx="0" cy="36" r="8" fill="#5c4310"/>`,
  cercueil: `
    <ellipse cx="0" cy="52" rx="36" ry="8" fill="#000" opacity=".25"/>
    <path d="M-18 -58 L18 -58 L34 -26 L22 50 L-22 50 L-34 -26 Z" fill="#6b4226" stroke="#2e1a0c" stroke-width="5" stroke-linejoin="round"/>
    <path d="M0 -38 V12 M-15 -20 H15" stroke="#e2d4b2" stroke-width="7" stroke-linecap="round"/>`,
  corbeau: `
    <ellipse cx="0" cy="52" rx="34" ry="7" fill="#000" opacity=".22"/>
    <rect x="-24" y="18" width="48" height="34" rx="4" fill="#6b4a2c" stroke="#2e1a0c" stroke-width="4"/>
    <path d="M-6 8 v12 M8 8 v12" stroke="#e3a72f" stroke-width="5"/>
    <path d="M-28 -6 L-56 8 L-30 12 Z" fill="#1d1d26"/>
    <ellipse cx="-2" cy="-6" rx="32" ry="20" fill="#1d1d26"/>
    <path d="M-20 -10 C -6 -20, 10 -18, 18 -8" stroke="#3a3a4a" stroke-width="4" fill="none"/>
    <circle cx="24" cy="-28" r="17" fill="#1d1d26"/>
    <path d="M38 -32 L58 -25 L38 -19 Z" fill="#e3a72f"/>
    <circle cx="28" cy="-32" r="4.5" fill="#f4e66a"/>`,
  saule: `
    <ellipse cx="0" cy="52" rx="44" ry="9" fill="#000" opacity=".22"/>
    <path d="M0 52 C 2 20, -4 0, 0 -20" stroke="#1e140c" stroke-width="18" fill="none" stroke-linecap="round"/>
    <path d="M0 52 C 2 20, -4 0, 0 -20" stroke="#6a4a30" stroke-width="10" fill="none" stroke-linecap="round"/>
    <ellipse cx="0" cy="-30" rx="48" ry="30" fill="#9cc272" stroke="#1f3318" stroke-width="5"/>
    <path d="M-42 -22 q -6 30 -2 54 M-26 -12 q -4 28 0 50 M26 -12 q 4 28 0 50 M42 -22 q 6 30 2 54 M-12 -10 q -2 24 0 40 M12 -10 q 2 24 0 40" stroke="#1f3318" stroke-width="12" fill="none" stroke-linecap="round"/>
    <path d="M-42 -22 q -6 30 -2 54 M-26 -12 q -4 28 0 50 M26 -12 q 4 28 0 50 M42 -22 q 6 30 2 54 M-12 -10 q -2 24 0 40 M12 -10 q 2 24 0 40" stroke="#b6d68c" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  epouvantail: `
    <ellipse cx="0" cy="52" rx="34" ry="8" fill="#000" opacity=".22"/>
    <path d="M0 52 V-20 M-50 -4 H50" stroke="#6b4a2c" stroke-width="9" stroke-linecap="round"/>
    <path d="M-30 -8 H30 L22 32 H-22 Z" fill="#8a5a8a" stroke="#3d2340" stroke-width="4" stroke-linejoin="round"/>
    <path d="M-50 -4 l-6 10 M-50 -4 l-8 2 M50 -4 l6 10 M50 -4 l8 2" stroke="#e0c068" stroke-width="4" stroke-linecap="round"/>
    <circle cx="0" cy="-26" r="18" fill="#d9c18a" stroke="#6b5530" stroke-width="4"/>
    <path d="M-9 -32 l6 6 M-3 -32 l-6 6 M3 -32 l6 6 M9 -32 l-6 6 M-8 -18 h16" stroke="#3a2a1a" stroke-width="3"/>
    <path d="M-30 -40 H30 M-14 -40 L-10 -62 H10 L14 -40 Z" fill="#3a2a1a" stroke="#3a2a1a" stroke-width="6" stroke-linejoin="round"/>`,
  lanterne: `
    <ellipse cx="0" cy="52" rx="30" ry="7" fill="#000" opacity=".22"/>
    <circle cx="0" cy="-14" r="44" fill="#ffd36b" opacity=".3"/>
    <path d="M0 52 V10" stroke="#2e2e34" stroke-width="8"/>
    <path d="M-18 -36 H18 L22 10 H-22 Z" fill="#ffcf4a" stroke="#2e2e34" stroke-width="5" stroke-linejoin="round"/>
    <path d="M-26 -36 H26 L0 -56 Z" fill="#2e2e34"/>
    <path d="M0 -26 C -9 -14, -7 -2, 0 2 C 7 -2, 9 -14, 0 -26Z" fill="#ff8a1e"/>`,
  tombe: `
    <path d="M-30 8 V-34 C -30 -60, 30 -60, 30 -34 V8 Z" fill="#9c9ca2" stroke="#4a4a50" stroke-width="5"/>
    <path d="M0 -44 V-14 M-11 -32 H11" stroke="#4a4a50" stroke-width="6" stroke-linecap="round"/>
    <ellipse cx="0" cy="34" rx="52" ry="24" fill="#5a4330" stroke="#3a2a1c" stroke-width="5"/>
    <ellipse cx="0" cy="36" rx="38" ry="15" fill="#120c08"/>`,
  brume: `
    <path d="M-62 -18 q 16 -14 32 0 t 32 0 t 32 0 t 30 0" stroke="#e4eaf4" stroke-width="13" fill="none" stroke-linecap="round" opacity=".9"/>
    <path d="M-54 8 q 16 -14 32 0 t 32 0 t 32 0 t 26 0" stroke="#e4eaf4" stroke-width="13" fill="none" stroke-linecap="round" opacity=".75"/>
    <path d="M-62 34 q 16 -14 32 0 t 32 0 t 32 0 t 30 0" stroke="#e4eaf4" stroke-width="13" fill="none" stroke-linecap="round" opacity=".6"/>`,
  arbre: `
    <ellipse cx="0" cy="52" rx="40" ry="8" fill="#000" opacity=".25"/>
    <path d="M-6 52 C -2 20, -10 0, -2 -20 M-2 -20 L-30 -50 M-2 -20 L22 -56 M-16 -36 L-42 -32 M10 -40 L38 -38 M-5 6 L-32 -8 M-3 -6 L26 -18" stroke="#3b2c22" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  drapeau: `
    <path d="M-20 54 V-54" stroke="#3a2412" stroke-width="9" stroke-linecap="round"/>
    <path d="M-20 -54 L46 -34 L-20 -12 Z" fill="#e8413c" stroke="#7d1512" stroke-width="5" stroke-linejoin="round"/>
    <ellipse cx="-20" cy="56" rx="22" ry="7" fill="#000" opacity=".25"/>`,
  // Village de Knacksheim
  sapin: `
    <ellipse cx="0" cy="52" rx="38" ry="8" fill="#000" opacity=".22"/>
    <path d="M-8 52 V30 H8 V52 Z" fill="#7a4b24" stroke="#2a1606" stroke-width="4"/>
    <path d="M0 -60 L30 -14 H16 L40 18 H22 L48 36 H-48 L-22 18 H-40 L-16 -14 H-30 Z" fill="#6fcf6a" stroke="#0f2e12" stroke-width="5" stroke-linejoin="round"/>
    <path d="M0 -60 L-16 -14 H-30 Z M-22 18 H-40 L-16 -14 Z" fill="#9be58f"/>`,
  eglise: `
    <ellipse cx="0" cy="52" rx="52" ry="9" fill="#000" opacity=".22"/>
    <path d="M-48 52 V2 L-14 -18 L20 2 V52 Z" fill="#f2e6cf" stroke="#3a2412" stroke-width="5" stroke-linejoin="round"/>
    <path d="M-52 4 L-14 -22 L24 4" fill="none" stroke="#a63c2c" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M20 52 V-12 H48 V52 Z" fill="#f2e6cf" stroke="#3a2412" stroke-width="5"/>
    <path d="M16 -12 L34 -58 L52 -12 Z" fill="#c4553f" stroke="#3a2412" stroke-width="5" stroke-linejoin="round"/>
    <path d="M34 -58 V-72 M27 -66 H41" stroke="#3a2412" stroke-width="5" stroke-linecap="round"/>
    <path d="M-22 52 V28 C -22 18, -6 18, -6 28 V52" fill="#5a3a1c" stroke="#3a2412" stroke-width="4"/>
    <circle cx="34" cy="10" r="8" fill="#5a3a1c"/>`,
  cigogne: `
    <ellipse cx="0" cy="54" rx="30" ry="7" fill="#000" opacity=".22"/>
    <path d="M0 54 V-12" stroke="#5a3a1c" stroke-width="9" stroke-linecap="round"/>
    <ellipse cx="0" cy="-16" rx="34" ry="10" fill="#9a6a3a" stroke="#3a2412" stroke-width="4"/>
    <ellipse cx="-4" cy="-38" rx="22" ry="14" fill="#fff" stroke="#22222a" stroke-width="4"/>
    <path d="M-26 -38 C -26 -28, 4 -26, 12 -34 L-6 -36 Z" fill="#22222a"/>
    <path d="M12 -44 C 18 -58, 20 -66, 14 -72" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round"/>
    <path d="M12 -44 C 18 -58, 20 -66, 14 -72" stroke="#22222a" stroke-width="2" fill="none"/>
    <circle cx="14" cy="-72" r="9" fill="#fff" stroke="#22222a" stroke-width="3"/>
    <path d="M20 -74 L46 -66 L20 -66 Z" fill="#e8562a" stroke="#7a2410" stroke-width="2"/>
    <path d="M-8 -26 V-18 M2 -26 V-18" stroke="#e8562a" stroke-width="4"/>`,
  calvaire: `
    <ellipse cx="0" cy="52" rx="34" ry="8" fill="#000" opacity=".22"/>
    <path d="M-22 52 V36 H22 V52 Z" fill="#c8b9a0" stroke="#3d3428" stroke-width="5"/>
    <path d="M0 36 V-56 M-28 -30 H28" stroke="#3d3428" stroke-width="18" stroke-linecap="round"/>
    <path d="M0 36 V-56 M-28 -30 H28" stroke="#e2d6c0" stroke-width="9" stroke-linecap="round"/>`,
  charrette: `
    <ellipse cx="0" cy="50" rx="58" ry="9" fill="#000" opacity=".22"/>
    <path d="M-54 -6 H40 L34 24 H-48 Z" fill="#b4793e" stroke="#3f2410" stroke-width="5" stroke-linejoin="round"/>
    <path d="M-50 6 H38" stroke="#3f2410" stroke-width="4"/>
    <path d="M40 10 L62 -8" stroke="#3f2410" stroke-width="7" stroke-linecap="round"/>
    <circle cx="-22" cy="28" r="22" fill="#e0b06a" stroke="#3f2410" stroke-width="6"/>
    <path d="M-22 6 V50 M-44 28 H0 M-37 13 L-7 43 M-7 13 L-37 43" stroke="#3f2410" stroke-width="3"/>
    <circle cx="-22" cy="28" r="5" fill="#3f2410"/>`,
  pommier: `
    <ellipse cx="0" cy="52" rx="40" ry="8" fill="#000" opacity=".22"/>
    <path d="M0 52 C 2 30, -4 14, 0 -2" stroke="#2a1606" stroke-width="18" fill="none" stroke-linecap="round"/>
    <path d="M0 52 C 2 30, -4 14, 0 -2" stroke="#8a5a2c" stroke-width="10" fill="none" stroke-linecap="round"/>
    <circle cx="0" cy="-26" r="40" fill="#7fcf5a" stroke="#1f4a16" stroke-width="5"/>
    <circle cx="-18" cy="-34" r="8" fill="#e23b3b" stroke="#6a1010" stroke-width="3"/>
    <circle cx="16" cy="-18" r="8" fill="#e23b3b" stroke="#6a1010" stroke-width="3"/>
    <circle cx="6" cy="-46" r="8" fill="#e23b3b" stroke="#6a1010" stroke-width="3"/>
    <circle cx="-14" cy="-10" r="7" fill="#e23b3b" stroke="#6a1010" stroke-width="3"/>`,
  pressoir: `
    <ellipse cx="0" cy="50" rx="54" ry="9" fill="#000" opacity=".22"/>
    <rect x="-46" y="6" width="92" height="42" rx="8" fill="#8a5a2c" stroke="#3f2410" stroke-width="5"/>
    <path d="M-46 20 H46 M-46 34 H46" stroke="#3f2410" stroke-width="4"/>
    <path d="M-34 6 V-50 H34 V6" stroke="#3f2410" stroke-width="9" fill="none" stroke-linejoin="round"/>
    <path d="M0 -50 V-6" stroke="#5a5a62" stroke-width="10"/>
    <rect x="-30" y="-10" width="60" height="12" rx="3" fill="#6a4020" stroke="#3f2410" stroke-width="4"/>
    <circle cx="-18" cy="24" r="7" fill="#7a2a5a"/><circle cx="2" cy="26" r="7" fill="#7a2a5a"/><circle cx="20" cy="22" r="7" fill="#7a2a5a"/>`,
  fontaine: `
    <ellipse cx="0" cy="50" rx="58" ry="10" fill="#000" opacity=".22"/>
    <ellipse cx="0" cy="26" rx="56" ry="22" fill="#c9b8a0" stroke="#4a4038" stroke-width="5"/>
    <ellipse cx="0" cy="22" rx="42" ry="13" fill="#5aaee0"/>
    <path d="M-10 22 V-34 H10 V22" fill="#c9b8a0" stroke="#4a4038" stroke-width="5"/>
    <path d="M0 -34 C -24 -40, -34 -20, -30 4 M0 -34 C 24 -40, 34 -20, 30 4" stroke="#bfe6ff" stroke-width="7" fill="none" stroke-linecap="round"/>
    <circle cx="0" cy="-40" r="10" fill="#c9b8a0" stroke="#4a4038" stroke-width="5"/>`,
  lavoir: `
    <ellipse cx="0" cy="52" rx="60" ry="9" fill="#000" opacity=".22"/>
    <path d="M-54 50 V-4 M54 50 V-4" stroke="#5a3a1c" stroke-width="9"/>
    <path d="M-66 -2 L0 -48 L66 -2 Z" fill="#c4553f" stroke="#3a2412" stroke-width="5" stroke-linejoin="round"/>
    <path d="M-44 -10 H44 M-24 -26 H24" stroke="#8a2f20" stroke-width="4"/>
    <rect x="-48" y="18" width="96" height="30" rx="4" fill="#5aaee0" stroke="#4a4038" stroke-width="5"/>
    <path d="M-36 30 q 12 -8 24 0 t 24 0 t 24 0" stroke="#d8f0ff" stroke-width="4" fill="none"/>`,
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
const defs = (style) => `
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
  <pattern id="rocheSombre" width="60" height="60" patternUnits="userSpaceOnUse">
    <path d="M6 18 l14 -8 l12 6 M34 44 l12 -6 l10 8 M40 14 l8 4" stroke="#47413c" stroke-width="4" fill="none" stroke-linecap="round"/></pattern>
  <pattern id="planches" width="80" height="34" patternUnits="userSpaceOnUse">
    <path d="M0 33 h80 M30 0 v34" stroke="#56406a" stroke-width="3"/></pattern>
  <pattern id="croix" width="70" height="70" patternUnits="userSpaceOnUse">
    <path d="M18 10 v20 M11 17 h14 M52 42 v20 M45 49 h14" stroke="#626b5b" stroke-width="4" stroke-linecap="round"/></pattern>
  <pattern id="racines" width="70" height="60" patternUnits="userSpaceOnUse">
    <path d="M6 44 q 10 -16 22 -4 t 22 -2 M38 18 q 8 -10 18 -2" stroke="#2f4a33" stroke-width="4" fill="none" stroke-linecap="round"/></pattern>
  <pattern id="galets" width="48" height="48" patternUnits="userSpaceOnUse">
    <ellipse cx="12" cy="12" rx="5" ry="3.5" fill="#a89c78"/><ellipse cx="34" cy="32" rx="4" ry="3" fill="#a89c78"/></pattern>
  <pattern id="sapins" width="60" height="60" patternUnits="userSpaceOnUse">
    <path d="M14 8 l8 14 h-16 z M44 36 l8 14 h-16 z" fill="#24552d"/></pattern>
  <pattern id="gres" width="60" height="40" patternUnits="userSpaceOnUse">
    <path d="M0 20 h60 M0 40 h60 M20 0 v20 M50 20 v20" stroke="#9a5f53" stroke-width="3"/></pattern>
  <pattern id="vignes" width="50" height="50" patternUnits="userSpaceOnUse">
    <path d="M0 12 h50 M0 37 h50" stroke="#6f8a34" stroke-width="5" stroke-dasharray="8 6"/></pattern>
  <pattern id="choux" width="54" height="54" patternUnits="userSpaceOnUse">
    <circle cx="13" cy="13" r="8" fill="#8fb862"/><circle cx="40" cy="40" r="8" fill="#8fb862"/></pattern>
  <pattern id="vagues" width="120" height="60" patternUnits="userSpaceOnUse">
    <path d="M10 30 q 15 -12 30 0 t 30 0" stroke="${style.vagues}" stroke-width="4" fill="none" stroke-linecap="round"/></pattern>`;


// ── Terrain (décor du fond) ─────────────────────────────────────

// Décor complet sans pion : mer, île, zones, obstacles, repères, étiquettes,
// coordonnées et boussole. Sert à produire le fond PNG
// (jeux/outils/tresor/genererFond.mjs).
export function terrainSvg(ile) {
  const carte = carteIle(ile);
  const style = STYLES[carte.id];
  const zoneDe = (c, r) => carte.zonesGrille[r][c];
  const p = [];
  p.push(`<rect width="${S}" height="${S}" fill="${style.mer}"/><rect width="${S}" height="${S}" fill="url(#vagues)"/>`);
  // Côte : écume puis sable
  p.push(`<rect x="${X0 - 22}" y="${Y0 - 22}" width="${6 * C + 44}" height="${6 * C + 44}" rx="54" fill="${style.ecume}" opacity=".7"/>`);
  p.push(`<rect x="${X0 - 12}" y="${Y0 - 12}" width="${6 * C + 24}" height="${6 * C + 24}" rx="40" fill="${style.cote}"/>`);
  p.push(`<clipPath id="ile"><rect x="${X0}" y="${Y0}" width="${6 * C}" height="${6 * C}" rx="30"/></clipPath><g clip-path="url(#ile)">`);
  for (let r = 0; r < TAILLE; r++)
    for (let c = 0; c < TAILLE; c++) {
      const z = style.zones[zoneDe(c, r)];
      p.push(`<rect x="${cx(c)}" y="${cy(r)}" width="${C}" height="${C}" fill="${z.fond}"/>`);
      p.push(`<rect x="${cx(c)}" y="${cy(r)}" width="${C}" height="${C}" fill="url(#${z.motif})"/>`);
    }
  // Obstacles : case assombrie
  for (const n of Object.keys(carte.obstacles)) {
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
  for (const [n, nom] of Object.entries(carte.obstacles)) icone(n, nom);
  for (const [n, nom] of Object.entries(carte.reperes)) icone(n, nom);

  for (const [k, [ex, ey]] of Object.entries(style.etiquettes)) {
    p.push(
      `<text x="${X0 + ex * C}" y="${Y0 + ey * C}" text-anchor="middle" font-size="48" fill="#fff" stroke="#2a1606" stroke-width="10" paint-order="stroke" stroke-linejoin="round" letter-spacing="2">${carte.zones[k].nom.toUpperCase()}</text>`,
    );
  }
  for (let i = 0; i < TAILLE; i++) {
    const txt = (x, y, t) =>
      `<text x="${x}" y="${y}" text-anchor="middle" font-size="56" fill="#fff" stroke="${style.coord}" stroke-width="10" paint-order="stroke">${t}</text>`;
    p.push(txt(X0 + i * C + C / 2, 76, COLS[i]));
    p.push(txt(52, Y0 + i * C + C / 2 + 20, i + 1));
  }
  p.push(`<g transform="translate(1150 52)"><path d="M0 -34 L12 4 L0 -4 L-12 4 Z" fill="#fff" stroke="${style.coord}" stroke-width="4" stroke-linejoin="round"/>
    <text x="0" y="48" text-anchor="middle" font-size="48" fill="#fff" stroke="${style.coord}" stroke-width="10" paint-order="stroke">N</text></g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" font-family="${FONT_FAMILY}" font-weight="700"><defs>${defs(style)}</defs>${p.join("")}</svg>`;
}

// ── Pions dans l'URL (sans état) ────────────────────────────────

// `pions` : case de chaque pirate (index 0..35) ou null, dans l'ordre de
// PIRATES. 6 caractères : case en base 36, « - » sans pion (jamais une
// lettre : la base 36 les prend toutes, « x » est la case 33, D6).
export const encodePions = (pions) => PIRATES.map((_, p) => (estCase(pions?.[p]) ? pions[p].toString(36) : "-")).join("");

// Décode et valide pour l'île (null si invalide : longueur, case inconnue ou obstacle)
export function decodePions(param, ile) {
  const { estCreusable } = carteIle(ile);
  const s = String(param ?? "");
  if (!/^[0-9a-z-]+$/.test(s) || s.length !== NB_PIRATES) return null;
  const pions = [...s].map((ch) => (ch === "-" ? null : parseInt(ch, 36)));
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

function pionSvg({ couleur, cle }, x, y, grand) {
  const r = grand ? 52 : 38;
  return `<circle cx="${x}" cy="${y + 6}" r="${r}" fill="#000" opacity=".3"/>
    <circle cx="${x}" cy="${y}" r="${r}" fill="${couleur}" stroke="#1b1206" stroke-width="6"/>
    <text x="${x}" y="${y + (grand ? 20 : 17)}" text-anchor="middle" font-size="${grand ? 56 : 48}" fill="#fff" stroke="#1b1206" stroke-width="8" paint-order="stroke">${cle}</text>`;
}

// `ile` : lettres de l'équipage du lieu sur les pions et les coffres
export function calquePions(pions, ile) {
  const { pirates } = carteIle(ile);
  const parCase = new Map();
  PIRATES.forEach((_, p) => {
    const c = pions?.[p];
    if (estCase(c)) parCase.set(c, [...(parCase.get(c) ?? []), p]);
  });
  let out = "";
  for (const [c, liste] of parCase) {
    const x0 = cx(col(c)) + C / 2;
    const y0 = cy(ligne(c)) + C / 2;
    const pos = positionsDansCase(liste.length);
    liste.forEach((p, k) => (out += pionSvg(pirates[p], x0 + pos[k][0], y0 + pos[k][1], liste.length === 1)));
  }
  return out;
}

// Coffres de la solution, celui de Kévina auréolé
export function calqueCoffres(solution, ile) {
  const { pirates } = carteIle(ile);
  return solution
    .map((c, p) => `<g transform="translate(${cx(col(c)) + C / 2} ${cy(ligne(c)) + C / 2 + 18})">${coffre(pirates[p].couleur, pirates[p].cle, p === K)}</g>`)
    .join("");
}

// Fond (PNG en base64) et calque par-dessus
export const cadre = (fond, calque = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" font-family="${FONT_FAMILY}" font-weight="700">
  <image href="data:image/png;base64,${fond}" x="0" y="0" width="${S}" height="${S}"/>${calque}</svg>`;

// ── Rendu ─────────────────────────────────────────────────────────

const fondsCache = new Map();
async function fondBase64(ile) {
  const id = carteIle(ile).id;
  if (!fondsCache.has(id)) fondsCache.set(id, (await readBlobAsset(FONDS[id])).toString("base64"));
  return fondsCache.get(id);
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

export async function getCarteImage(ile) {
  return rendreJpeg(cadre(await fondBase64(ile)));
}

export async function getPionsImage(pions, ile) {
  return rendreJpeg(cadre(await fondBase64(ile), calquePions(pions, ile)));
}

export async function getRevelationImage(solution, ile) {
  return rendreJpeg(cadre(await fondBase64(ile), calqueCoffres(solution, ile)));
}

// Illustration de l'île, repli sur celle de l'île par défaut si elle manque
// sur Blob (annonce jamais sans image)
export async function getIllustrationImage(ile) {
  const id = carteIle(ile).id;
  const buffer = await readBlobAsset(ILLUSTRATIONS[id]).catch((err) => {
    if (id === carteIle().id) throw err;
    console.warn(`[Trésor] Illustration de ${id} absente, repli : ${err.message}`);
    return readBlobAsset(ILLUSTRATIONS[carteIle().id]);
  });
  return { buffer, mimeType: "image/webp" };
}
