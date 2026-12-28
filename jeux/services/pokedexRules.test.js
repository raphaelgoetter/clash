import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  indexer,
  nouveauJoueur,
  capturer,
  capturesDuJour,
  capturesDemain,
  bonusCollectif,
  prochainPalierCollectif,
  transformer,
  tirerMarche,
  echanger,
  echangeables,
  echangesActifs,
  echangerAvecJoueur,
  offresEchange,
  serieActuelle,
  estPalierSerie,
  recompenseSerie,
  possede,
  titreDresseur,
  favoriDe,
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
  tenterChance,
  tirerManquant,
  chanceDisponible,
  ligneManquants,
  estJourLegendaire,
  estJourChance,
  estJourRareGaranti,
  estJourChanceGarantie,
  estJourCadeau,
  bonusDebut,
  capturesEnPlus,
  cadeauDisponible,
  ouvrirCadeau,
  dateParis,
  dateDuJour,
  estJourSkinsAugmentes,
  configSkinsDuJour,
  chanceSurDuJour,
  poidsDuJour,
  poidsDuJoueur,
  BADGES,
  badgesObtenus,
  compterDetenteurs,
  plusRares,
  tirerSkin,
  tirerSkins,
  skinDe,
  tirerElu,
  tirageDisponible,
  recompenseTirage,
  noterCadeauxSkin,
  cadeauSkinEnAttente,
  ouvrirCadeauSkin,
  listeSkins,
  encoderSkins,
  decoderSkins,
} from "./pokedexRules.js";
import { MAX_CARTES, decodeCartes, encodeCartes, decodeCollection, encodeCollection, encodeVitrine, decodeVitrine, buildVitrineSvg, buildCartesSvg, buildCollectionSvg, emballerArtworks, deballerArtworks } from "./pokedexImage.js";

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

