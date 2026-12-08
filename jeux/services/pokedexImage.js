// ============================================================
// pokedexImage.js — Images du Pokédex, style sombre :
// - cartes : 1 à MAX_CARTES Pokémon (capture, Transformer, échange,
//   marché du jour), liseré de la couleur de leur rareté, « Nouveau ! » ou grisé
//   pour un double (600 px de large) ;
// - Poké Balls : les 3 balles numérotées de la Chance (dessin SVG, aucune
//   image lue) ;
// - vitrine (/pokemon) : les 5 Pokémon les plus rares du joueur en cartes,
//   puis ses badges en médaillons dessinés en SVG (600 px de large) ;
// - collection : grille des 150 Pokémon (possédés en couleur, manquants
//   en silhouette) et Mew, en paysage (15 × 10, 1 000 px). Deux planches pré-rendues (couleur et
//   silhouettes, jeux/outils/pokedex/genererCatalogue.mjs) : la planche
//   couleur n'est visible que dans les cases possédées (clipPath), soit
//   deux images à décoder au lieu de 150.
// Rendu sans état depuis le paramètre `d` de l'URL. Images lues dans
// Vercel Blob : artworks de `jeux-visuels/intrus/images/` (partagés avec
// L'Intrus du Pokédex), planches `pokedex/…`. SVG rastérisé par @resvg/resvg-js (police
// embarquée). Lisibilité mobile : aucun texte de moins de 24 px.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import { readBlobAsset, readGameFontPaths } from "@clash/commun/blobAssets.js";
import { texteAffichable, tronquer } from "@clash/commun/texteImage.js";
import { INFO_RARETE, RARETES, PLANCHE, NB_POKEMON, NB_A_COLLECTIONNER, ID_SPECIAL, BADGES, decoderBits, decoderDoubles } from "./pokedexRules.js";

const FONT_FAMILY = "Inter";
const W = 600;
const FOND = "#15131f";
const CASE = "#1f1c2e";
const BORD = "#3a3655";
const BLANC = "#ffffff";
const GRIS_TEXTE = "#a9adc6";
const ROSE = "#f472b6";

const echapper = (texte) =>
  texteAffichable(texte).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function texte(x, y, contenu, { taille = 24, couleur = BLANC, ancre = "middle" } = {}) {
  return `<text x="${x}" y="${y}" text-anchor="${ancre}" font-size="${taille}" fill="${couleur}">${echapper(contenu)}</text>`;
}

const dataUrl = (buffer) => `data:image/png;base64,${Buffer.from(buffer).toString("base64")}`;
// Artworks (220 px) : banque partagée avec L'Intrus du Pokédex
const lireGrand = async (id) => dataUrl(await readBlobAsset(`jeux-visuels/intrus/images/${id}.png`));

// ── Encodage (URL sans état) ──────────────────────────────────────

// Cartes : [{ id, etat }] ; etat : "nouveau", "double" ou "neutre"
const ETATS = { nouveau: "n", double: "d", neutre: "x" };
const ETATS_INV = Object.fromEntries(Object.entries(ETATS).map(([k, v]) => [v, k]));

// Au plus 3 lignes de 3 : couvre la plus grosse capture possible (base,
// série et bonus collectif cumulés, vérifié par pokedexRules.test.js)
export const MAX_CARTES = 9;

export const encodeCartes = (cartes) => cartes.map((c) => `${c.id}${ETATS[c.etat] ?? "x"}`).join("-");

export function decodeCartes(param) {
  const morceaux = String(param ?? "").split("-");
  if (!morceaux.length || morceaux.length > MAX_CARTES) return null;
  const cartes = [];
  for (const m of morceaux) {
    const r = /^(\d{1,3})([ndx])$/.exec(m);
    if (!r || Number(r[1]) < 1 || Number(r[1]) > NB_POKEMON) return null;
    cartes.push({ id: Number(r[1]), etat: ETATS_INV[r[2]] });
  }
  return cartes;
}

// Vitrine : n° des cartes (1 à 5) puis badges, une lettre par badge
// (rang dans BADGES) : `150-144-6.abe`
const LETTRES_BADGES = "abcdefghijklmnopqrstuvwxyz".slice(0, BADGES.length);

