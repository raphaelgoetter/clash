// ============================================================
// cachecacheImage.js — Plateau public de Cache-cache (dessiné en 900 × 600,
// rendu en PNG de 600 px de large pour alléger le fichier) :
// une toile où chaque nombre proposé laisse une tache de peinture (couleur,
// taille et forme fixées par le nombre, sans aucun indice). Les nombres sont
// rangés le long d'une courbe de Hilbert généralisée : deux nombres proches
// restent proches sur la toile, les essais qui se rapprochent de la cachette
// forment donc un amas. L'URL ne porte que la manche et le nombre d'essais
// (cache) : les nombres sont lus dans Redis au rendu (`donneesPlateau`),
// jamais exposés.
// Image de victoire (« Coucou ! »), qui remplace le plateau du message de la
// manche une fois Kévina trouvée : illustration de
// Kévina tenant une pancarte vierge (Blob), sur laquelle s'écrit le nombre
// trouvé, avec le pseudo et les compteurs dans la bande du bas.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import jpeg from "jpeg-js";
import { readBlobAsset, readGameFontPaths } from "@clash/commun/blobAssets.js";
import { tronquer } from "@clash/commun/texteImage.js";
import { PLAGE_MAX, milliers, donneesPlateau } from "./cachecache.js";

const FONT_FAMILY = "Inter";
const W = 900;
const H = 600;
const FOND = "#161b33";
const TOILE = "#1d2342";
const OR = "#f5c542";
const BLANC = "#ffffff";
const GRIS = "#aab2d6";
const POINT = "#4a5488";
const PLAGES = [1000, 10000];
// Largeur du PNG du plateau : 600 px suffisent à l'affichage Discord
const LARGEUR_PLATEAU = 600;

// Toile : rectangle de la zone peinte ; les centres des taches restent à
// MARGE du bord, les débordements sont rognés (clipPath).
const TOILE_X = 34;
const TOILE_Y = 176;
const TOILE_L = 555;
const TOILE_H = 352;
const MARGE = 26;
const COULEURS_TACHES = ["#ff5fa2", "#4dd8ff", "#9cff57", "#ff9f40", "#b77bff", "#3ee6b0"];

// ── Courbe de Hilbert généralisée (« gilbert », rectangle quelconque) ──

function* gilbert(x, y, ax, ay, bx, by) {
  const w = Math.abs(ax + ay);
  const h = Math.abs(bx + by);
  const [dax, day, dbx, dby] = [Math.sign(ax), Math.sign(ay), Math.sign(bx), Math.sign(by)];
  if (h === 1) {
    for (let i = 0; i < w; i++, x += dax, y += day) yield [x, y];
    return;
  }
  if (w === 1) {
    for (let i = 0; i < h; i++, x += dbx, y += dby) yield [x, y];
    return;
  }
  let [ax2, ay2, bx2, by2] = [Math.floor(ax / 2), Math.floor(ay / 2), Math.floor(bx / 2), Math.floor(by / 2)];
  const w2 = Math.abs(ax2 + ay2);
  const h2 = Math.abs(bx2 + by2);
  if (2 * w > 3 * h) {
    if (w2 % 2 && w > 2) [ax2, ay2] = [ax2 + dax, ay2 + day];
    yield* gilbert(x, y, ax2, ay2, bx, by);
    yield* gilbert(x + ax2, y + ay2, ax - ax2, ay - ay2, bx, by);
  } else {
    if (h2 % 2 && h > 2) [bx2, by2] = [bx2 + dbx, by2 + dby];
    yield* gilbert(x, y, bx2, by2, ax2, ay2);
    yield* gilbert(x + bx2, y + by2, ax, ay, bx - bx2, by - by2);
    yield* gilbert(x + (ax - dax) + (bx2 - dbx), y + (ay - day) + (by2 - dby), -bx2, -by2, -(ax - ax2), -(ay - ay2));
  }
}

// 80 × 50 cases parcourues par la courbe
const CASES_X = 80;
const CASES_Y = 50;
const CASES = [...gilbert(0, 0, CASES_X, 0, 0, CASES_Y)];

/** Position (px) d'un nombre sur la toile, d'après sa place sur la courbe. */
export function positionNombre(n, plage = PLAGE_MAX) {
  const [c, l] = CASES[Math.min(CASES.length - 1, Math.floor(((n - 1) * CASES.length) / plage))];
  const x0 = TOILE_X + MARGE;
  const y0 = TOILE_Y + MARGE;
  return {
    x: x0 + ((c + 0.5) * (TOILE_L - 2 * MARGE)) / CASES_X,
    y: y0 + ((l + 0.5) * (TOILE_H - 2 * MARGE)) / CASES_Y,
  };
}

// ── Taches ─────────────────────────────────────────────────────────

