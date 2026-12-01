import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  indexer,
  nouveauJoueur,
  capturer,
  capturesDuJour,
  capturesDemain,
  transformer,
  tirerMarche,
  echanger,
  echangeables,
  bilan,
  momentsForts,
  classement,
  memeRang,
  doubles,
  encoderBits,
  decoderBits,
  encoderDoubles,
  decoderDoubles,
  RARETES,
} from "./pokedexRules.js";
import { decodeCartes, encodeCartes, decodeCollection, encodeCollection } from "./pokedexImage.js";

const { config, pokemons } = JSON.parse(fs.readFileSync(new URL("../data/pokedex/pokedex.json", import.meta.url), "utf8"));
const index = indexer(pokemons);

// Générateur pseudo-aléatoire reproductible
function graine(n) {
  let x = n;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}

test("catalogue : 150 Pokémon répartis 65/50/30/5, Mew à part", () => {
  assert.equal(pokemons.length, 151);
  assert.deepEqual(RARETES.map((r) => index.parRarete[r].length), [65, 50, 30, 5]);
  assert.equal(index.rarete(151), "special");
  assert.deepEqual(index.parRarete.legendaire.map(index.nom), ["Artikodin", "Électhor", "Sulfura", "Dracolosse", "Mewtwo"]);
});

test("série : 3, 4 puis 5 captures ; un jour manqué en retire une", () => {
  const j = nouveauJoueur();
  const nb = (jour) => {
    const prises = capturer(j, jour, index, config, graine(jour));
    return prises ? prises.length : 0;
  };
  assert.equal(nb(1), 3);
  assert.equal(nb(1), 0, "une capture par jour");
  assert.equal(nb(2), 4);
  assert.equal(nb(3), 5);
  assert.equal(capturesDemain(j, 3, config), 5);
  assert.equal(nb(4), 5);
  // Jour 5 manqué : 4 au jour 6 ; jours 7 et 8 manqués : 3 au jour 9
  assert.equal(capturesDuJour(j, 6, config), 4);
  assert.equal(nb(6), 4);
  assert.equal(capturesDuJour(j, 9, config), 3);
  assert.equal(capturesDemain(j, 9, config), 4);
});

test("Transformer : 3 doubles de même rareté, vers un Pokémon manquant, jamais vers légendaire", () => {
  const j = nouveauJoueur();
  j.c[15] = 3; // Roucool ×3 : 2 doubles
  assert.equal(transformer(j, index, "commun", config).statut, "pas_assez");
  j.c[18] = 2; // Rattata ×2 : 3 doubles en tout
  const r = transformer(j, index, "commun", config, graine(3));
  assert.equal(r.statut, "ok");
  assert.equal(index.rarete(r.id), "peu_commun");
  assert.ok(r.nouveau);
  assert.equal(doubles(j, index, "commun"), 0);
  assert.equal(j.c[15], 1, "le Pokémon le plus en exemplaires part d'abord");
  j.c[2] = 5; // Florizarre ×5
  assert.equal(transformer(j, index, "rare", config).statut, "interdit");
  // Tous les rares possédés : un double de rare
  for (const id of index.parRarete.rare) j.c[id - 1] = Math.max(1, j.c[id - 1]);
  j.c[1] = 4; // Herbizarre ×4
  const r2 = transformer(j, index, "peu_commun", config, graine(5));
  assert.equal(index.rarete(r2.id), "rare");
  assert.equal(r2.nouveau, false);
});