export const encodeVitrine = ({ ids, badges }) =>
  `${ids.join("-")}.${badges.map((badge) => LETTRES_BADGES[BADGES.indexOf(badge)] ?? "").join("")}`;

export function decodeVitrine(param) {
  const r = new RegExp(`^(\\d{1,3}(?:-\\d{1,3}){0,4})\\.([${LETTRES_BADGES}]*)$`).exec(String(param ?? ""));
  if (!r) return null;
  const ids = r[1].split("-").map(Number);
  if (ids.some((id) => id < 1 || id > NB_POKEMON)) return null;
  const badges = BADGES.filter((_, i) => r[2].includes(LETTRES_BADGES[i]));
  return { ids, badges };
}

// Collection : possédés (encoderBits), doubles (encoderDoubles) et pseudo
export const encodeCollection = ({ bits, doubles, nom }) =>
  Buffer.from(JSON.stringify({ b: bits, d: doubles, n: String(nom ?? "").slice(0, 40) })).toString("base64url");

export function decodeCollection(param) {
  try {
    const c = JSON.parse(Buffer.from(String(param ?? ""), "base64url").toString("utf-8"));
    const possedes = decoderBits(c.b);
    if (!possedes) return null;
    const doubles = decoderDoubles(c.d) ?? possedes.map(() => 0);
    return { possedes, doubles, nom: typeof c.n === "string" ? c.n : "" };
  } catch {
    return null;
  }
}

// ── Cartes ────────────────────────────────────────────────────────

const CARTE_W = 176;
const CARTE_H = 228;
const ART = 150;
const PAR_LIGNE = 3;
const GAP = 16;

// Nom de Pokémon (24 px). ♀ et ♂ (Nidoran) n'existent dans aucune police
// embarquée : symbole dessiné à droite du nom.
function texteNom(cx, y, nom, couleur) {
  const r = /^(.*)([♀♂])$/u.exec(nom);
  if (!r) return texte(cx, y, tronquer(nom, 11), { taille: 24, couleur });
  const sx = cx + 26;
  const trait = `stroke="${couleur}" stroke-width="3.2" stroke-linecap="round" fill="none"`;
  const symbole =
    r[2] === "♀"
      ? `<circle cx="${sx + 8}" cy="${y - 15}" r="6.5" ${trait}/><path d="M${sx + 8} ${y - 8.5}V${y + 1}M${sx + 3.5} ${y - 3}H${sx + 12.5}" ${trait}/>`
      : `<circle cx="${sx + 7}" cy="${y - 7}" r="6.5" ${trait}/><path d="M${sx + 11.6} ${y - 11.6}L${sx + 17} ${y - 17}M${sx + 11} ${y - 17}H${sx + 17}V${y - 11}" ${trait}/>`;
  return texte(cx + 22, y, r[1], { taille: 24, couleur, ancre: "end" }) + symbole;
}

// Cartes dessinées à partir de `y0` : { s, bas } (bas de la dernière ligne,
// écart compris)
function dessinerCartes(cartes, y0) {
  const lignes = Math.ceil(cartes.length / PAR_LIGNE);
  let s = "";
  cartes.forEach((c, i) => {
    const ligne = Math.floor(i / PAR_LIGNE);
    const dansLigne = Math.min(PAR_LIGNE, cartes.length - ligne * PAR_LIGNE);
    const largeurLigne = dansLigne * CARTE_W + (dansLigne - 1) * GAP;
    const x = (W - largeurLigne) / 2 + (i % PAR_LIGNE) * (CARTE_W + GAP);
    const y = y0 + ligne * (CARTE_H + GAP);
    const couleur = INFO_RARETE[c.rarete]?.couleur ?? BORD;
    const double = c.etat === "double";
    s += `<rect x="${x}" y="${y}" width="${CARTE_W}" height="${CARTE_H}" rx="16" fill="${CASE}" stroke="${double ? BORD : couleur}" stroke-width="${double ? 2 : 4}"/>`;
    s += `<image x="${x + (CARTE_W - ART) / 2}" y="${y + 12}" width="${ART}" height="${ART}" href="${c.dataUrl}"${double ? ` opacity="0.4"` : ""}/>`;
    s += texteNom(x + CARTE_W / 2, y + CARTE_H - 26, c.nom, double ? GRIS_TEXTE : BLANC);
    if (c.etat === "nouveau") {
      s += `<rect x="${x + 8}" y="${y + 8}" width="122" height="34" rx="17" fill="${couleur}"/>`;
      s += texte(x + 69, y + 33, "Nouveau", { taille: 24, couleur: FOND });
    }
  });
  return { s, bas: y0 + lignes * (CARTE_H + GAP) };
}

