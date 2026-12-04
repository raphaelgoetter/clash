// ============================================================
// desGobelet.js — Dés ivoire du Gobelet en emojis d'application Discord
// (vue de main du Gobelet Duel à la place de l'image, et du jeu spécial à
// la place des keycaps). Même dessin que les dés de gobeletImage.js (face
// ivoire en dégradé, biseau, points noirs), à plat et remplissant l'emoji,
// points agrandis pour rester lisibles à 22 px. Bang! garde ses dés
// colorés (dices.js) ; les boutons de dés du Gobelet (🔒/🎲 et valeur) ne
// changent pas.
// Upload : jeux/scripts/uploadEmojisJeux.js gobelet, IDs dans
// jeux/data/gobelet/des.json (config statique).
// ============================================================

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DES_GOBELET_CONFIG_PATH = path.resolve(__dirname, "..", "data", "gobelet", "des.json");

const VALEURS = [1, 2, 3, 4, 5, 6];
// Repli tant que les emojis ne sont pas uploadés.
const KEYCAPS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣"];

let configCache = null;

export function loadDesGobeletConfig() {
  if (!configCache) {
    configCache = fs.existsSync(DES_GOBELET_CONFIG_PATH)
      ? JSON.parse(fs.readFileSync(DES_GOBELET_CONFIG_PATH, "utf-8"))
      : { emojis: {} };
  }
  return configCache;
}

export const emojiNameDe = (valeur) => `gobelet_de_${valeur}`;

export function tousLesEmojisDes() {
  return VALEURS.map((valeur) => ({ nom: emojiNameDe(valeur), valeur }));
}

const emojiId = (nom) => loadDesGobeletConfig().emojis?.[nom] ?? null;

export function emojisDesGobeletDisponibles() {
  return tousLesEmojisDes().every(({ nom }) => emojiId(nom));
}

export function formatDeGobelet(valeur) {
  const nom = emojiNameDe(valeur);
  const id = emojiId(nom);
  return id ? `<:${nom}:${id}>` : KEYCAPS[valeur - 1] ?? "?";
}

export function formatDesGobelet(des) {
  return (des ?? []).map(formatDeGobelet).join(" ");
}

const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

// Face 128×128 ; bordure plus foncée que sur l'image pour détacher le dé
// d'un fond blanc (thème clair).
export function buildDeGobeletSvg(valeur) {
  if (!PIPS[valeur]) throw new Error(`Valeur de dé inconnue : ${valeur}`);
  const points = PIPS[valeur]
    .map(
      ([x, y]) =>
        `<circle cx="${64 + x * 33}" cy="${64 + y * 33}" r="13" fill="url(#p)"/><circle cx="${64 + x * 33 - 4}" cy="${64 + y * 33 - 4.5}" r="3.6" fill="#fff" opacity="0.2"/>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><defs>
<linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="#f4efe4"/><stop offset="1" stop-color="#d9d0bf"/></linearGradient>
<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
<radialGradient id="p" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#4a4a4a"/><stop offset="0.6" stop-color="#151515"/><stop offset="1" stop-color="#000"/></radialGradient></defs>
<rect x="4" y="4" width="120" height="120" rx="24" fill="url(#f)" stroke="#a89c86" stroke-width="4"/>
<rect x="10" y="10" width="108" height="108" rx="19" fill="none" stroke="url(#b)" stroke-width="4"/>${points}</svg>`;
}
