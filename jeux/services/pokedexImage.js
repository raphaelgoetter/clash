// ============================================================
// pokedexImage.js — Images du Pokédex, style sombre :
// - cartes : 1 à MAX_CARTES Pokémon (capture, Transformer, échange,
//   marché du jour), fond papier quasi blanc, liseré de la couleur de leur rareté, « Nouveau ! » ou grisé
//   pour un double ; skin Shiny : artwork officiel Shiny, voile
//   arc-en-ciel dense, étincelles ; skin Doré : carte or dessinée en SVG (rayons, halo,
//   étincelles, double bordure) (600 px de large) ;
// - Poké Balls : les 3 balles numérotées de la Chance (dessin SVG, aucune
//   image lue) ;
// - vitrine (/pokemon) : les 5 Pokémon les plus rares du joueur en cartes,
//   puis ses badges en médaillons dessinés en SVG (600 px de large) ;
// - galerie des skins (/pokemon skins) : 10 cartes à skin par image (2
//   lignes de 5), le pseudo de leur premier détenteur dessous (1 000 px) ;
// - collection : grille des 150 Pokémon (possédés en couleur, manquants
//   en silhouette, éclat et contour pour un skin) et Mew, en paysage (15 × 10, 1 000 px). Deux planches pré-rendues (couleur et
//   silhouettes, jeux/outils/pokedex/genererCatalogue.mjs) : la planche
//   couleur n'est visible que dans les cases possédées (clipPath), soit
//   deux images à décoder au lieu de 150.
// Rendu sans état depuis le paramètre `d` de l'URL. Images lues dans
// Vercel Blob : artworks de `jeux-visuels/intrus/images/` (partagés avec
// L'Intrus du Pokédex), artworks Shiny groupés dans un seul fichier
// (`pokedex/artworks-shiny.bin`, un seul envoi Blob), planches `pokedex/…`. SVG rastérisé par @resvg/resvg-js (police
// embarquée). Lisibilité mobile : aucun texte de moins de 24 px, sauf la
// pastille « Nouveau » des cartes (22 px).
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import { readBlobAsset, readGameFontPaths } from "@clash/commun/blobAssets.js";
import { texteAffichable, tronquer } from "@clash/commun/texteImage.js";
import { INFO_RARETE, INFO_SKIN, RARETES, PLANCHE, NB_POKEMON, NB_A_COLLECTIONNER, ID_SPECIAL, BADGES, VITRINE_CARTES, GALERIE_PAR_IMAGE, decoderBits, decoderDoubles, decoderSkins, skinDuCode } from "./pokedexRules.js";

const FONT_FAMILY = "Inter";
const W = 600;
const FOND = "#15131f";
const CASE = "#1f1c2e";
const BORD = "#3a3655";
const BLANC = "#ffffff";
const GRIS_TEXTE = "#a9adc6";
const ROSE = "#f472b6";
// Cartes : fond papier quasi blanc (comme une vraie carte), nom sombre
const CARTE_FOND = "#f4f2ec";
const CARTE_NOM = "#1f1c2e";
const CARTE_NOM_DOUBLE = "#8a8ea3";

const echapper = (texte) =>
  texteAffichable(texte).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function texte(x, y, contenu, { taille = 24, couleur = BLANC, ancre = "middle" } = {}) {
  return `<text x="${x}" y="${y}" text-anchor="${ancre}" font-size="${taille}" fill="${couleur}">${echapper(contenu)}</text>`;
}

const dataUrl = (buffer) => `data:image/png;base64,${Buffer.from(buffer).toString("base64")}`;
// Artworks (220 px) : banque partagée avec L'Intrus du Pokédex
const lireGrand = async (id) => dataUrl(await readBlobAsset(`jeux-visuels/intrus/images/${id}.png`));

// Fichier groupé d'artworks (Shiny) : UInt32BE (taille de l'index), index
// JSON { n°: [début, taille] } (positions après l'index), puis les PNG bout
// à bout. Écrit par jeux/outils/pokedex/genererCatalogue.mjs --shiny.
export function emballerArtworks(pngs) {
  const index = {};
  let debut = 0;
  for (const [id, png] of pngs) {
    index[id] = [debut, png.length];
    debut += png.length;
  }
  const json = Buffer.from(JSON.stringify(index), "utf8");
  const entete = Buffer.alloc(4);
  entete.writeUInt32BE(json.length);
  return Buffer.concat([entete, json, ...pngs.values()]);
}

