#!/usr/bin/env node
// ============================================================
// genererCatalogue.mjs — Outil du Pokédex (jeu quotidien, voir
// jeux/docs/jeux-speciaux.md, section « Pokédex »).
//
// Usage :
//   npm run pokedex:catalogue
//     Écrit la liste `pokemons` de jeux/data/pokedex/pokedex.json (151
//     Pokémon de 1re génération, noms français, rareté) depuis les CSV de
//     PokéAPI (cache dans temp/pokedex/, jamais versionné). La config du
//     fichier est conservée.
//   npm run pokedex:catalogue -- --images
//     Télécharge les artworks officiels, complète la banque d'artworks
//     partagée avec L'Intrus du Pokédex (jeux/data/jeux-visuels/intrus/images/,
//     220 px, cartes de capture et du marché) avec les n°1 à 151 absents, et
//     écrit les deux planches de la collection (planche.png en couleur,
//     planche-silhouettes.png), puis :
//     npm run assets:upload-blob -- jeux-visuels/intrus pokedex
//   npm run pokedex:catalogue -- --shiny
//     Télécharge les artworks officiels Shiny des n°1 à 150 (Mew n'a
//     jamais de skin), réduits à 220 px, et les groupe dans un seul fichier
//     (jeux/data/pokedex/artworks-shiny.bin, format de emballerArtworks()
//     dans pokedexImage.js) : un seul envoi Blob au lieu de 150 :
//     npm run assets:upload-blob -- pokedex/artworks-shiny
//
// Raretés : stade d'évolution (formes de base = commun, stade 2 = peu
// commun, stade 3 = rare), corrigé par les listes ci-dessous (Pokémon seuls
// et emblématiques en rare, 5 légendaires, Mew spécial).
// ============================================================

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { PLANCHE, NB_A_COLLECTIONNER } from "../../services/pokedexRules.js";
import { emballerArtworks } from "../../services/pokedexImage.js";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const CACHE = path.join(RACINE, "temp", "pokedex");
const DATA = path.join(RACINE, "jeux", "data", "pokedex");
const CATALOGUE = path.join(DATA, "pokedex.json");
const CSV_URL = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/";
const ARTWORK = (id, variante = "") => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${variante ? `${variante}/` : ""}${id}.png`;
// Banque d'artworks partagée avec L'Intrus du Pokédex (même format)
const ARTWORKS = path.join(RACINE, "jeux", "data", "jeux-visuels", "intrus", "images");
const TAILLE_ARTWORK = 220;
const FRANCAIS = "5";

const SPECIAL = 151; // Mew : offert à qui complète le Pokédex
const LEGENDAIRES = [144, 145, 146, 149, 150]; // Artikodin, Électhor, Sulfura, Dracolosse, Mewtwo
// Rares hors stade 3 : Pokémon seuls ou emblématiques
const RARES = [113, 123, 127, 128, 130, 131, 132, 134, 135, 136, 137, 139, 141, 142, 143];
const args = process.argv.slice(2);

async function csv(nom) {
  fs.mkdirSync(CACHE, { recursive: true });
  const fichier = path.join(CACHE, `${nom}.csv`);
  if (!fs.existsSync(fichier)) {
    const res = await fetch(`${CSV_URL}${nom}.csv`);
    if (!res.ok) throw new Error(`${nom}.csv : HTTP ${res.status}`);
    fs.writeFileSync(fichier, await res.text());
  }
  const [entete, ...lignes] = fs.readFileSync(fichier, "utf8").trim().split("\n");
  const cols = entete.split(",");
  return lignes.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i], v])));
}

async function catalogue() {
  const especes = (await csv("pokemon_species")).filter((s) => Number(s.id) <= 151);
  const noms = Object.fromEntries((await csv("pokemon_species_names")).filter((n) => n.local_language_id === FRANCAIS).map((n) => [n.pokemon_species_id, n.name]));
  const parId = Object.fromEntries(especes.map((s) => [s.id, s]));
  // Stade dans la 1re génération (Pichu, Mélo… ignorés)
  const stade = (s) => (s.evolves_from_species_id && parId[s.evolves_from_species_id] ? 1 + stade(parId[s.evolves_from_species_id]) : 1);
  const pokemons = especes.map((s) => {
    const id = Number(s.id);
    let rarete = ["commun", "peu_commun", "rare"][stade(s) - 1];
    if (RARES.includes(id)) rarete = "rare";
    if (LEGENDAIRES.includes(id)) rarete = "legendaire";
    if (id === SPECIAL) rarete = "special";
    return { id, nom: noms[s.id], rarete };
  });
  const existant = fs.existsSync(CATALOGUE) ? JSON.parse(fs.readFileSync(CATALOGUE, "utf8")) : {};
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(CATALOGUE, JSON.stringify({ ...existant, pokemons }, null, 2) + "\n");
  const compte = {};
  for (const p of pokemons) compte[p.rarete] = (compte[p.rarete] || 0) + 1;
  console.log(`${pokemons.length} Pokémon écrits dans ${CATALOGUE} :`, compte);
}

// `variante` : "" (normal) ou "shiny"
async function artwork(id, variante = "") {
  const dossier = path.join(CACHE, variante ? `artwork-${variante}` : "artwork");
  fs.mkdirSync(dossier, { recursive: true });
  const fichier = path.join(dossier, `${id}.png`);
  if (!fs.existsSync(fichier)) {
    const res = await fetch(ARTWORK(id, variante));
    if (!res.ok) throw new Error(`artwork ${variante} ${id} : HTTP ${res.status}`);
    fs.writeFileSync(fichier, Buffer.from(await res.arrayBuffer()));
  }
  return `data:image/png;base64,${fs.readFileSync(fichier).toString("base64")}`;
}

const png = (svg) => new Resvg(svg).render().asPng();

async function images() {
  const ids = Array.from({ length: 151 }, (_, i) => i + 1);
  const dataUrls = {};
  for (const id of ids) dataUrls[id] = await artwork(id);

  let ajoutes = 0;
  for (const id of ids) {
    const fichier = path.join(ARTWORKS, `${id}.png`);
    if (fs.existsSync(fichier)) continue;
    const t = TAILLE_ARTWORK;
    fs.writeFileSync(fichier, png(`<svg xmlns="http://www.w3.org/2000/svg" width="${t}" height="${t}"><image width="${t}" height="${t}" href="${dataUrls[id]}"/></svg>`));
    ajoutes++;
  }

  // Planches de la collection (n°1 à 150) : mêmes positions que la grille
  // de pokedexImage.js (PLANCHE), en couleur et en silhouettes sombres
  const { colonnes, cellule, marge } = PLANCHE;
  const w = colonnes * cellule;
  const h = Math.ceil(150 / colonnes) * cellule;
  const sprites = ids
    .filter((id) => id !== SPECIAL)
    .map((id) => {
      const x = ((id - 1) % colonnes) * cellule + marge;
      const y = Math.floor((id - 1) / colonnes) * cellule + marge;
      return `<image x="${x}" y="${y}" width="${cellule - 2 * marge}" height="${cellule - 2 * marge}" href="${dataUrls[id]}"/>`;
    })
    .join("");
  const filtre = `<filter id="s" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0.30  0 0 0 0 0.28  0 0 0 0 0.40  0 0 0 1 0"/></filter>`;
  fs.writeFileSync(path.join(DATA, "planche.png"), png(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${sprites}</svg>`));
  fs.writeFileSync(path.join(DATA, "planche-silhouettes.png"), png(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${filtre}<g filter="url(#s)">${sprites}</g></svg>`));
  console.log(`${ajoutes} artworks ajoutés dans ${ARTWORKS}, planches dans ${DATA}. Ensuite : npm run assets:upload-blob -- jeux-visuels/intrus pokedex`);
}

// Artworks Shiny (n°1 à 150) groupés en un seul fichier
async function shiny() {
  const t = TAILLE_ARTWORK;
  const pngs = new Map();
  for (let id = 1; id <= NB_A_COLLECTIONNER; id++) {
    const src = await artwork(id, "shiny");
    pngs.set(id, png(`<svg xmlns="http://www.w3.org/2000/svg" width="${t}" height="${t}"><image width="${t}" height="${t}" href="${src}"/></svg>`));
  }
  const fichier = path.join(DATA, "artworks-shiny.bin");
  fs.writeFileSync(fichier, emballerArtworks(pngs));
  console.log(`${pngs.size} artworks Shiny dans ${fichier} (${(fs.statSync(fichier).size / 1024 / 1024).toFixed(1)} Mo). Ensuite : npm run assets:upload-blob -- pokedex/artworks-shiny`);
}

if (args.includes("--images")) await images();
else if (args.includes("--shiny")) await shiny();
else await catalogue();