test("marché : 5 Pokémon distincts, au moins un par rareté ; échange d'un double de même rareté", () => {
  const marche = tirerMarche(index, config, graine(7));
  assert.equal(new Set(marche).size, 5);
  for (const r of RARETES) assert.ok(marche.some((id) => index.rarete(id) === r), r);
  const j = nouveauJoueur();
  const commun = marche.find((id) => index.rarete(id) === "commun");
  assert.equal(echanger(j, 1, index, marche, commun).statut, "pas_de_double");
  assert.deepEqual(echangeables(j, index, marche), []);
  j.c[index.parRarete.commun.find((id) => !marche.includes(id)) - 1] = 2;
  assert.deepEqual(echangeables(j, index, marche), marche.filter((id) => index.rarete(id) === "commun"));
  assert.equal(echanger(j, 1, index, marche, 151).statut, "absent");
  assert.equal(echanger(j, 1, index, marche, commun).statut, "ok");
  assert.equal(echanger(j, 1, index, marche, commun).statut, "deja", "un échange par jour");
  assert.equal(echanger(j, 2, index, marche, commun).statut, "possede");
});

test("moments forts : premier légendaire, première rare, palier 100, plus qu'un Pokémon", () => {
  const j = nouveauJoueur();
  for (let id = 1; id <= 99; id++) j.c[id - 1] = 1;
  const avant = bilan(j, index);
  j.c[143] = 1; // Artikodin (100e)
  const m = momentsForts(avant, bilan(j, index), [144], j, index);
  assert.ok(m.lignes.includes("🟡 **Ton premier légendaire : Artikodin !**"));
  assert.ok(m.lignes.includes("🎉 **100/150 !**"));
  assert.deepEqual(m.evenements.map((e) => e.type), ["legendaire", "palier"]);

  const k = nouveauJoueur();
  for (let id = 1; id <= 150; id++) if (id !== 150 && id !== 3) k.c[id - 1] = 1;
  const avant2 = bilan(k, index);
  k.c[2] = 1; // Florizarre : 149/150, il manque Mewtwo
  const m2 = momentsForts(avant2, bilan(k, index), [3], k, index);
  assert.ok(m2.lignes.includes("⏳ **Plus qu'un Pokémon : Mewtwo !**"));
  assert.ok(m2.lignes.includes("🏅 **Tous les rares sont à toi (30/30) !**"));

  const v = nouveauJoueur();
  const avant3 = bilan(v, index);
  v.c[2] = 1;
  assert.ok(momentsForts(avant3, bilan(v, index), [3], v, index).lignes.includes("🔵 **Ta première rare !**"));
});

test("classement : total puis légendaires, ex aequo", () => {
  const r = classement([
    { username: "B", total: 50, legendaires: 1 },
    { username: "A", total: 50, legendaires: 1 },
    { username: "C", total: 50, legendaires: 2 },
    { username: "D", total: 80, legendaires: 0 },
  ]);
  assert.deepEqual(r.map((e) => e.username), ["D", "C", "A", "B"]);
  assert.ok(memeRang(r[2], r[3]));
});

test("encodages des images : collection et cartes, aller-retour et refus", () => {
  const j = nouveauJoueur("Sacha");
  j.c[0] = 1;
  j.c[24] = 3;
  j.c[150] = 1;
  const bits = decoderBits(encoderBits(j));
  assert.equal(bits.filter(Boolean).length, 3);
  assert.ok(bits[0] && bits[24] && bits[150]);
  const d = decoderDoubles(encoderDoubles(j));
  assert.equal(d[24], 2);
  assert.equal(d[0], 0);
  assert.equal(decoderDoubles("12"), null);
  const c = decodeCollection(encodeCollection({ bits: encoderBits(j), doubles: encoderDoubles(j), nom: "Sacha" }));
  assert.equal(c.nom, "Sacha");
  assert.equal(c.doubles[24], 2);
  assert.equal(decodeCollection("n'importe quoi"), null);
  const cartes = [{ id: 25, etat: "nouveau" }, { id: 16, etat: "double" }, { id: 150, etat: "neutre" }];
  assert.deepEqual(decodeCartes(encodeCartes(cartes)), cartes);
  assert.equal(decodeCartes("0n"), null);
  assert.equal(decodeCartes("1n-2n-3n-4n-5n-6n"), null);
});