// Map n° → PNG (vues sur le tampon, sans copie)
export function deballerArtworks(buffer) {
  const taille = buffer.readUInt32BE(0);
  const index = JSON.parse(buffer.subarray(4, 4 + taille).toString("utf8"));
  const base = 4 + taille;
  return new Map(Object.entries(index).map(([id, [debut, long]]) => [Number(id), buffer.subarray(base + debut, base + debut + long)]));
}

// Lu une fois par instance ; en cas d'échec, artwork normal pendant 10 min
// (la carte garde son reflet arc-en-ciel) avant de réessayer
const LOT_SHINY = "pokedex/artworks-shiny.bin";
let lotShiny = null;
let echecShiny = 0;
function lireLotShiny() {
  if (!lotShiny && Date.now() - echecShiny > 10 * 60_000) {
    lotShiny = readBlobAsset(LOT_SHINY).then(deballerArtworks);
    lotShiny.catch(() => {
      lotShiny = null;
      echecShiny = Date.now();
    });
  }
  return lotShiny ?? Promise.reject(new Error("artworks Shiny indisponibles"));
}

// Artwork d'une carte : version officielle Shiny pour ce skin
async function lireArtwork(id, skin) {
  if (skin === "shiny") {
    const png = await lireLotShiny()
      .then((lot) => lot.get(id))
      .catch(() => null);
    if (png) return dataUrl(png);
  }
  return lireGrand(id);
}

// ── Encodage (URL sans état) ──────────────────────────────────────

// Cartes : [{ id, etat, skin }] ; etat : "nouveau", "double" ou "neutre" ;
// skin : "shiny", "dore" ou null (code de INFO_SKIN après l'état)
const ETATS = { nouveau: "n", double: "d", neutre: "x" };
const ETATS_INV = Object.fromEntries(Object.entries(ETATS).map(([k, v]) => [v, k]));
const codeSkin = (skin) => (skin ? INFO_SKIN[skin]?.code ?? "" : "");

// « 25 », « 25s » : n° suivi du code de son skin éventuel
function decodeIdSkin(texte) {
  const r = /^(\d{1,3})([a-z])?$/.exec(texte);
  if (!r || Number(r[1]) < 1 || Number(r[1]) > NB_POKEMON) return null;
  const skin = r[2] ? skinDuCode(r[2]) : null;
  if (r[2] && !skin) return null;
  return { id: Number(r[1]), skin };
}

// Au plus 3 lignes de 3 : couvre la plus grosse capture possible (base,
// série et bonus collectif cumulés, vérifié par pokedexRules.test.js)
export const MAX_CARTES = 9;

export const encodeCartes = (cartes) => cartes.map((c) => `${c.id}${ETATS[c.etat] ?? "x"}${codeSkin(c.skin)}`).join("-");

export function decodeCartes(param) {
  const morceaux = String(param ?? "").split("-");
  if (!morceaux.length || morceaux.length > MAX_CARTES) return null;
  const cartes = [];
  for (const m of morceaux) {
    const r = /^(\d{1,3})([ndx])([a-z])?$/.exec(m);
    const carte = r && decodeIdSkin(`${r[1]}${r[3] ?? ""}`);
    if (!carte) return null;
    cartes.push({ id: carte.id, etat: ETATS_INV[r[2]], skin: carte.skin });
  }
  return cartes;
}

// Vitrine : « f » si la première carte est le favori, cartes (1 à VITRINE_CARTES, n°
// suivi du code de son skin) puis badges, une lettre par badge (rang dans
// BADGES) : `f150o-144-6s.abe`
const LETTRES_BADGES = "abcdefghijklmnopqrstuvwxyz".slice(0, BADGES.length);

export const encodeVitrine = ({ cartes, badges, favori = false }) =>
  `${favori ? "f" : ""}${cartes.map((c) => `${c.id}${codeSkin(c.skin)}`).join("-")}.${badges.map((badge) => LETTRES_BADGES[BADGES.indexOf(badge)] ?? "").join("")}`;