test("bonus collectif : +1 à 20 collectionneurs, +2 à 30, hors série", () => {
  assert.equal(bonusCollectif(19, config), 0);
  assert.equal(bonusCollectif(20, config), 1);
  assert.equal(bonusCollectif(29, config), 1);
  assert.equal(bonusCollectif(30, config), 2);
  assert.equal(bonusCollectif(50, {}), 0, "sans palier configuré");
  assert.deepEqual(prochainPalierCollectif(5, config), { seuil: 20, captures: 1 });
  assert.deepEqual(prochainPalierCollectif(20, config), { seuil: 30, captures: 2 });
  assert.equal(prochainPalierCollectif(30, config), null);
  const j = nouveauJoueur();
  assert.equal(capturesDuJour(j, 1, config, 2), 5);
  assert.equal(capturer(j, 1, index, config, graine(1), 2).length, 5);
  // La série ne garde pas le bonus collectif : 4 le lendemain sans bonus
  assert.equal(capturesDemain(j, 1, config), 4);
  assert.equal(capturer(j, 2, index, config, graine(2)).length, 4);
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

test("marché : 6 Pokémon distincts, au moins un par rareté ; échange d'un double de même rareté", () => {
  const marche = tirerMarche(index, config, graine(7));
  assert.equal(new Set(marche).size, config.marche_taille);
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

test("moments forts : premier légendaire, première rare, paliers, collection complète, plus qu'un Pokémon", () => {
  const j = nouveauJoueur();
  for (let id = 1; id <= 99; id++) j.c[id - 1] = 1;
  const avant = bilan(j, index);
  j.c[143] = 1; // Artikodin (100e)
  const m = momentsForts(avant, bilan(j, index), [144], j, index);
  assert.ok(m.lignes.includes("🟡 **Ton premier légendaire : Artikodin !**"));
  assert.ok(m.lignes.includes("🏅 **Bravo : tu viens de remporter le badge « Premier légendaire » !**"));
  assert.ok(m.lignes.includes("🏅 **Bravo : tu viens de remporter le badge « 100 Pokémon collectés » !**"));
  assert.ok(!m.lignes.some((l) => l.includes("50 Pokémon")), "badge déjà obtenu : pas de message");
  assert.deepEqual(m.evenements.map((e) => e.type), ["legendaire", "palier"]);

  const k = nouveauJoueur();
  for (let id = 1; id <= 150; id++) if (id !== 150 && id !== 3) k.c[id - 1] = 1;
  const avant2 = bilan(k, index);
  k.c[2] = 1; // Florizarre : 149/150, il manque Mewtwo
  const m2 = momentsForts(avant2, bilan(k, index), [3], k, index);
  assert.ok(m2.lignes.includes("⏳ **Plus qu'un Pokémon : Mewtwo !**"));
  assert.ok(m2.lignes.includes("🏅 **Bravo : tu viens de remporter le badge « Tous les rares » !**"));
  assert.deepEqual(m2.evenements, [{ type: "complete", rarete: "rare" }, { type: "presque", id: 150 }]);
  // Paliers 50 et 140 aussi dans le récap
  const p = nouveauJoueur();
  for (let id = 1; id <= 49; id++) p.c[id - 1] = 1;
  const avant4 = bilan(p, index);
  p.c[49] = 1;
  assert.deepEqual(momentsForts(avant4, bilan(p, index), [50], p, index).evenements, [{ type: "palier", valeur: 50 }]);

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
  const cartes = [{ id: 25, etat: "nouveau", skin: null }, { id: 16, etat: "double", skin: "shiny" }, { id: 150, etat: "neutre", skin: "dore" }];
  assert.equal(encodeCartes(cartes), "25n-16ds-150xo");
  assert.deepEqual(decodeCartes(encodeCartes(cartes)), cartes);
  assert.equal(decodeCartes("0n"), null);
  assert.equal(decodeCartes("25nz"), null, "code de skin inconnu");
  // Plus grosse capture possible : base + série max + palier collectif max
  const maxCapture = config.captures_base + config.bonus_serie_max + Math.max(0, ...config.bonus_collectif.map((p) => p.captures));
  assert.ok(maxCapture <= MAX_CARTES);
  const grosse = Array.from({ length: maxCapture }, (_, i) => ({ id: i + 1, etat: "nouveau", skin: null }));
  assert.deepEqual(decodeCartes(encodeCartes(grosse)), grosse);
  assert.equal(decodeCartes(Array.from({ length: MAX_CARTES + 1 }, (_, i) => `${i + 1}n`).join("-")), null);
});

test("vitrine : badges déduits de la collection, dans l'ordre d'affichage", () => {
  const j = nouveauJoueur("Sacha");
  assert.deepEqual(badgesObtenus(bilan(j, index)), []);
  for (const id of index.parRarete.commun) j.c[id - 1] = 1;
  j.c[index.parRarete.legendaire[0] - 1] = 1;
  assert.deepEqual(badgesObtenus(bilan(j, index)), ["premier_legendaire", "palier_50", "complet_commun"]);
  for (const r of ["peu_commun", "rare", "legendaire"]) for (const id of index.parRarete[r]) j.c[id - 1] = 1;
  assert.deepEqual(badgesObtenus(bilan(j, index)), BADGES.filter((b) => b !== "premier_skin"), "collection complète sans skin");
  j.s = { 16: "shiny" };
  assert.deepEqual(badgesObtenus(bilan(j, index)), BADGES, "avec un skin : tous les badges");
  assert.equal(BADGES.at(-1), "premier_skin", "ajout en fin de liste : lettres de la vitrine inchangées");
});

test("vitrine : Mew, puis rareté, puis les moins détenus, puis n°", () => {
  const [l1, l2] = index.parRarete.legendaire;
  const [r1, r2] = index.parRarete.rare;
  const c1 = index.parRarete.commun[0];
  const j = nouveauJoueur("Sacha");
  for (const id of [c1, r1, r2, l1, l2, 151]) j.c[id - 1] = 1;
  // l2 et r2 détenus par un seul joueur, l1 et r1 par trois
  const autre = nouveauJoueur("Ondine");
  for (const id of [l1, r1]) autre.c[id - 1] = 1;
  const detenteurs = compterDetenteurs([j, autre, autre]);
  assert.equal(detenteurs[l1 - 1], 3);
  assert.deepEqual(plusRares(j, index, detenteurs), [151, l2, l1, r2, r1, c1]);
  assert.deepEqual(plusRares(j, index, compterDetenteurs([j])), [151, l1, l2, r1, r2, c1], "à égalité de détenteurs : par n°");
});

test("jour légendaire : tous les 10 jours, légendaire à 5 % pris sur les communs", () => {
  assert.deepEqual([9, 10, 11, 20, 30].map((j) => estJourLegendaire(j, config)), [false, true, false, true, true]);
  assert.equal(poidsDuJour(9, config), config.poids);
  const p = poidsDuJour(10, config);
  assert.equal(p.legendaire, 5);
  assert.equal(p.commun, config.poids.commun - 4);
  assert.equal(Object.values(p).reduce((a, b) => a + b, 0), 100, "total inchangé");
  // Tirage juste sous 100 % : légendaire seulement si son poids compte
  const j = nouveauJoueur();
  const rngLeg = () => 0.97;
  assert.ok(capturer(j, 10, index, config, rngLeg).every((c) => index.rarete(c.id) === "legendaire"), "jour légendaire : 97e centile = légendaire");
  const k = nouveauJoueur();
  assert.ok(capturer(k, 9, index, config, rngLeg).every((c) => index.rarete(c.id) === "rare"), "jour normal : 97e centile = rare");
  // Chance : rareté du manquant tirée avec les poids du jour
  const suite = () => { const t = [0.1, 0.97, 0.5]; let i = 0; return () => t[Math.min(i++, t.length - 1)]; };
  assert.equal(index.rarete(tenterChance(nouveauJoueur(), 10, index, config, suite()).id), "legendaire");
  assert.equal(index.rarete(tenterChance(nouveauJoueur(), 9, index, config, suite()).id), "rare");
});

test("rareté complète : la moitié de son poids passe aux raretés incomplètes", () => {
  assert.equal(config.report_rarete_complete, 0.5);
  const j = nouveauJoueur();
  assert.deepEqual(poidsDuJoueur(j, 9, index, config), config.poids, "aucune rareté complète : poids du jour");
  for (const id of index.parRarete.commun) j.c[id - 1] = 1;
  const p = poidsDuJoueur(j, 9, index, config);
  // Communs 70 → 35 ; 35 répartis au prorata de 22/7/1 (total 30)
  assert.equal(p.commun, 35);
  assert.ok(Math.abs(p.peu_commun - (22 + (35 * 22) / 30)) < 1e-9);
  assert.ok(Math.abs(p.rare - (7 + (35 * 7) / 30)) < 1e-9);
  assert.ok(Math.abs(p.legendaire - (1 + 35 / 30)) < 1e-9);
  assert.ok(Math.abs(Object.values(p).reduce((a, b) => a + b, 0) - 100) < 1e-9, "total inchangé");
  // Jour légendaire : report calculé sur les poids du jour (66/22/7/5)
  const l = poidsDuJoueur(j, 10, index, config);
  assert.equal(l.commun, 33);
  assert.ok(Math.abs(l.legendaire - (5 + (33 * 5) / 34)) < 1e-9);
  // Deux raretés complètes : chacune cède la moitié
  for (const id of index.parRarete.peu_commun) j.c[id - 1] = 1;
  const d = poidsDuJoueur(j, 9, index, config);
  assert.equal(d.commun, 35);
  assert.equal(d.peu_commun, 11);
  assert.ok(Math.abs(d.rare - (7 + (46 * 7) / 8)) < 1e-9);
  // Sans la clé : poids du jour
  assert.deepEqual(poidsDuJoueur(j, 9, index, { ...config, report_rarete_complete: undefined }), config.poids);
  // Capture : le 45e centile (commun d'ordinaire) tombe sur un peu commun
  const k = nouveauJoueur();
  for (const id of index.parRarete.commun) k.c[id - 1] = 1;
  assert.ok(capturer(k, 9, index, config, () => 0.45).every((c) => index.rarete(c.id) === "peu_commun"));
  assert.ok(capturer(nouveauJoueur(), 9, index, config, () => 0.45).every((c) => index.rarete(c.id) === "commun"));
});

test("panneau : manquants listés par rareté à partir de 10", () => {
  const j = nouveauJoueur();
  for (let id = 1; id <= 150; id++) j.c[id - 1] = 1;
  assert.equal(ligneManquants(j, index), null, "complet : rien");
  const [c1, c2] = index.parRarete.commun;
  const r1 = index.parRarete.rare[0];
  for (const id of [c1, c2, r1]) j.c[id - 1] = 0;
  assert.equal(ligneManquants(j, index), `${index.nom(c1)}, ${index.nom(c2)} (communs), ${index.nom(r1)} (rare)`);
  for (const id of index.parRarete.peu_commun.slice(0, 7)) j.c[id - 1] = 0;
  assert.ok(ligneManquants(j, index), "10 manquants : listés");
  j.c[index.parRarete.peu_commun[7] - 1] = 0;
  assert.equal(ligneManquants(j, index), null, "11 manquants : rien");
});

test("vitrine : encodage de l'image, aller-retour, refus et dessin", () => {
  const vitrine = { cartes: [{ id: 151, skin: null }, { id: 150, skin: "dore" }, { id: 6, skin: "shiny" }], badges: ["premier_legendaire", "palier_50", "complet_rare", "premier_skin"] };
  assert.equal(encodeVitrine(vitrine), "151-150o-6s.abgi");
  assert.deepEqual(decodeVitrine(encodeVitrine(vitrine)), { ...vitrine, favori: false });
  assert.deepEqual(decodeVitrine("25."), { cartes: [{ id: 25, skin: null }], badges: [], favori: false });
  // Favori : « f » en tête, étoile sur la première carte
  assert.equal(encodeVitrine({ ...vitrine, favori: true }), "f151-150o-6s.abgi");
  assert.equal(decodeVitrine("f25.").favori, true);
  assert.equal(decodeVitrine("g25."), null);
  const carte = [{ id: 6, etat: "neutre", nom: "Dracaufeu", rarete: "rare", dataUrl: "" }];
  assert.ok(buildVitrineSvg({ cartes: carte, favori: true }).includes("#ffd23f"));
  assert.ok(!buildVitrineSvg({ cartes: carte }).includes("#ffd23f"));
  assert.equal(decodeVitrine("25z.a"), null, "code de skin inconnu");
  assert.equal(decodeVitrine("0.a"), null);
  assert.equal(decodeVitrine("1-2-3-4-5-6.a").cartes.length, 6);
  assert.equal(decodeVitrine("1-2-3-4-5-6-7.a"), null);
  assert.equal(decodeVitrine("25.z"), null);
  const svg = buildVitrineSvg({ cartes: [{ id: 6, etat: "neutre", nom: "Dracaufeu", rarete: "rare", dataUrl: "" }], badges: BADGES });
  assert.ok(svg.includes("Badges") && svg.includes("légendaires") && svg.includes(">140<"));
  assert.ok(!buildVitrineSvg({ cartes: [{ id: 6, etat: "neutre", nom: "Dracaufeu", rarete: "rare", dataUrl: "" }] }).includes("Badges"), "sans badge : pas de titre");
});

test("Chance : une fois par jour, une sur `chance_sur`, toujours un Pokémon qui manque", () => {
  assert.equal(config.chance_sur, 3);
  const j = nouveauJoueur();
  for (let n = 1; n <= 60; n++) j.c[n - 1] = 1;
  // Tirage gagnant (rng 0) puis perdant (rng 0,99)
  const r = tenterChance(j, 4, index, config, () => 0);
  assert.equal(r.statut, "ok");
  assert.ok(r.gagne);
  assert.ok(r.id > 60 && j.c[r.id - 1] === 1, "nouveau Pokémon ajouté");
  assert.equal(chanceDisponible(j, 4), false);
  assert.equal(tenterChance(j, 4, index, config, () => 0).statut, "deja");
  const perdu = tenterChance(j, 5, index, config, () => 0.99);
  assert.deepEqual(perdu, { statut: "ok", gagne: false, id: null });
  assert.equal(j.k, 5);
  // Essais et gains comptés, pas le refus du même jour
  assert.equal(j.ce, 2);
  assert.equal(j.cg, 1);
  // Fréquence proche d'une sur trois (hors Jour de Chance)
  const rng = graine(7);
  const sansEvenement = { ...config, jour_chance: null };
  let gains = 0;
  for (let jour = 1; jour <= 3000; jour++) if (tenterChance(nouveauJoueur(), jour, index, sansEvenement, rng).gagne) gains++;
  assert.ok(gains > 900 && gains < 1100, `${gains} gains sur 3000`);
});

test("Chance : rareté pondérée parmi les raretés où il manque un Pokémon", () => {
  // Il ne manque que 2 rares et 3 légendaires : rare 7/8, légendaire 1/8
  const j = nouveauJoueur();
  for (let n = 1; n <= 150; n++) j.c[n - 1] = 1;
  const manquants = [...index.parRarete.rare.slice(0, 2), ...index.parRarete.legendaire.slice(0, 3)];
  for (const id of manquants) j.c[id - 1] = 0;
  const rng = graine(3);
  const compte = { rare: 0, legendaire: 0 };
  for (let i = 0; i < 4000; i++) {
    const id = tirerManquant(j, index, config.poids, rng);
    assert.ok(manquants.includes(id));
    compte[index.rarete(id)]++;
  }
  assert.ok(compte.legendaire > 350 && compte.legendaire < 650, `${compte.legendaire} légendaires sur 4000`);
  // Rien ne manque : aucun tirage
  for (const id of manquants) j.c[id - 1] = 1;
  assert.equal(tirerManquant(j, index, config.poids, rng), null);
});

test("Jour de Chance : jour 5 puis tous les 10 jours, une chance sur 2", () => {
  assert.deepEqual([4, 5, 6, 10, 15, 25, 35].map((j) => estJourChance(j, config)), [false, true, false, false, true, true, true]);
  assert.equal(chanceSurDuJour(5, config), 2);
  assert.equal(chanceSurDuJour(6, config), 3);
  // Tirage à 0,4 : gagnant à une sur 2, perdant à une sur 3
  const rng = () => 0.4;
  assert.ok(tenterChance(nouveauJoueur(), 5, index, config, rng).gagne);
  assert.equal(tenterChance(nouveauJoueur(), 6, index, config, rng).gagne, false);
  assert.equal(estJourChance(5, { ...config, jour_chance: undefined }), false, "sans config : jamais");
});

test("Rare garanti : jour 8 puis tous les 20 jours, première capture rare", () => {
  assert.deepEqual([7, 8, 9, 18, 28, 48].map((j) => estJourRareGaranti(j, config)), [false, true, false, false, true, true]);
  // Tirage à 0 : commun d'ordinaire, la première capture devient rare
  const rng = () => 0;
  const prises = capturer(nouveauJoueur(), 8, index, config, rng);
  assert.equal(index.rarete(prises[0].id), "rare");
  assert.ok(prises.slice(1).every((p) => index.rarete(p.id) === "commun"), "les autres captures restent tirées normalement");
  assert.ok(capturer(nouveauJoueur(), 9, index, config, rng).every((p) => index.rarete(p.id) === "commun"));
});

test("Chance 100 % : jours 13, 23 et 33, une seule Poké Ball toujours gagnante", () => {
  assert.deepEqual([12, 13, 23, 33, 43].map((j) => estJourChanceGarantie(j, config)), [false, true, true, true, false]);
  assert.equal(chanceSurDuJour(13, config), 1);
  assert.equal(chanceSurDuJour(14, config), 3);
  // Tirage le plus défavorable (0,99) : gagnant quand même
  const r = tenterChance(nouveauJoueur(), 13, index, config, () => 0.99);
  assert.ok(r.gagne && r.id);
  assert.equal(estJourChanceGarantie(13, { ...config, chance_garantie: undefined }), false, "sans config : jamais");
});

test("Skins augmentés : jours 17, 27 et 37, taux multipliés par 5", () => {
  assert.deepEqual([16, 17, 27, 37, 47].map((j) => estJourSkinsAugmentes(j, config)), [false, true, true, true, false]);
  assert.deepEqual(configSkinsDuJour(17, config).skins, { shiny: 1.5, dore: 0.25 });
  assert.equal(configSkinsDuJour(18, config), config, "hors événement : config inchangée");
  // Tirage à 1 % : rien d'ordinaire, Shiny un jour Skins augmentés
  const rng = () => 0.01;
  assert.deepEqual(tirerSkins(nouveauJoueur(), [1], config, rng), []);
  assert.deepEqual(tirerSkins(nouveauJoueur(), [1], configSkinsDuJour(17, config), rng), [{ id: 1, skin: "shiny" }]);
});

test("événements : jamais deux le même jour, les ponctuels 3 fois entre les jours 1 et 40", () => {
  const tous = [estJourLegendaire, estJourChance, estJourRareGaranti, estJourChanceGarantie, estJourSkinsAugmentes];
  for (let j = 1; j <= 200; j++) assert.ok(tous.filter((f) => f(j, config)).length <= 1, `jour ${j}`);
  for (const f of [estJourChanceGarantie, estJourSkinsAugmentes]) {
    const jours = Array.from({ length: 200 }, (_, i) => i + 1).filter((j) => f(j, config));
    assert.equal(jours.length, 3);
    assert.ok(jours.every((j) => j >= 1 && j <= 40));
  }
});

test("début de partie : +20, +15, +10, +10, +5, +5 de J1 à J6, figé dans l'état", () => {
  assert.deepEqual(config.debut_riche, [20, 15, 10, 10, 5, 5]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((j) => bonusDebut(j, config.debut_riche)), [0, 20, 15, 10, 10, 5, 5, 0]);
  assert.equal(bonusDebut(1, null), 0, "manche lancée sans début de partie : rien");
  assert.equal(capturesEnPlus({ jour: 2, debut: config.debut_riche, collectif: { captures: 1 } }), 16, "cumulé au bonus collectif");
  assert.equal(capturesEnPlus({ jour: 7, collectif: { captures: 1 } }), 1, "manche en cours sans `debut` : bonus collectif seul");
  assert.equal(capturesEnPlus(null), 0);
  // Hors série : 3 + 20 le premier jour, 4 + 15 le lendemain, puis 5
  const j = nouveauJoueur();
  assert.equal(capturer(j, 1, index, config, Math.random, bonusDebut(1, config.debut_riche)).length, 23);
  assert.equal(j.b, 1);
  assert.equal(capturer(j, 2, index, config, Math.random, bonusDebut(2, config.debut_riche)).length, 19);
  assert.equal(capturer(j, 7, index, config, Math.random, bonusDebut(7, config.debut_riche)).length, 3, "série cassée, plus de bonus de début");
});

test("cadeau de Noël : dates de décembre 2026 seulement, jamais dans une autre manche", () => {
  assert.deepEqual(config.cadeau_noel, { dates: ["2026-12-25", "2026-12-26"], manquants: 25 });
  assert.ok(config.cadeau_noel.dates.every((d) => d.startsWith("2026-12-")), "événement exceptionnel : jamais de date récurrente");
  assert.deepEqual(["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2027-12-25"].map((d) => estJourCadeau(d, config)), [false, true, true, false, false]);
  assert.equal(estJourCadeau(null, config), false);
  assert.equal(estJourCadeau("2026-12-25", { ...config, cadeau_noel: undefined }), false, "sans config : jamais");
  // Date à Paris de la publication : 8h10 le 25 (7h10 UTC), minuit et demi le 26 (23h30 UTC la veille)
  assert.equal(dateParis(Date.parse("2026-12-25T07:10:00Z")), "2026-12-25");
  assert.equal(dateParis(Date.parse("2026-12-25T23:30:00Z")), "2026-12-26");
  assert.equal(dateDuJour({ publishedAt: "2026-12-25T07:10:00.000Z" }), "2026-12-25");
  assert.equal(dateDuJour({}), null);
});

test("cadeau de Noël : 25 Pokémon manquants distincts, au hasard parmi tous les manquants, une seule fois", () => {
  const j = nouveauJoueur();
  for (let n = 1; n <= 100; n++) j.c[n - 1] = 1;
  assert.ok(cadeauDisponible(j, "2026-12-25", config));
  assert.equal(ouvrirCadeau(j, "2026-12-24", index, config).statut, "indisponible");
  const r = ouvrirCadeau(j, "2026-12-25", index, config, graine(7));
  assert.equal(r.statut, "ok");
  assert.equal(r.ids.length, 25);
  assert.equal(new Set(r.ids).size, 25, "jamais deux fois le même");
  assert.ok(r.ids.every((id) => id > 100 && id <= 150 && j.c[id - 1] === 1), "seulement des manquants, ajoutés à la collection");
  assert.ok(r.ids.every((id, i) => i === 0 || RARETES.indexOf(index.rarete(r.ids[i - 1])) >= RARETES.indexOf(index.rarete(id))), "du plus rare au plus commun");
  assert.equal(j.cn, "2026-12-25");
  assert.equal(cadeauDisponible(j, "2026-12-26", config), false, "un seul cadeau par joueur");
  assert.equal(ouvrirCadeau(j, "2026-12-26", index, config).statut, "deja");
  // Tirage le plus défavorable (0,99) : toujours en fin de liste des manquants, donc légendaires compris
  const k = nouveauJoueur();
  for (let n = 1; n <= 149; n++) k.c[n - 1] = 1;
  const fin = ouvrirCadeau(k, "2026-12-26", index, config, () => 0.99);
  assert.deepEqual(fin.ids, [150], "moins de 25 manquants : tous offerts");
});

test("skins : tirage par carte, le plus rare l'emporte, jamais de recul", () => {
  // 0,05 % Doré puis 0,3 % Shiny (config.skins)
  assert.equal(tirerSkin(config, () => 0), "dore");
  assert.equal(tirerSkin(config, () => 0.0004), "dore");
  assert.equal(tirerSkin(config, () => 0.0006), "shiny");
  assert.equal(tirerSkin(config, () => 0.0034), "shiny");
  assert.equal(tirerSkin(config, () => 0.0036), null);
  assert.equal(tirerSkin({}, () => 0), null, "sans config : aucun skin");
  const j = nouveauJoueur();
  assert.deepEqual(tirerSkins(j, [25], config, () => 0.001), [{ id: 25, skin: "shiny" }]);
  assert.deepEqual(tirerSkins(j, [25], config, () => 0.001), [], "même skin : rien de neuf");
  assert.deepEqual(tirerSkins(j, [25], config, () => 0), [{ id: 25, skin: "dore" }], "Shiny → Doré");
  assert.deepEqual(tirerSkins(j, [25], config, () => 0.001), [], "Doré ne recule pas");
  assert.equal(skinDe(j, 25), "dore");
});

test("skins : attachés au Pokémon, gardés par Transformer et le marché", () => {
  const j = nouveauJoueur();
  for (const id of index.parRarete.commun.slice(0, 3)) j.c[id - 1] = 2;
  j.s = { [index.parRarete.commun[0]]: "dore" };
  assert.equal(transformer(j, index, "commun", config).statut, "ok");
  assert.equal(skinDe(j, index.parRarete.commun[0]), "dore");
});

test("skins : moments forts, badge Premier skin, vitrine et encodage", () => {
  const j = nouveauJoueur();
  j.c[24] = 1;
  const avant = bilan(j, index);
  const gagnes = tirerSkins(j, [25], config, () => 0);
  const m = momentsForts(avant, bilan(j, index), [], j, index, gagnes);
  assert.deepEqual(m.lignes, ["👑 **Skin Doré : Pikachu !**", "🏅 **Bravo : tu viens de remporter le badge « Premier skin » !**"]);
  assert.deepEqual(m.evenements, [{ type: "skin", id: 25, skin: "dore" }]);
  // Vitrine : Mew, puis les skins (Doré, puis Shiny), puis la rareté
  const v = nouveauJoueur();
  const [l1] = index.parRarete.legendaire;
  for (const id of [16, 19, l1, 151]) v.c[id - 1] = 1;
  v.s = { 16: "shiny", 19: "dore" };
  assert.deepEqual(plusRares(v, index, compterDetenteurs([v])), [151, 19, 16, l1]);
  assert.deepEqual(listeSkins(v), [{ id: 19, skin: "dore" }, { id: 16, skin: "shiny" }]);
  // Collection : aller-retour et dessin
  assert.equal(encoderSkins(v), "19o-16s");
  const skins = decoderSkins(encoderSkins(v));
  assert.equal(skins[18], "dore");
  assert.equal(skins[15], "shiny");
  assert.equal(skins[0], null);
  assert.equal(decoderSkins("19z"), null);
  assert.ok(decoderSkins("").every((k) => k === null));
  const c = decodeCollection(encodeCollection({ bits: encoderBits(v), doubles: encoderDoubles(v), skins: encoderSkins(v), nom: "Sacha" }));
  assert.equal(c.skins[18], "dore");
  const raretes = Object.fromEntries(pokemons.map((p) => [p.id, p.rarete]));
  const svg = buildCollectionSvg({ ...c, raretes, planche: "", silhouettes: "", mew: "" });
  assert.ok(svg.includes("skin-arc") && svg.includes("#fbbf24"), "contours des skins");
  // Ancienne URL sans skins : aucun
  assert.ok(decodeCollection(encodeCollection({ bits: encoderBits(v), doubles: encoderDoubles(v), nom: "Sacha" })).skins.every((k) => k === null));
  // Cartes : skin dessiné, jamais grisé
  const carte = buildCartesSvg([{ id: 25, etat: "double", skin: "dore", nom: "Pikachu", rarete: "commun", dataUrl: "" }]);
  assert.ok(carte.includes("url(#skin-or)") && !carte.includes('opacity="0.4"'));
  assert.ok(!buildCartesSvg([{ id: 25, etat: "double", nom: "Pikachu", rarete: "commun", dataUrl: "" }]).includes("skin-"), "sans skin : aucun dégradé");
  assert.ok(carte.includes("url(#skin-or-halo)") && carte.includes("skin-or-halo"), "Doré : halo derrière l'artwork");
});

test("artworks Shiny : fichier groupé, emballé puis déballé à l'identique", () => {
  const pngs = new Map([
    [1, Buffer.from([1, 2, 3])],
    [25, Buffer.from("pikachu")],
    [150, Buffer.alloc(0)],
  ]);
  const lot = deballerArtworks(emballerArtworks(pngs));
  assert.deepEqual([...lot.keys()], [1, 25, 150]);
  for (const [id, png] of pngs) assert.ok(lot.get(id).equals(png), `n°${id}`);
});

test("Échanges : à partir du jour 15", () => {
  assert.deepEqual([14, 15, 30].map((j) => echangesActifs(j, config)), [false, true, true]);
  assert.equal(echangesActifs(20, { ...config, echanges: undefined }), false, "sans config : jamais");
});

test("Échanges : doubles des joueurs d'abord (plus rares en tête), puis marché jusqu'à 6", () => {
  const [c1, c2, c3, c4, c5, c6] = index.parRarete.commun;
  const [l1, l2] = index.parRarete.legendaire;
  const p1 = index.parRarete.peu_commun[0];
  const moi = nouveauJoueur();
  moi.c[c1 - 1] = 3;
  moi.c[l1 - 1] = 2;
  const avec = (exemplairesParId, champs = {}) => {
    const j = { ...nouveauJoueur(), ...champs };
    for (const [id, n] of exemplairesParId) j.c[id - 1] = n;
    return j;
  };
  const autres = [
    { discordId: "a", joueur: avec([[c2, 2]]) },
    { discordId: "b", joueur: avec([[c2, 3]]) }, // plus d'exemplaires que « a » : choisi pour c2
    { discordId: "c", joueur: avec([[l2, 2]]) }, // légendaires compris
    { discordId: "d", joueur: avec([[c3, 2]], { r: 15 }) }, // a déjà subi un échange aujourd'hui
    { discordId: "e", joueur: avec([[c3, 2], [c1, 1]]) }, // a déjà c1 : rien à lui donner
  ];
  const marche = [c3, c4, c5, c6, p1];
  assert.deepEqual(offresEchange(moi, autres, index, marche, config, 15), [
    { id: l2, de: "c" },
    { id: c2, de: "b" },
    { id: c3, de: null },
    { id: c4, de: null },
    { id: c5, de: null },
    { id: c6, de: null },
  ]);
  // Le lendemain, « d » est de nouveau disponible : c3 vient de lui
  assert.deepEqual(offresEchange(moi, autres, index, marche, config, 16)[2], { id: c3, de: "d" });
});

test("Échanges : un double qui manque à l'autre, un fait et un subi par jour", () => {
  const [c1, c2, c3] = index.parRarete.commun;
  const moi = nouveauJoueur();
  moi.c[c1 - 1] = 3;
  const autre = nouveauJoueur();
  autre.c[c2 - 1] = 2;
  autre.c[c3 - 1] = 1;
  assert.equal(echangerAvecJoueur(moi, autre, 15, index, c3).statut, "indisponible", "jamais le dernier exemplaire");
  assert.deepEqual(echangerAvecJoueur(moi, autre, 15, index, c2), { statut: "ok", donne: c1, id: c2 });
  assert.deepEqual([moi.c[c1 - 1], moi.c[c2 - 1], autre.c[c1 - 1], autre.c[c2 - 1]], [2, 1, 1, 1]);
  assert.equal(moi.m, 15);
  assert.equal(autre.r, 15);
  assert.equal(echangerAvecJoueur(moi, autre, 15, index, c3).statut, "deja");
  // Un troisième joueur ne peut plus échanger avec « autre » aujourd'hui
  const tiers = nouveauJoueur();
  tiers.c[c3 - 1] = 0;
  tiers.c[index.parRarete.commun[5] - 1] = 2;
  autre.c[c2 - 1] = 2;
  assert.equal(echangerAvecJoueur(tiers, autre, 15, index, c2).statut, "indisponible");
  assert.equal(echangerAvecJoueur(tiers, autre, 16, index, c2).statut, "ok");
  // Rien à donner qui manque à l'autre
  const plein = nouveauJoueur();
  plein.c[c2 - 1] = 2;
  plein.c[c1 - 1] = 1;
  const sansDouble = nouveauJoueur();
  sansDouble.c[c1 - 1] = 2;
  assert.equal(echangerAvecJoueur(sansDouble, plein, 15, index, c2).statut, "pas_de_double");
});

test("série : jours de capture d'affilée, record conservé, cassée après un jour manqué", () => {
  const j = nouveauJoueur();
  for (const jour of [1, 2, 3]) capturer(j, jour, index, config, () => 0);
  assert.deepEqual([j.sr, j.sm], [3, 3]);
  assert.equal(serieActuelle(j, 3), 3);
  assert.equal(serieActuelle(j, 4), 3, "pas encore joué aujourd'hui : série intacte");
  assert.equal(serieActuelle(j, 5), 0, "hier manqué : série cassée");
  capturer(j, 5, index, config, () => 0);
  assert.deepEqual([j.sr, j.sm], [1, 3]);
});

test("tirage au sort : élu au hasard parmi les joueurs de la veille, bonus le jour même, double possible, cumulable avec le palier", () => {
  assert.equal(tirerElu([], () => 0), null, "personne hier : pas de tirage");
  assert.equal(tirerElu(["a", "b", "c"], () => 0.99), "c");
  // Vrai aléatoire : le même joueur peut être tiré plusieurs jours de suite
  assert.deepEqual([0.1, 0.2, 0.3].map((x) => tirerElu(["a", "b", "c"], () => x)), ["a", "a", "a"]);
  const state = { jour: 5, tirage: { discordId: "42", username: "Sacha" } };
  const j = nouveauJoueur();
  assert.equal(tirageDisponible(j, state, "42"), true);
  assert.equal(tirageDisponible(j, state, "7"), false, "seulement l'élu");
  assert.equal(tirageDisponible(j, { jour: 5, tirage: null }, "42"), false);
  // Parmi les 150, aux poids du jour : un double est possible
  j.c = j.c.map((_, i) => (i < 150 ? 1 : 0));
  const { id, nouveau } = recompenseTirage(j, 5, index, config, () => 0);
  assert.equal(nouveau, false, "double");
  assert.equal(j.c[id - 1], 2);
  assert.equal(tirageDisponible(j, state, "42"), false, "reçu une seule fois");
  assert.equal(tirageDisponible(j, { ...state, jour: 6 }, "42"), true, "réélu le lendemain : nouveau bonus");
  // Cumulable avec le palier de série : le bonus ne touche pas à la série
  const serie = nouveauJoueur();
  for (let jour = 1; jour <= 10; jour++) capturer(serie, jour, index, config, graine(jour));
  recompenseTirage(serie, 10, index, config, graine(99));
  assert.notEqual(recompenseSerie(serie, 10, index, config, graine(10)), null, "palier toujours servi");
});

test("cadeau de skin : un cadeau par skin gagné, N Pokémon aux poids du jour, doubles possibles, sans skin", () => {
  assert.deepEqual(config.cadeau_skin, { shiny: 5, dore: 15 });
  const j = nouveauJoueur();
  assert.equal(cadeauSkinEnAttente(j), null);
  assert.deepEqual(ouvrirCadeauSkin(j, 3, index, config, () => 0), { statut: "aucun" });
  assert.deepEqual(noterCadeauxSkin(j, [], config), []);
  assert.equal(j.ks, undefined, "rien à noter : pas de champ");
  noterCadeauxSkin(j, [{ id: 25, skin: "shiny" }, { id: 4, skin: "dore" }], config);
  assert.deepEqual(cadeauSkinEnAttente(j), { id: 25, skin: "shiny" }, "dans l'ordre d'obtention");
  // rng 0 : toujours le même commun, donc un nouveau puis des doubles
  const shiny = ouvrirCadeauSkin(j, 3, index, config, () => 0);
  assert.equal(shiny.statut, "ok");
  assert.deepEqual([shiny.id, shiny.skin, shiny.prises.length], [25, "shiny", 5]);
  assert.deepEqual(shiny.prises.map((p) => p.nouveau), [true, false, false, false, false]);
  assert.equal(j.c[shiny.prises[0].id - 1], 5);
  assert.equal(j.s, undefined, "aucun tirage de skin");
  const dore = ouvrirCadeauSkin(j, 3, index, config, graine(7));
  assert.deepEqual([dore.skin, dore.prises.length], ["dore", 15]);
  assert.equal(j.ks, undefined, "plus rien en attente");
  // Sans config : aucun cadeau
  const sans = nouveauJoueur();
  noterCadeauxSkin(sans, [{ id: 25, skin: "shiny" }], { ...config, cadeau_skin: undefined });
  assert.equal(cadeauSkinEnAttente(sans), null);
});

test("palier de série : un Pokémon manquant tous les 10 jours de capture d'affilée", () => {
  assert.deepEqual([0, 1, 9, 10, 11, 20, 30].map((n) => estPalierSerie(n, config)), [false, false, false, true, false, true, true]);
  assert.equal(estPalierSerie(10, { ...config, palier_serie: undefined }), false, "sans config : jamais");
  const j = nouveauJoueur();
  for (let jour = 1; jour <= 9; jour++) {
    capturer(j, jour, index, config, graine(jour));
    assert.equal(recompenseSerie(j, jour, index, config, graine(jour)), null, `jour ${jour} : pas de palier`);
  }
  capturer(j, 10, index, config, graine(10));
  const avant = structuredClone(j.c);
  const id = recompenseSerie(j, 10, index, config, graine(10));
  assert.ok(id !== null && avant[id - 1] === 0 && possede(j, id), "un Pokémon qui manquait");
  assert.equal(recompenseSerie(nouveauJoueur(), 10, index, config), null, "sans capture du jour : rien");
  // Tiré comme la Chance : il ne manque qu'un légendaire, c'est lui
  const presque = nouveauJoueur();
  presque.c = presque.c.map((_, i) => (i < 150 ? 1 : 0));
  presque.c[index.parRarete.legendaire[0] - 1] = 0;
  Object.assign(presque, { j: 20, sr: 20 });
  assert.equal(recompenseSerie(presque, 20, index, config), index.parRarete.legendaire[0]);
  assert.equal(recompenseSerie(presque, 20, index, config), null, "collection complète : rien");
});

test("titre de dresseur : selon le nombre de Pokémon, Champion avec Mew", () => {
  const titre = (total, special = false) => titreDresseur({ total, special }).nom;
  assert.deepEqual([0, 49, 50, 99, 100, 139, 140, 150].map((n) => titre(n)), [
    "Dresseur en herbe",
    "Dresseur en herbe",
    "Explorateur",
    "Explorateur",
    "Expert",
    "Expert",
    "Maître Dresseur",
    "Maître Dresseur",
  ]);
  assert.equal(titre(150, true), "Champion");
});

test("favori : en tête des plus rares s'il est possédé", () => {
  const j = nouveauJoueur();
  const [c1] = index.parRarete.commun;
  const [l1] = index.parRarete.legendaire;
  j.c[c1 - 1] = 1;
  j.c[l1 - 1] = 1;
  const detenteurs = Array(151).fill(1);
  assert.equal(plusRares(j, index, detenteurs)[0], l1);
  j.f = c1;
  assert.equal(favoriDe(j), c1);
  assert.deepEqual(plusRares(j, index, detenteurs).slice(0, 2), [c1, l1]);
  j.f = index.parRarete.rare[0];
  assert.equal(favoriDe(j), null, "favori non possédé : ignoré");
});