// `cartes` : [{ id, etat, nom, rarete, dataUrl }]
export function buildCartesSvg(cartes) {
  const { s, bas } = dessinerCartes(cartes, 24);
  return cadre(bas + 8, s);
}

// ── Vitrine ───────────────────────────────────────────────────────

// Médaillons : 4 par ligne (150 px), anneau de couleur, symbole au
// centre, libellé sur deux lignes de 24 px
const BADGE_COL = 150;
const BADGE_R = 46;
const BADGE_H = 2 * BADGE_R + 84;
const METAUX = { 50: "#d08b4f", 100: "#cfd6e4", 140: "#fbbf24" };

function infoBadge(badge) {
  if (badge === "premier_legendaire") return { couleur: INFO_RARETE.legendaire.couleur, symbole: "etoile", lignes: ["Premier", "légendaire"] };
  const palier = /^palier_(\d+)$/.exec(badge);
  if (palier) return { couleur: METAUX[palier[1]] ?? BLANC, symbole: palier[1], lignes: ["Pokémon", "collectés"] };
  const r = badge.replace(/^complet_/, "");
  return { couleur: INFO_RARETE[r].couleur, symbole: "pokeball", lignes: ["Tous les", INFO_RARETE[r].pluriel] };
}

function etoile(cx, cy, r, couleur) {
  const points = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.45 : r;
    return `${(cx + d * Math.cos(a)).toFixed(1)},${(cy + d * Math.sin(a)).toFixed(1)}`;
  });
  return `<polygon points="${points.join(" ")}" fill="${couleur}" stroke="#111" stroke-width="3" stroke-linejoin="round"/>`;
}

function medaillon(cx, y, badge) {
  const { couleur, symbole, lignes } = infoBadge(badge);
  const cy = y + BADGE_R + 4;
  let s = `<circle cx="${cx}" cy="${cy}" r="${BADGE_R}" fill="${CASE}" stroke="${couleur}" stroke-width="6"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="${BADGE_R - 10}" fill="${couleur}" fill-opacity="0.22"/>`;
  if (symbole === "etoile") s += etoile(cx, cy, 30, couleur);
  else if (symbole === "pokeball") s += pokeball(cx, cy, 28, couleur);
  else s += texte(cx, cy + 12, symbole, { taille: symbole.length > 2 ? 32 : 36, couleur });
  s += texte(cx, cy + BADGE_R + 36, lignes[0], { taille: 24 });
  s += texte(cx, cy + BADGE_R + 64, lignes[1], { taille: 24, couleur: GRIS_TEXTE });
  return s;
}

// `cartes` : comme buildCartesSvg ; `badges` : badges obtenus (BADGES)
export function buildVitrineSvg({ cartes, badges = [] }) {
  let { s, bas } = dessinerCartes(cartes, 24);
  if (badges.length) {
    s += `<line x1="40" y1="${bas + 8}" x2="${W - 40}" y2="${bas + 8}" stroke="${BORD}" stroke-width="2"/>`;
    s += texte(W / 2, bas + 56, "Badges", { taille: 32, couleur: GRIS_TEXTE });
    const y0 = bas + 80;
    badges.forEach((badge, i) => {
      const ligne = Math.floor(i / 4);
      const dansLigne = Math.min(4, badges.length - ligne * 4);
      const cx = (W - dansLigne * BADGE_COL) / 2 + (i % 4) * BADGE_COL + BADGE_COL / 2;
      s += medaillon(cx, y0 + ligne * BADGE_H, badge);
    });
    bas = y0 + Math.ceil(badges.length / 4) * BADGE_H;
  }
  return cadre(bas + 8, s);
}

// ── Collection ────────────────────────────────────────────────────