export function decodeVitrine(param) {
  const r = new RegExp(`^(f)?(\\d{1,3}[a-z]?(?:-\\d{1,3}[a-z]?){0,${VITRINE_CARTES - 1}})\\.([${LETTRES_BADGES}]*)$`).exec(String(param ?? ""));
  if (!r) return null;
  const cartes = r[2].split("-").map(decodeIdSkin);
  if (cartes.some((c) => !c)) return null;
  const badges = BADGES.filter((_, i) => r[3].includes(LETTRES_BADGES[i]));
  return { cartes, badges, favori: Boolean(r[1]) };
}

// Collection : possédés (encoderBits), doubles (encoderDoubles), skins
// (encoderSkins) et pseudo
export const encodeCollection = ({ bits, doubles, skins = "", nom }) =>
  Buffer.from(JSON.stringify({ b: bits, d: doubles, ...(skins ? { s: skins } : {}), n: String(nom ?? "").slice(0, 40) })).toString("base64url");

export function decodeCollection(param) {
  try {
    const c = JSON.parse(Buffer.from(String(param ?? ""), "base64url").toString("utf-8"));
    const possedes = decoderBits(c.b);
    if (!possedes) return null;
    const doubles = decoderDoubles(c.d) ?? possedes.map(() => 0);
    const skins = decoderSkins(c.s) ?? possedes.map(() => null);
    return { possedes, doubles, skins, nom: typeof c.n === "string" ? c.n : "" };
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

// ── Skins ─────────────────────────────────────────────────────────

// Dégradés des skins (Shiny : arc-en-ciel ; Doré : or), en une fois par
// image. Aucun filtre SVG : de simples dégradés, peu coûteux à rastériser.
const ARC = ["#ff5f6d", "#ffc371", "#f9f871", "#5ef2b4", "#5ab8ff", "#c77dff"];
const arret = (couleurs, opacite = 1) =>
  couleurs.map((c, i) => `<stop offset="${(i / (couleurs.length - 1)).toFixed(2)}" stop-color="${c}" stop-opacity="${opacite}"/>`).join("");
const DEFS_SKINS = `<defs>
<linearGradient id="skin-arc" x1="0" y1="0" x2="1" y2="1">${arret(ARC)}</linearGradient>
<linearGradient id="skin-arc-fond" x1="0" y1="0" x2="1" y2="1">${arret(ARC, 0.38)}</linearGradient>
<linearGradient id="skin-arc-voile" x1="0" y1="0" x2="1" y2="1">${arret(ARC, 0.75)}</linearGradient>
<linearGradient id="skin-or" x1="0" y1="0" x2="1" y2="1">${arret(["#7a5309", "#e9b83a", "#fff3c4", "#d9a520", "#8a6212", "#f7d774", "#fffbe8", "#b8860b"])}</linearGradient>
<linearGradient id="skin-or-bord" x1="0" y1="0" x2="1" y2="1">${arret(["#fffbe8", "#b8860b", "#fde68a", "#7a5309", "#fff3c4"])}</linearGradient>
<radialGradient id="skin-or-halo" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffffff" stop-opacity="0.85"/><stop offset="0.45" stop-color="#fff3c4" stop-opacity="0.45"/><stop offset="1" stop-color="#fff3c4" stop-opacity="0"/></radialGradient>
</defs>`;
// Remplissage du skin dans un petit élément (contour, éclat) : `url(#…)`
const COULEUR_SKIN = { shiny: "url(#skin-arc)", dore: "#fbbf24" };

// Éclat à 4 branches (marque d'un skin)
function eclat(cx, cy, r, fill) {
  const k = r * 0.18;
  return `<path d="M${cx} ${cy - r}Q${cx + k} ${cy - k} ${cx + r} ${cy}Q${cx + k} ${cy + k} ${cx} ${cy + r}Q${cx - k} ${cy + k} ${cx - r} ${cy}Q${cx - k} ${cy - k} ${cx} ${cy - r}Z" fill="${fill}" stroke="#111111" stroke-width="2"/>`;
}

// Étincelle blanche à 4 branches, sans contour (Doré, Shiny)
function etincelle(cx, cy, r, fill = BLANC) {
  const k = r * 0.16;
  return `<path d="M${cx} ${cy - r}Q${cx + k} ${cy - k} ${cx + r} ${cy}Q${cx + k} ${cy + k} ${cx} ${cy + r}Q${cx - k} ${cy + k} ${cx - r} ${cy}Q${cx - k} ${cy - k} ${cx} ${cy - r}Z" fill="${fill}"/>`;
}

// Rayons de soleil depuis (cx, cy) : `nb` triangles blancs translucides
function rayons(cx, cy, nb = 12, r = 220) {
  let s = "";
  for (let i = 0; i < nb; i++) {
    const a = (i * 2 * Math.PI) / nb;
    const b = a + Math.PI / nb;
    s += `${cx},${cy} ${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)} ${(cx + r * Math.cos(b)).toFixed(1)},${(cy + r * Math.sin(b)).toFixed(1)} `;
  }
  return s;
}

// Fond, reflets, décor par-dessus l'artwork et contour d'une carte à skin
// (rx 16) : { fond, reflets, dessus, bord, epaisseur, nom }
function styleSkin(skin, x, y) {
  const cx = x + CARTE_W / 2;
  const cy = y + 12 + ART / 2;
  // Shiny : voile arc-en-ciel dense (certains Shiny changent à peine de
  // couleur), halo blanc derrière l'artwork, étincelles blanches, filet
  // blanc intérieur, contour arc-en-ciel épais
  if (skin === "shiny") {
    return {
      fond: CARTE_FOND,
      reflets:
        `<rect x="${x}" y="${y}" width="${CARTE_W}" height="${CARTE_H}" fill="url(#skin-arc-voile)"/>` +
        `<circle cx="${cx}" cy="${cy}" r="${ART / 2 + 8}" fill="url(#skin-or-halo)"/>` +
        `<polygon points="${x - 40},${y + 60} ${x + 60},${y - 40} ${x + 100},${y - 40} ${x - 40},${y + 100}" fill="${BLANC}" fill-opacity="0.3"/>`,
      dessus:
        etincelle(x + CARTE_W - 22, y + 26, 14) +
        etincelle(x + CARTE_W - 42, y + 50, 7) +
        etincelle(x + 22, y + CARTE_H - 64, 11) +
        etincelle(x + CARTE_W - 20, y + CARTE_H - 72, 7) +
        `<rect x="${x + 10}" y="${y + 10}" width="${CARTE_W - 20}" height="${CARTE_H - 20}" rx="9" fill="none" stroke="${BLANC}" stroke-opacity="0.9" stroke-width="2"/>`,
      bord: "url(#skin-arc)",
      epaisseur: 9,
      nom: CARTE_NOM,
    };
  }
  // Doré : rayons et halo derrière l'artwork, étincelles par-dessus,
  // double bordure (or épais, filet clair à l'intérieur)
  return {
    fond: "url(#skin-or)",
    reflets:
      `<polygon points="${rayons(cx, cy)}" fill="${BLANC}" fill-opacity="0.2"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${ART / 2 + 8}" fill="url(#skin-or-halo)"/>` +
      `<polygon points="${x - 40},${y + 90} ${x + 90},${y - 40} ${x + 120},${y - 40} ${x - 40},${y + 120}" fill="${BLANC}" fill-opacity="0.3"/>` +
      `<polygon points="${x + 60},${y + CARTE_H + 20} ${x + CARTE_W + 20},${y + 100} ${x + CARTE_W + 20},${y + 112} ${x + 72},${y + CARTE_H + 20}" fill="${BLANC}" fill-opacity="0.35"/>`,
    dessus:
      etincelle(x + CARTE_W - 22, y + 24, 12) +
      etincelle(x + CARTE_W - 40, y + 46, 6) +
      etincelle(x + 20, y + CARTE_H - 62, 9) +
      etincelle(x + CARTE_W - 18, y + CARTE_H - 70, 6) +
      `<rect x="${x + 9}" y="${y + 9}" width="${CARTE_W - 18}" height="${CARTE_H - 18}" rx="9" fill="none" stroke="#fffbe8" stroke-opacity="0.85" stroke-width="1.5"/>`,
    bord: "url(#skin-or-bord)",
    epaisseur: 7,
    nom: "#2a1a00",
  };
}

// Cartes dessinées à partir de `y0` : { s, bas } (bas de la dernière ligne,
// écart compris). Une carte à skin n'est jamais grisée (double compris).
// `pas` : hauteur d'une ligne (place sous les cartes pour la galerie) ;
// `largeur` et `parLigne` : largeur de l'image et cartes par ligne.
function dessinerCartes(cartes, y0, pas = CARTE_H + GAP, { largeur = W, parLigne = PAR_LIGNE } = {}) {
  const lignes = Math.ceil(cartes.length / parLigne);
  let s = cartes.some((c) => c.skin) ? DEFS_SKINS : "";
  cartes.forEach((c, i) => {
    const ligne = Math.floor(i / parLigne);
    const x = centreCarte(i, cartes.length, { largeur, parLigne }) - CARTE_W / 2;
    const y = y0 + ligne * pas;
    const couleur = INFO_RARETE[c.rarete]?.couleur ?? BORD;
    const skin = INFO_SKIN[c.skin] ? styleSkin(c.skin, x, y) : null;
    const double = c.etat === "double" && !skin;
    if (skin) {
      s += `<clipPath id="carte-${i}"><rect x="${x}" y="${y}" width="${CARTE_W}" height="${CARTE_H}" rx="16"/></clipPath>`;
      s += `<rect x="${x}" y="${y}" width="${CARTE_W}" height="${CARTE_H}" rx="16" fill="${skin.fond}"/>`;
      s += `<g clip-path="url(#carte-${i})">${skin.reflets}</g>`;
    } else {
      s += `<rect x="${x}" y="${y}" width="${CARTE_W}" height="${CARTE_H}" rx="16" fill="${CARTE_FOND}" stroke="${double ? BORD : couleur}" stroke-width="${double ? 2 : 4}"/>`;
    }
    s += `<image x="${x + (CARTE_W - ART) / 2}" y="${y + 12}" width="${ART}" height="${ART}" href="${c.dataUrl}"${double ? ` opacity="0.4"` : ""}/>`;
    if (skin) s += `${skin.dessus}<rect x="${x}" y="${y}" width="${CARTE_W}" height="${CARTE_H}" rx="16" fill="none" stroke="${skin.bord}" stroke-width="${skin.epaisseur}"/>`;
    s += texteNom(x + CARTE_W / 2, y + CARTE_H - 26, c.nom, skin ? skin.nom : double ? CARTE_NOM_DOUBLE : CARTE_NOM);
    if (c.etat === "nouveau") {
      // Seule exception aux 24 px : pastille courte, mot connu
      s += `<rect x="${x + 8}" y="${y + 8}" width="112" height="32" rx="16" fill="${couleur}"/>`;
      s += texte(x + 64, y + 31, "Nouveau", { taille: 22, couleur: FOND });
    }
  });
  return { s, bas: y0 + lignes * pas };
}

// Abscisse du centre de la carte `i` (lignes centrées, comme dessinerCartes)
function centreCarte(i, nb, { largeur = W, parLigne = PAR_LIGNE } = {}) {
  const ligne = Math.floor(i / parLigne);
  const dansLigne = Math.min(parLigne, nb - ligne * parLigne);
  const largeurLigne = dansLigne * CARTE_W + (dansLigne - 1) * GAP;
  return (largeur - largeurLigne) / 2 + (i % parLigne) * (CARTE_W + GAP) + CARTE_W / 2;
}

// `cartes` : [{ id, etat, nom, rarete, dataUrl }]
export function buildCartesSvg(cartes) {
  const { s, bas } = dessinerCartes(cartes, 24);
  return cadre(bas + 8, s);
}

// ── Galerie des skins ─────────────────────────────────────────────

// Une image de la galerie : jusqu'à GALERIE_PAR_IMAGE cartes à skin, le
// pseudo de leur premier détenteur dessous (or pour un Doré, blanc pour un
// Shiny). `d` : base64url de [[n°, code du skin, pseudo], …].
// Paysage, 5 cartes par ligne sur 2 lignes au plus : plus large que haute
// (ratio > 550/350), Discord la limite par sa largeur, jamais par sa
// hauteur. Les cartes gardent donc la même taille à l'écran, qu'il y ait
// 1 ou 2 lignes, et d'une image à l'autre.
const GALERIE_PAR_LIGNE = 5;
export const LARGEUR_GALERIE = 1000;
const MISE_EN_PAGE_GALERIE = { largeur: LARGEUR_GALERIE, parLigne: GALERIE_PAR_LIGNE };
const GALERIE_PSEUDO_H = 40;
const GALERIE_PSEUDO_MAX = 12;
const COULEUR_PSEUDO = { dore: "#fbbf24", shiny: BLANC };

export const encodeGalerie = (cartes) =>
  Buffer.from(JSON.stringify(cartes.slice(0, GALERIE_PAR_IMAGE).map((c) => [c.id, INFO_SKIN[c.skin].code, String(c.username ?? "").slice(0, 40)]))).toString("base64url");

export function decodeGalerie(param) {
  try {
    const liste = JSON.parse(Buffer.from(String(param ?? ""), "base64url").toString("utf-8"));
    if (!Array.isArray(liste) || !liste.length || liste.length > GALERIE_PAR_IMAGE) return null;
    const cartes = liste.map(([id, code, username]) => ({ id: Number(id), skin: skinDuCode(code), username: typeof username === "string" ? username : "" }));
    return cartes.every((c) => Number.isInteger(c.id) && c.id >= 1 && c.id <= NB_A_COLLECTIONNER && c.skin) ? cartes : null;
  } catch {
    return null;
  }
}

// `cartes` : [{ id, skin, nom, rarete, dataUrl, username }]
export function buildGalerieSvg(cartes) {
  const y0 = 24;
  const pas = CARTE_H + GALERIE_PSEUDO_H + GAP;
  const { s, bas } = dessinerCartes(
    cartes.map((c) => ({ ...c, etat: "neutre" })),
    y0,
    pas,
    MISE_EN_PAGE_GALERIE,
  );
  const pseudos = cartes
    .map((c, i) => texte(centreCarte(i, cartes.length, MISE_EN_PAGE_GALERIE), y0 + Math.floor(i / GALERIE_PAR_LIGNE) * pas + CARTE_H + 32, tronquer(c.username || "?", GALERIE_PSEUDO_MAX), { taille: 24, couleur: COULEUR_PSEUDO[c.skin] ?? BLANC }))
    .join("");
  return cadre(bas + 8, s + pseudos, LARGEUR_GALERIE);
}

// ── Vitrine ───────────────────────────────────────────────────────

// Médaillons : 3 par ligne (200 px), anneau de couleur, symbole au
// centre, libellé sur deux lignes de 24 px
const BADGES_PAR_LIGNE = 3;
const BADGE_COL = W / BADGES_PAR_LIGNE;
const BADGE_R = 46;
const BADGE_H = 2 * BADGE_R + 84;
const METAUX = { 50: "#d08b4f", 100: "#cfd6e4", 140: "#fbbf24" };

function infoBadge(badge) {
  if (badge === "premier_legendaire") return { couleur: INFO_RARETE.legendaire.couleur, symbole: "etoile", lignes: ["Premier", "légendaire"] };
  if (badge === "premier_skin") return { couleur: "url(#skin-arc)", fond: "url(#skin-arc-fond)", symbole: "eclat", lignes: ["Premier", "skin"] };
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
  const { couleur, fond, symbole, lignes } = infoBadge(badge);
  const cy = y + BADGE_R + 4;
  let s = `<circle cx="${cx}" cy="${cy}" r="${BADGE_R}" fill="${CASE}" stroke="${couleur}" stroke-width="6"/>`;
  s += fond ? `<circle cx="${cx}" cy="${cy}" r="${BADGE_R - 10}" fill="${fond}"/>` : `<circle cx="${cx}" cy="${cy}" r="${BADGE_R - 10}" fill="${couleur}" fill-opacity="0.22"/>`;
  if (symbole === "etoile") s += etoile(cx, cy, 30, couleur);
  else if (symbole === "eclat") s += eclat(cx, cy, 30, "#fff7c2");
  else if (symbole === "pokeball") s += pokeball(cx, cy, 28, couleur);
  else s += texte(cx, cy + 12, symbole, { taille: symbole.length > 2 ? 32 : 36, couleur });
  s += texte(cx, cy + BADGE_R + 36, lignes[0], { taille: 24 });
  s += texte(cx, cy + BADGE_R + 64, lignes[1], { taille: 24, couleur: GRIS_TEXTE });
  return s;
}

// `cartes` : comme buildCartesSvg ; `badges` : badges obtenus (BADGES) ;
// `favori` : la première carte est le favori (étoile en haut à gauche)
export function buildVitrineSvg({ cartes, badges = [], favori = false }) {
  let { s, bas } = dessinerCartes(cartes, 24);
  if (favori && cartes.length) {
    const largeurLigne = Math.min(PAR_LIGNE, cartes.length) * CARTE_W + (Math.min(PAR_LIGNE, cartes.length) - 1) * GAP;
    s += etoile((W - largeurLigne) / 2 + 30, 24 + 30, 24, "#ffd23f");
  }
  if (badges.includes("premier_skin") && !s.startsWith(DEFS_SKINS)) s = DEFS_SKINS + s;
  if (badges.length) {
    s += `<line x1="40" y1="${bas + 8}" x2="${W - 40}" y2="${bas + 8}" stroke="${BORD}" stroke-width="2"/>`;
    s += texte(W / 2, bas + 56, "Badges", { taille: 32, couleur: GRIS_TEXTE });
    const y0 = bas + 80;
    badges.forEach((badge, i) => {
      const ligne = Math.floor(i / BADGES_PAR_LIGNE);
      const dansLigne = Math.min(BADGES_PAR_LIGNE, badges.length - ligne * BADGES_PAR_LIGNE);
      const cx = (W - dansLigne * BADGE_COL) / 2 + (i % BADGES_PAR_LIGNE) * BADGE_COL + BADGE_COL / 2;
      s += medaillon(cx, y0 + ligne * BADGE_H, badge);
    });
    bas = y0 + Math.ceil(badges.length / BADGES_PAR_LIGNE) * BADGE_H;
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

// `possedes` : 151 booléens ; `doubles` : 151 nombres ; `skins` : 151 skins
// (null sans skin) ; `raretes` : rareté par n° ; images : data URL. « +N »
// en bas à droite, sans fond : N doubles. Skin : contour et éclat en haut à
// gauche, de sa couleur.
export function buildCollectionSvg({ possedes, doubles = [], skins = [], nom, raretes, planche, silhouettes, mew }) {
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
  for (let id = 1; id <= NB_A_COLLECTIONNER; id++) {
    const couleur = COULEUR_SKIN[skins[id - 1]];
    if (!couleur || !possedes[id - 1]) continue;
    const x = x0 + ((id - 1) % colonnes) * cellule;
    const y = y0 + Math.floor((id - 1) / colonnes) * cellule;
    s += `<rect x="${x + 2}" y="${y + 2}" width="${cellule - 4}" height="${cellule - 4}" rx="10" fill="none" stroke="${couleur}" stroke-width="3"/>`;
    s += eclat(x + 14, y + 14, 12, couleur);
  }
  if (skins.some(Boolean)) s = DEFS_SKINS + s;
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
    cartes.map(async (c) => ({ ...c, nom: index.nom(c.id), rarete: index.rarete(c.id), dataUrl: await lireArtwork(c.id, c.skin) })),
  );
  return rendre(buildCartesSvg(pleines));
}

export async function getVitrineImage({ cartes: choix, badges, favori }, index) {
  const cartes = await Promise.all(
    choix.map(async ({ id, skin }) => ({ id, etat: "neutre", skin, nom: index.nom(id), rarete: index.rarete(id), dataUrl: await lireArtwork(id, skin) })),
  );
  return rendre(buildVitrineSvg({ cartes, badges, favori }));
}

export async function getGalerieImage(cartes, index) {
  const pleines = await Promise.all(cartes.map(async (c) => ({ ...c, nom: index.nom(c.id), rarete: index.rarete(c.id), dataUrl: await lireArtwork(c.id, c.skin) })));
  return rendre(buildGalerieSvg(pleines), LARGEUR_GALERIE);
}

export async function getCollectionImage({ possedes, doubles, skins, nom }, index) {
  const [planche, silhouettes, mew] = await Promise.all([
    readBlobAsset("pokedex/planche.png").then(dataUrl),
    readBlobAsset("pokedex/planche-silhouettes.png").then(dataUrl),
    lireGrand(ID_SPECIAL),
  ]);
  const raretes = Object.fromEntries([...index.parId.values()].map((p) => [p.id, p.rarete]));
  return rendre(buildCollectionSvg({ possedes, doubles, skins, nom, raretes, planche, silhouettes, mew }), LARGEUR_COLLECTION);
}