// Pseudo-aléatoire déterministe : un nombre donne toujours la même tache
function alea(graine) {
  let s = graine >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

const f = (v) => v.toFixed(1);

/** Tache de peinture d'un nombre (SVG, opaque : PNG plus léger) : goutte irrégulière, gouttelettes, parfois une coulure. */
export function tache(n, { x, y }) {
  const r = alea(n * 7919 + 17);
  const couleur = COULEURS_TACHES[Math.floor(r() * COULEURS_TACHES.length)];
  const rayon = 13.5 + r() * 16.5;
  const nb = 9 + Math.floor(r() * 5);
  const pts = Array.from({ length: nb }, (_, i) => {
    const a = (i / nb) * 2 * Math.PI;
    const rr = rayon * (0.7 + r() * 0.55);
    return [x + rr * Math.cos(a), y + rr * Math.sin(a)];
  });
  // Contour lissé : courbes passant par les milieux des côtés
  const milieu = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const depart = milieu(pts[nb - 1], pts[0]);
  let d = `M${f(depart[0])},${f(depart[1])}`;
  for (let i = 0; i < nb; i++) {
    const [p, m] = [pts[i], milieu(pts[i], pts[(i + 1) % nb])];
    d += ` Q${f(p[0])},${f(p[1])} ${f(m[0])},${f(m[1])}`;
  }
  let s = `<path d="${d} Z"/>`;
  const gouttes = 2 + Math.floor(r() * 4);
  for (let i = 0; i < gouttes; i++) {
    const a = r() * 2 * Math.PI;
    const dist = rayon * (1.25 + r() * 0.9);
    s += `<circle cx="${f(x + dist * Math.cos(a))}" cy="${f(y + dist * Math.sin(a))}" r="${f(rayon * (0.12 + r() * 0.2))}"/>`;
  }
  if (r() < 0.35) s += `<ellipse cx="${f(x)}" cy="${f(y + rayon * 1.1)}" rx="${f(rayon * 0.22)}" ry="${f(rayon * 0.6)}"/>`;
  return `<g fill="${couleur}">${s}</g>`;
}

// ── URL ────────────────────────────────────────────────────────────

const entier = (v, min, max) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/** Paramètres du plateau lus dans l'URL : { gameId, essais } ou null.
 * Sans `g` (anciennes URL), toile vide. */
export function lirePlateau(query = {}) {
  const essais = entier(query.e ?? 0, 0, 100000);
  if (essais == null) return null;
  const gameId = query.g == null ? null : String(query.g);
  if (gameId != null && !/^c\d{8}$/.test(gameId)) return null;
  return { gameId, essais };
}

/** Query string du plateau (inverse de lirePlateau). `essais` sert de clé de cache. */
export function queryPlateau({ gameId, essais }) {
  const p = new URLSearchParams();
  if (gameId) p.set("g", gameId);
  p.set("e", String(essais ?? 0));
  return p.toString();
}

// ── Rendu ──────────────────────────────────────────────────────────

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

/** SVG du plateau (pur). `nombres` : nombres distincts proposés. */
export function buildPlateauSvg({ essais = 0, nombres = [], record = null, plage = PLAGE_MAX }) {
  const xd = 770;
  const texte = (y, contenu, { taille = 32, couleur = BLANC, gras = false } = {}) =>
    `<text x="${xd}" y="${y}" text-anchor="middle" font-size="${taille}"${gras ? ' font-weight="800"' : ""} fill="${couleur}">${contenu}</text>`;
  const droite = [texte(340, String(essais), { taille: 96, couleur: OR, gras: true }), texte(388, pluriel(essais, "proposition"))];
  const ligneRecord = record
    ? `${etoile(698, 503)}<text x="720" y="514" font-size="30" fill="${GRIS}">Record : ${record}</text>`
    : "";
  // Ordre de dessin stable (le hash Redis n'a pas d'ordre)
  const taches = [...new Set(nombres)]
    .sort((a, b) => a - b)
    .map((n) => tache(n, positionNombre(n, plage)))
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT_FAMILY}">
  <defs><clipPath id="toile"><rect x="${TOILE_X}" y="${TOILE_Y}" width="${TOILE_L}" height="${TOILE_H}" rx="18"/></clipPath></defs>
  <rect width="${W}" height="${H}" fill="${FOND}"/>
  <text x="40" y="78" font-size="52" font-weight="800" fill="${BLANC}">Cache-cache</text>
  <text x="40" y="126" font-size="30" fill="${GRIS}">${milliers(plage)} cachettes, un seul nombre</text>
  <rect x="${TOILE_X}" y="${TOILE_Y}" width="${TOILE_L}" height="${TOILE_H}" rx="18" fill="${TOILE}"/>
  <g clip-path="url(#toile)">${taches}</g>
  <line x1="650" y1="190" x2="650" y2="514" stroke="${POINT}" stroke-width="2"/>
  ${droite.join("")}
  ${ligneRecord}
</svg>`;
}

/** Image PNG du plateau : données de la manche lues dans Redis. */
export async function getPlateauImage({ gameId, essais }) {
  const [fontPaths, donnees] = await Promise.all([
    readGameFontPaths(),
    gameId ? donneesPlateau(gameId) : { nombres: [], plage: PLAGE_MAX },
  ]);
  const png = new Resvg(buildPlateauSvg({ essais, ...donnees }), {
    fitTo: { mode: "width", value: LARGEUR_PLATEAU },
    font: { fontFiles: fontPaths, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  })
    .render()
    .asPng();
  return { buffer: Buffer.from(png), mimeType: "image/png" };
}

// ── Image de victoire ────────────────────────────────────────────

// Illustration 900 × 600 : `npm run assets:upload-blob -- cachecache/images`
// après remplacement (source : jeux/data/cachecache/images/).
const FOND_VICTOIRE = "cachecache/images/cachecache-trouvee.jpg";
// Pancarte de l'illustration : centre, inclinaison et largeur utile mesurés
// sur l'image (zone crème d'environ 45-515 × 130-455).
const PANCARTE = { x: 277, y: 292, angle: -4.3, largeur: 410 };
const ENCRE = "#161b33";
const ENCRE_DOUCE = "#5a6390";
const MAX_PSEUDO = 22;
const QUALITE_JPEG = 85;

const echapper = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Paramètres de l'image de victoire lus dans l'URL, ou null. */
export function lireVictoire(query = {}) {
  const nombre = entier(query.n, 1, Math.max(...PLAGES));
  const essais = entier(query.e, 1, 100000);
  if (nombre == null || essais == null) return null;
  return {
    nombre,
    essais,
    joueurs: entier(query.j, 1, 100000),
    pseudo: String(query.u ?? "").slice(0, 64),
    record: query.r === "1",
  };
}

/** Query string de l'image de victoire (inverse de lireVictoire). */
export function queryVictoire({ nombre, essais, joueurs, pseudo, record }) {
  const p = new URLSearchParams({ n: String(nombre), e: String(essais) });
  if (joueurs) p.set("j", String(joueurs));
  if (pseudo) p.set("u", pseudo);
  if (record) p.set("r", "1");
  return p.toString();
}

/** SVG de l'image de victoire (pur), sur le fond en base64. */
export function buildVictoireSvg({ nombre, essais, joueurs = null, pseudo = "", record = false }, fond = "") {
  const texteNombre = milliers(nombre);
  // Taille du nombre : la plus grande qui tient dans la pancarte (Inter Bold, ~0.62 em par caractère)
  const taille = Math.min(150, Math.floor(PANCARTE.largeur / (0.62 * texteNombre.length)));
  const nom = echapper(tronquer(pseudo || "Quelqu'un", MAX_PSEUDO));
  const compteurs = [`${essais} ${pluriel(essais, "essai")}`, joueurs ? `${joueurs} ${pluriel(joueurs, "joueur")}` : null, record ? "nouveau record !" : null]
    .filter(Boolean)
    .join(" · ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT_FAMILY}">
  <rect width="${W}" height="${H}" fill="${FOND}"/>
  ${fond ? `<image href="data:image/jpeg;base64,${fond}" x="0" y="0" width="${W}" height="${H}"/>` : ""}
  <g transform="rotate(${PANCARTE.angle} ${PANCARTE.x} ${PANCARTE.y})" text-anchor="middle">
    <text x="${PANCARTE.x}" y="${PANCARTE.y - 72}" font-size="44" font-weight="800" fill="${ENCRE_DOUCE}">Coucou !</text>
    <text x="${PANCARTE.x}" y="${PANCARTE.y + 20 + taille / 3}" font-size="${taille}" font-weight="800" fill="${ENCRE}">${texteNombre}</text>
  </g>
  <text x="40" y="535" font-size="40" fill="${BLANC}">Trouvée par <tspan fill="${OR}" font-weight="800">${nom}</tspan></text>
  <text x="40" y="582" font-size="36" fill="${GRIS}">${echapper(compteurs)}</text>
</svg>`;
}

/** Image JPEG de victoire. */
export async function getVictoireImage(victoire) {
  const [fontPaths, fond] = await Promise.all([readGameFontPaths(), readBlobAsset(FOND_VICTOIRE)]);
  const rendu = new Resvg(buildVictoireSvg(victoire, fond.toString("base64")), {
    fitTo: { mode: "width", value: W },
    font: { fontFiles: fontPaths, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  }).render();
  const buffer = Buffer.from(jpeg.encode({ data: rendu.pixels, width: rendu.width, height: rendu.height }, QUALITE_JPEG).data);
  return { buffer, mimeType: "image/jpeg" };
}
