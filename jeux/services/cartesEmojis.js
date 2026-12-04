// ============================================================
// cartesEmojis.js — Cartes à jouer en emojis d'application Discord
// (Blackjack Duel : main en cours dans la vue éphémère, à la place de
// l'image, pour économiser le CPU Vercel du rendu resvg).
// Un emoji = un coin de carte (rang et symbole en haut à gauche, grand
// symbole pâle entamé par le bord ; cadre doré pour J, Q et K), plus le
// dos de la carte cachée du Croupier. 53 emojis, dessinés ici en SVG,
// rendus en PNG et uploadés par jeux/scripts/uploadEmojisJeux.js (blackjack), qui
// écrit leurs IDs dans jeux/data/blackjack/cartes.json (config statique).
// ============================================================

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CARTES_CONFIG_PATH = path.resolve(__dirname, "..", "data", "blackjack", "cartes.json");

export const RANGS_CARTE = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
// Symbole (sans sélecteur de variante U+FE0F) → suffixe du nom d'emoji.
export const COULEURS_CARTE = { "♠": "pique", "♥": "coeur", "♦": "carreau", "♣": "trefle" };
export const NOM_DOS = "carte_dos";

const ROUGE = "#c62828";
const NOIR = "#1a1a1a";
const OR = "#f0c040";
const BLEU = "#1f3a8a";
const FOND = "#fdfdf8";

let configCache = null;

// Config statique, jamais mutée au runtime (seul le script d'upload la
// réécrit, en local).
export function loadCartesConfig() {
  if (!configCache) {
    configCache = fs.existsSync(CARTES_CONFIG_PATH)
      ? JSON.parse(fs.readFileSync(CARTES_CONFIG_PATH, "utf-8"))
      : { emojis: {} };
  }
  return configCache;
}

const symbole = (couleur) => String(couleur).replace(/\u{FE0F}/gu, "");

export function emojiNameCarte(rang, couleur) {
  return `carte_${rang}_${COULEURS_CARTE[symbole(couleur)] ?? "pique"}`;
}

// Les 53 noms d'emoji (52 cartes puis le dos).
export function tousLesEmojisCartes() {
  const noms = [];
  for (const couleur of Object.keys(COULEURS_CARTE)) {
    for (const rang of RANGS_CARTE) noms.push({ nom: emojiNameCarte(rang, couleur), rang, couleur });
  }
  noms.push({ nom: NOM_DOS, dos: true });
  return noms;
}

const emojiId = (nom) => loadCartesConfig().emojis?.[nom] ?? null;

// Vrai quand les 53 emojis sont uploadés : sinon, l'appelant garde l'image.
export function emojisCartesDisponibles() {
  return tousLesEmojisCartes().every(({ nom }) => emojiId(nom));
}

// Carte du jeu ({ rank, suit }) dans un texte : emoji d'application si
// uploadé, sinon texte brut (« K♣️ »).
export function formatCarte(carte) {
  const nom = emojiNameCarte(carte.rank, carte.suit);
  const id = emojiId(nom);
  return id ? `<:${nom}:${id}>` : `${carte.rank}${carte.suit}`;
}

export function formatDos() {
  const id = emojiId(NOM_DOS);
  return id ? `<:${NOM_DOS}:${id}>` : "🂠";
}

export function formatCartes(cartes) {
  return (cartes ?? []).map(formatCarte).join(" ");
}

// ── Dessin (128×128) ────────────────────────────────────────────────

const SYMBOLES_SVG = {
  "♠": `<path d="M50 4 C40 25 5 42 5 62 C5 76 16 84 28 84 C37 84 44 79 47 74 C46 85 42 92 34 97 L66 97 C58 92 54 85 53 74 C56 79 63 84 72 84 C84 84 95 76 95 62 C95 42 60 25 50 4 Z"/>`,
  "♥": `<path d="M50 92 C20 68 4 50 4 30 C4 15 16 5 30 5 C40 5 47 11 50 20 C53 11 60 5 70 5 C84 5 96 15 96 30 C96 50 80 68 50 92 Z"/>`,
  "♦": `<path d="M50 2 L88 50 L50 98 L12 50 Z"/>`,
  "♣": `<circle cx="50" cy="27" r="21"/><circle cx="25" cy="60" r="21"/><circle cx="75" cy="60" r="21"/><circle cx="50" cy="55" r="12"/><path d="M46 55 C46 76 42 88 31 97 L69 97 C58 88 54 76 54 55 Z"/>`,
};

// Symbole dessiné en tracé (indépendant de la police), dans un carré `taille`.
const symboleSvg = (couleur, x, y, taille, fill, extra = "") =>
  `<g transform="translate(${x},${y}) scale(${taille / 100})" fill="${fill}" ${extra}>${SYMBOLES_SVG[couleur]}</g>`;

const FONT = `font-family="Inter, Arial, sans-serif" font-weight="bold"`;

// Coin de carte : la carte « sort » du cadre en bas à droite, bordure
// visible en haut et à gauche seulement ; fond clair lisible dans les deux
// thèmes Discord.
export function buildCarteSvg(rang, couleur) {
  const s = symbole(couleur);
  if (!SYMBOLES_SVG[s]) throw new Error(`Couleur de carte inconnue : ${couleur}`);
  const fill = s === "♥" || s === "♦" ? ROUGE : NOIR;
  const figure = ["J", "Q", "K"].includes(rang);
  // « 10 » resserré pour garder la hauteur des autres rangs.
  const rangSvg =
    rang === "10"
      ? `<text x="8" y="66" ${FONT} font-size="64" fill="${fill}" textLength="66" lengthAdjust="spacingAndGlyphs">10</text>`
      : `<text x="41" y="66" text-anchor="middle" ${FONT} font-size="66" fill="${fill}">${rang}</text>`;
  const decor = figure
    ? `<rect x="80" y="78" width="80" height="80" rx="6" fill="${fill}" opacity="0.15" stroke="${OR}" stroke-width="7"/>`
    : symboleSvg(s, 78, 74, 70, fill, 'opacity="0.18"');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect x="3" y="3" width="200" height="200" rx="20" fill="${FOND}" stroke="#9e9e9e" stroke-width="4"/>
  ${decor}
  ${rangSvg}
  ${symboleSvg(s, 17, 74, 46, fill)}
</svg>`;
}

// Dos de la carte cachée du Croupier, aux couleurs de blackjackImage.js.
export function buildDosSvg() {
  const hachures = Array.from(
    { length: 12 },
    (_, i) => `<line x1="${17 + i * 12}" y1="17" x2="17" y2="${17 + i * 12}"/>`,
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect x="3" y="3" width="200" height="200" rx="20" fill="${BLEU}" stroke="#ffffff" stroke-width="5"/>
  <rect x="17" y="17" width="200" height="200" rx="10" fill="none" stroke="${OR}" stroke-width="4"/>
  <g stroke="${OR}" stroke-width="2" opacity="0.45">${hachures}</g>
  <text x="70" y="94" text-anchor="middle" ${FONT} font-size="64" fill="${OR}">?</text>
</svg>`;
}