// Format paysage, 15 colonnes × 10 lignes : 1 000 px de large, donc aucun
// texte sous 40 px (24 px sur 600 px de large, lisible sur mobile)
const MARGE_C = 20;
const ENTETE = 200;
const MEW = 164;
export const LARGEUR_COLLECTION = PLANCHE.colonnes * PLANCHE.cellule + 2 * MARGE_C;

// `possedes` : 151 booléens ; `doubles` : 151 nombres ; `raretes` :
// rareté par n° ; images : data URL. « +N » en bas à droite, sans fond : N doubles.
export function buildCollectionSvg({ possedes, doubles = [], nom, raretes, planche, silhouettes, mew }) {
  const { colonnes, cellule } = PLANCHE;
  const L = LARGEUR_COLLECTION;
  const lignes = Math.ceil(NB_A_COLLECTIONNER / colonnes);
  const x0 = MARGE_C;
  const y0 = ENTETE;
  const H = y0 + lignes * cellule + MARGE_C;
  const total = possedes.slice(0, NB_A_COLLECTIONNER).filter(Boolean).length;
  const aMew = possedes[ID_SPECIAL - 1];

  let s = texte(28, 76, "Pokédex", { taille: 64, ancre: "start" });
  s += texte(28, 130, `${tronquer(nom || "Collectionneur", 22)} · ${total}/${NB_A_COLLECTIONNER}`, { taille: 44, couleur: total === NB_A_COLLECTIONNER ? ROSE : GRIS_TEXTE, ancre: "start" });
  // Raretés : pastille de couleur et compte
  RARETES.forEach((r, i) => {
    const ids = Object.keys(raretes).filter((id) => raretes[id] === r).map(Number);
    const a = ids.filter((id) => possedes[id - 1]).length;
    const x = 28 + i * 190;
    s += `<circle cx="${x + 16}" cy="${170}" r="16" fill="${INFO_RARETE[r].couleur}"/>`;
    s += texte(x + 42, 184, `${a}/${ids.length}`, { taille: 40, couleur: BLANC, ancre: "start" });
  });
  // Mew : en couleur une fois offert, en silhouette sinon
  const mx = L - MARGE_C - MEW;
  s += `<rect x="${mx}" y="${16}" width="${MEW}" height="${MEW}" rx="22" fill="${aMew ? "#3b1d33" : CASE}" stroke="${aMew ? ROSE : BORD}" stroke-width="4"/>`;
  s += `<image x="${mx + 12}" y="${28}" width="${MEW - 24}" height="${MEW - 24}" href="${mew}"${aMew ? "" : ` filter="url(#silhouette)"`}/>`;

  // Fond des cases : teinte de la rareté si possédé
  let fonds = "";
  let clips = "";
  for (let id = 1; id <= NB_A_COLLECTIONNER; id++) {
    const x = x0 + ((id - 1) % colonnes) * cellule;
    const y = y0 + Math.floor((id - 1) / colonnes) * cellule;
    const a = possedes[id - 1];
    fonds += `<rect x="${x + 2}" y="${y + 2}" width="${cellule - 4}" height="${cellule - 4}" rx="10" fill="${a ? INFO_RARETE[raretes[id]]?.couleur ?? CASE : CASE}"${a ? ` fill-opacity="0.3"` : ""}/>`;
    if (a) clips += `<rect x="${x}" y="${y}" width="${cellule}" height="${cellule}"/>`;
  }
  const largeur = colonnes * cellule;
  const hauteur = lignes * cellule;
  s += fonds;
  s += `<image x="${x0}" y="${y0}" width="${largeur}" height="${hauteur}" href="${silhouettes}"/>`;
  if (clips) {
    s += `<clipPath id="possedes">${clips}</clipPath>`;
    s += `<image x="${x0}" y="${y0}" width="${largeur}" height="${hauteur}" href="${planche}" clip-path="url(#possedes)"/>`;
  }
  for (let id = 1; id <= NB_A_COLLECTIONNER; id++) {
    const n = doubles[id - 1];
    if (!n) continue;
    const x = x0 + ((id - 1) % colonnes) * cellule;
    const y = y0 + Math.floor((id - 1) / colonnes) * cellule;
    // Sans fond : texte blanc cerné de noir (lisible sur toute case)
    s += `<text x="${x + cellule - 3}" y="${y + cellule - 4}" text-anchor="end" font-size="30" fill="${BLANC}" stroke="#000000" stroke-width="6" stroke-linejoin="round" paint-order="stroke">+${n}</text>`;
  }
  const defs = `<defs><filter id="silhouette" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0.30  0 0 0 0 0.28  0 0 0 0 0.40  0 0 0 1 0"/></filter></defs>`;
  return cadre(H, defs + s, L);
}

