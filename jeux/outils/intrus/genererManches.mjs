#!/usr/bin/env node
// ============================================================
// genererManches.mjs — Outil de "L'Intrus du Pokédex" (voir jeux/docs/mini-jeux.md).
//
// Usage :
//   npm run intrus:generer [-- --cible 20 --graine 42 --gen-max 5]
//     Tire de nouvelles manches candidates parmi les Pokémon jamais joués
//     et écrit temp/intrus-pokedex/candidats.json + relecture.html (page à
//     ouvrir pour jouer et valider). Les manches validées sont ajoutées À LA
//     FIN de intrus.json avec `--ajouter <fichier exporté par la page>`.
//   npm run intrus:generer -- --images
//     Télécharge et réduit (220 px) l'artwork officiel de chaque Pokémon du
//     catalogue absent de images/. Puis :
//     npm run assets:upload-blob -- jeux-visuels/intrus
//
// Données (cache dans temp/intrus-pokedex/, jamais versionné) : CSV PokéAPI
// (espèces, types, noms français) et cartes du JCC (pokemon-tcg-data).
// Pool : générations 1 à 4 (`--gen-max 5` pour élargir), hors bébés, forme par défaut seulement, et
// seulement les Pokémon dont toutes les cartes ont la même Énergie.
// ============================================================

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { isolements, CRITERES, CRITERES_MANCHE, loadManches } from "../../services/intrus.js";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const CACHE = path.join(RACINE, "temp", "intrus-pokedex");
const CATALOGUE = path.join(RACINE, "jeux", "data", "jeux-visuels", "intrus", "intrus.json");
const IMAGES = path.join(RACINE, "jeux", "data", "jeux-visuels", "intrus", "images");
const CSV_URL = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/";
const TCG_ZIP = "https://github.com/PokemonTCG/pokemon-tcg-data/archive/refs/heads/master.zip";
const ARTWORK = (id) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;
const TAILLE_IMAGE = 220;

const ENERGIE_FR = { Grass: "Plante", Fire: "Feu", Water: "Eau", Lightning: "Électrique", Psychic: "Psy", Fighting: "Combat", Darkness: "Obscurité", Metal: "Métal", Dragon: "Dragon", Fairy: "Fée", Colorless: "Incolore" };
// Cartes écartées pour l'Énergie : variantes régionales, Obscur/Lumineux,
// Pokémon de dresseurs, δ, Téracristal, V/VMAX/VSTAR/GX, Méga, duos.
const VARIANTE = /alolan|galarian|hisuian|paldean|^dark |^light |'s |mega |δ|delta|shining|radiant|tera|gigantamax|vmax|\bv\b|vstar|-gx|&/i;

// Quotas par critère d'une génération (proportions du premier lot).
const QUOTAS = [
  ["energie+type", 6], ["energie", 7], ["type", 7], ["legendaire", 6], ["evolution", 7], ["generation", 7],
];

const args = process.argv.slice(2);
const option = (nom, defaut) => {
  const i = args.indexOf(nom);
  return i === -1 ? defaut : args[i + 1];
};
// Générations du pool (4 par défaut : Pokémon les plus connus)
const GEN_MAX = Number(option("--gen-max", 4));