// ── Poké Balls de la Chance ───────────────────────────────────────

const POKEBALL_R = 70;

// Traits proportionnels au rayon (identiques à r = 70) ; `haut` : couleur
// de la moitié haute (rouge, ou couleur de rareté pour un badge)
function pokeball(cx, cy, r = POKEBALL_R, haut = "#e3350d") {
  const k = r / POKEBALL_R;
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f4f4f4" stroke="#111" stroke-width="${8 * k}"/>
  <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy} Z" fill="${haut}" stroke="#111" stroke-width="${8 * k}"/>
  <line x1="${cx - r}" y1="${cy}" x2="${cx + r}" y2="${cy}" stroke="#111" stroke-width="${12 * k}"/>
  <circle cx="${cx}" cy="${cy}" r="${r * 0.3}" fill="#f4f4f4" stroke="#111" stroke-width="${10 * k}"/>
  <circle cx="${cx}" cy="${cy}" r="${r * 0.14}" fill="#f4f4f4" stroke="#111" stroke-width="${4 * k}"/>`;
}

// `nb` balles numérotées de 1 à `nb`, réparties sur la largeur
export function buildPokeballsSvg(nb = 3) {
  const cy = 30 + POKEBALL_R;
  const H = cy + POKEBALL_R + 80;
  const balles = Array.from({ length: nb }, (_, i) => {
    const cx = Math.round((W * (2 * i + 1)) / (2 * nb));
    return pokeball(cx, cy) + texte(cx, cy + POKEBALL_R + 60, String(i + 1), { taille: 44 });
  });
  return cadre(H, balles.join("\n"));
}

export const getPokeballsImage = (nb = 3) => rendre(buildPokeballsSvg(nb));

// ── Rendu ─────────────────────────────────────────────────────────

function cadre(H, contenu, L = W) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${H}" viewBox="0 0 ${L} ${H}" font-family="${FONT_FAMILY}" font-weight="700">
  <rect width="${L}" height="${H}" fill="${FOND}"/>
  ${contenu}
</svg>`;
}

async function rendre(svg, L = W) {
  const fontPaths = await readGameFontPaths();
  const rendu = new Resvg(svg, {
    fitTo: { mode: "width", value: L },
    font: { fontFiles: fontPaths, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  }).render();
  return { buffer: rendu.asPng(), mimeType: "image/png" };
}

// `index` : catalogue indexé (pokedexRules.indexer)
export async function getCartesImage(cartes, index) {
  const pleines = await Promise.all(
    cartes.map(async (c) => ({ ...c, nom: index.nom(c.id), rarete: index.rarete(c.id), dataUrl: await lireGrand(c.id) })),
  );
  return rendre(buildCartesSvg(pleines));
}

export async function getVitrineImage({ ids, badges }, index) {
  const cartes = await Promise.all(
    ids.map(async (id) => ({ id, etat: "neutre", nom: index.nom(id), rarete: index.rarete(id), dataUrl: await lireGrand(id) })),
  );
  return rendre(buildVitrineSvg({ cartes, badges }));
}

export async function getCollectionImage({ possedes, doubles, nom }, index) {
  const [planche, silhouettes, mew] = await Promise.all([
    readBlobAsset("pokedex/planche.png").then(dataUrl),
    readBlobAsset("pokedex/planche-silhouettes.png").then(dataUrl),
    lireGrand(ID_SPECIAL),
  ]);
  const raretes = Object.fromEntries([...index.parId.values()].map((p) => [p.id, p.rarete]));
  return rendre(buildCollectionSvg({ possedes, doubles, nom, raretes, planche, silhouettes, mew }), LARGEUR_COLLECTION);
}