async function telecharger(url, fichier) {
  if (fs.existsSync(fichier)) return;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`);
  fs.writeFileSync(fichier, Buffer.from(await res.arrayBuffer()));
}

async function chargerDonnees() {
  fs.mkdirSync(CACHE, { recursive: true });
  const csvs = ["pokemon_species", "pokemon", "pokemon_types", "pokemon_species_names", "type_names"];
  for (const f of csvs) await telecharger(`${CSV_URL}${f}.csv`, path.join(CACHE, `${f}.csv`));
  const zip = path.join(CACHE, "tcg.zip");
  await telecharger(TCG_ZIP, zip);
  const dossierTcg = path.join(CACHE, "pokemon-tcg-data-master");
  if (!fs.existsSync(dossierTcg)) execFileSync("unzip", ["-q", "-o", zip, "-d", CACHE]);

  const csv = (f) => {
    const [h, ...l] = fs.readFileSync(path.join(CACHE, `${f}.csv`), "utf8").trim().split("\n");
    const k = h.split(",");
    return l.map((x) => Object.fromEntries(x.split(",").map((v, i) => [k[i], v])));
  };

  // Énergies JCC par n° de Pokédex
  const energies = new Map();
  const dossierCartes = path.join(dossierTcg, "cards", "en");
  for (const f of fs.readdirSync(dossierCartes)) {
    for (const c of JSON.parse(fs.readFileSync(path.join(dossierCartes, f), "utf8"))) {
      if (c.supertype !== "Pokémon" || c.nationalPokedexNumbers?.length !== 1 || !c.types) continue;
      if (VARIANTE.test(c.name) || (c.subtypes || []).some((s) => /tera|team plasma/i.test(s))) continue;
      const n = String(c.nationalPokedexNumbers[0]);
      if (!energies.has(n)) energies.set(n, new Set());
      energies.get(n).add(c.types.join("+"));
    }
  }

  const especes = csv("pokemon_species");
  const parId = new Map(especes.map((s) => [s.id, s]));
  const noms = new Map(csv("pokemon_species_names").filter((n) => n.local_language_id === "5").map((n) => [n.pokemon_species_id, n.name]));
  const typesFr = new Map(csv("type_names").filter((n) => n.local_language_id === "5").map((n) => [n.type_id, n.name]));
  const defaut = new Map(csv("pokemon").filter((p) => p.is_default === "1").map((p) => [p.species_id, p.id]));
  const types = new Map();
  for (const t of csv("pokemon_types")) {
    if (!types.has(t.pokemon_id)) types.set(t.pokemon_id, []);
    types.get(t.pokemon_id).push(typesFr.get(t.type_id));
  }

  return especes
    .filter((s) => s.is_baby === "0" && Number(s.generation_id) <= GEN_MAX && energies.get(s.id)?.size === 1)
    .map((s) => ({
      id: Number(s.id),
      nom: noms.get(s.id),
      energie: ENERGIE_FR[[...energies.get(s.id)][0]],
      types: types.get(defaut.get(s.id)),
      // Évolué = évolue d'une espèce qui n'est pas un bébé (Pikachu = base)
      evolue: Boolean(s.evolves_from_species_id) && parId.get(s.evolves_from_species_id).is_baby === "0",
      legendaire: s.is_legendary === "1" || s.is_mythical === "1",
      generation: Number(s.generation_id),
      lignee: s.evolution_chain_id,
    }))
    .filter((p) => p.energie && p.nom && p.types);
}

// Masque attendu d'une manche : liste des critères qui isolent l'intrus.
const cleCriteres = (liste) => CRITERES.filter((c) => liste.includes(c)).join("+");

async function generer() {
  const cible = Number(option("--cible", 20));
  let graine = Number(option("--graine", Date.now() % 2147483647));
  const alea = () => (graine = (graine * 1103515245 + 12345) % 2147483648) / 2147483648;

  const deja = new Set((await loadManches()).flatMap((m) => m.pokemons.map((p) => p.id)));
  const pool = (await chargerDonnees()).filter((p) => !deja.has(p.id));
  const total = QUOTAS.reduce((s, [, n]) => s + n, 0);
  const utilises = new Set();
  const candidats = [];

  // Tire une manche valide pour ce critère, ou null après `essais` tirages.
  function tirer(critere, essais) {
    const attendu = cleCriteres(CRITERES_MANCHE[critere]);
    for (let essai = 0; essai < essais; essai++) {
      const tirage = new Set();
      while (tirage.size < 4) tirage.add((alea() * pool.length) | 0);
      const q = [...tirage].map((i) => pool[i]);
      if (q.some((p) => utilises.has(p.id))) continue;
      if (new Set(q.map((p) => p.lignee)).size < 4) continue; // une seule lignée par manche
      if (q.filter((p) => p.generation > 4).length > 1) continue; // au plus un Pokémon récent (--gen-max)
      if (q.filter((p) => p.legendaire).length > (critere === "legendaire" ? 1 : 0)) continue;
      const iso = isolements(q);
      const isoles = iso.map((l, i) => (l.length ? i : -1)).filter((i) => i >= 0);
      if (isoles.length !== 1 || cleCriteres(iso[isoles[0]]) !== attendu) continue;
      q.forEach((p) => utilises.add(p.id));
      return { critere, intrus: q[isoles[0]].id, pokemons: q.map(({ lignee, ...p }) => p) };
    }
    return null;
  }

  // Quotas proportionnels, puis complément tous critères jusqu'à la cible.
  for (const [critere, part] of QUOTAS) {
    const voulu = Math.max(1, Math.round((part / total) * cible));
    for (let n = 0; n < voulu; n++) {
      const m = tirer(critere, 3_000_000);
      if (!m) break;
      candidats.push(m);
    }
  }
  for (let tour = 0, echecs = 0; candidats.length < cible && echecs < QUOTAS.length; tour++) {
    const m = tirer(QUOTAS[tour % QUOTAS.length][0], 1_000_000);
    if (m) {
      candidats.push(m);
      echecs = 0;
    } else echecs++;
  }

  // Ordre mélangé : les critères ne se suivent pas par paquets.
  for (let i = candidats.length - 1; i > 0; i--) {
    const j = (alea() * (i + 1)) | 0;
    [candidats[i], candidats[j]] = [candidats[j], candidats[i]];
  }
  candidats.forEach((m, i) => (m.candidat = i + 1));

  fs.writeFileSync(path.join(CACHE, "candidats.json"), JSON.stringify(candidats, null, 2));
  const modele = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "relecture.html"), "utf8");
  fs.writeFileSync(path.join(CACHE, "relecture.html"), modele.replace("/*DONNEES*/[]", JSON.stringify(candidats)));
  console.log(`${candidats.length} candidats (pool ${pool.length} Pokémon jamais joués) : ${path.join(CACHE, "relecture.html")}`);
}

// Ajoute en fin de catalogue les candidats validés dans la page de relecture.
async function ajouter(fichierDecisions) {
  const decisions = JSON.parse(fs.readFileSync(fichierDecisions, "utf8"));
  const candidats = JSON.parse(fs.readFileSync(path.join(CACHE, "candidats.json"), "utf8"));
  const manches = await loadManches();
  const valides = decisions.filter((d) => d.decision === "valide").map((d) => candidats.find((c) => c.candidat === d.candidat));
  for (const { candidat, ...m } of valides) manches.push({ numero: manches.length + 1, ...m });
  fs.writeFileSync(CATALOGUE, JSON.stringify(manches, null, 2) + "\n");
  console.log(`${valides.length} manches ajoutées (${manches.length} au total). Ensuite : --images puis upload Blob.`);
}

async function images() {
  fs.mkdirSync(IMAGES, { recursive: true });
  const ids = [...new Set((await loadManches()).flatMap((m) => m.pokemons.map((p) => p.id)))];
  let n = 0;
  for (const id of ids) {
    const fichier = path.join(IMAGES, `${id}.png`);
    if (fs.existsSync(fichier) && !args.includes("--force")) continue;
    const res = await fetch(ARTWORK(id));
    if (!res.ok) throw new Error(`artwork ${id} : HTTP ${res.status}`);
    const b64 = Buffer.from(await res.arrayBuffer()).toString("base64");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TAILLE_IMAGE}" height="${TAILLE_IMAGE}"><image width="${TAILLE_IMAGE}" height="${TAILLE_IMAGE}" href="data:image/png;base64,${b64}"/></svg>`;
    fs.writeFileSync(fichier, new Resvg(svg).render().asPng());
    n++;
  }
  console.log(`${n} images écrites dans ${IMAGES}`);
}

if (args.includes("--images")) await images();
else if (option("--ajouter")) await ajouter(option("--ajouter"));
else await generer();
