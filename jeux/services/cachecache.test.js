// Cache-cache : règles (paliers, saisie, jour de Paris), déroulé d'une
// manche sur le faux Redis (une proposition par jour, redite, nombre déjà
// proposé, victoire unique, record), plateau (URL et SVG).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import {
  PLAGE_MAX,
  indice,
  lireNombre,
  tirerCible,
  jourDeJeu,
  gameIdPour,
  startNewGame,
  readState,
  writeState,
  proposer,
  compteurs,
  readRecord,
  bilanManche,
  essaisDuJoueur,
  hasPlayerInteracted,
  resetCacheCache,
} from "./cachecache.js";
import { lirePlateau, queryPlateau, buildPlateauSvg } from "./cachecacheImage.js";
import { texteBilan, texteReponse } from "../discord/handlers/cachecache.js";

test("paliers de distance, sans le sens", () => {
  assert.equal(indice(500, 500), "🔥 tu brûles");
  assert.equal(indice(480, 500), "🔥 tu brûles");
  assert.equal(indice(521, 500), "tu chauffes");
  assert.equal(indice(450, 500), "tu chauffes");
  assert.equal(indice(600, 500), "tiède");
  assert.equal(indice(300, 500), "frais");
  assert.equal(indice(150, 500), "froid");
  assert.equal(indice(851, 500), "🧊 tu gèles");
  // Même écart de part et d'autre : même indice
  assert.equal(indice(430, 500), indice(570, 500));
});

test("saisie : entier de 1 à 1000 seulement", () => {
  assert.equal(lireNombre("42"), 42);
  assert.equal(lireNombre(" 1 000 "), 1000);
  assert.equal(lireNombre("0"), null);
  assert.equal(lireNombre("1001"), null);
  assert.equal(lireNombre("12.5"), null);
  assert.equal(lireNombre("-3"), null);
  assert.equal(lireNombre("abc"), null);
  assert.equal(tirerCible(() => 0), 1);
  assert.equal(tirerCible(() => 0.9999), PLAGE_MAX);
});

test("jour de jeu : jour calendaire de Paris", () => {
  // 23h30 UTC en hiver = 0h30 à Paris le lendemain
  assert.equal(jourDeJeu(Date.UTC(2026, 11, 3, 23, 30)), "2026-12-04");
  assert.equal(jourDeJeu(Date.UTC(2026, 11, 3, 22, 59)), "2026-12-03");
  assert.equal(gameIdPour(new Date("2026-12-03T18:12:00Z")), "c20261203");
});

test("plateau : URL sans secret avant la victoire, SVG des 1000 cachettes", () => {
  assert.equal(queryPlateau({ essais: 37, record: 18 }), "e=37&r=18");
  assert.equal(queryPlateau({ essais: 23, trouve: 618, joueurs: 14, record: 18 }), "e=23&t=618&j=14&r=18");
  assert.deepEqual(lirePlateau({ e: "23", t: "618", j: "14", r: "18" }), { essais: 23, joueurs: 14, record: 18, trouve: 618 });
  assert.equal(lirePlateau({ e: "-1" }), null);
  assert.equal(lirePlateau({ e: "3", t: "1001" }).trouve, null);
  const svg = buildPlateauSvg({ essais: 37, record: 18 });
  assert.equal((svg.match(/<circle/g) ?? []).length, PLAGE_MAX);
  assert.equal((svg.match(/r="5"/g) ?? []).length, 37); // points allumés
  assert.ok(svg.includes("Record : 18"));
  assert.ok(svg.includes("propositions"));
  const gagne = buildPlateauSvg({ essais: 23, joueurs: 14, trouve: 618 });
  assert.ok(gagne.includes(">618<") && gagne.includes("par 14 joueurs") && !gagne.includes("Record"));
  // Nombre dans un coin : l'étiquette reste dans la grille
  assert.ok(buildPlateauSvg({ essais: 1, trouve: 1 }).includes(">1<"));
});

test("bilan et réponses privées", () => {
  const trouve = { pseudo: "displaynone", nombre: 642, essais: 23, joueurs: 14 };
  assert.match(texteBilan({ gameId: "c1", trouve, cible: 642 }, { essais: 23, gameId: "c1" }), /displaynone.*642.*23 essais par 14 joueurs[\s\S]*Nouveau record/);
  assert.match(texteBilan({ gameId: "c2", trouve, cible: 642 }, { essais: 18, gameId: "c1" }), /Record du serveur : 18 essais/);
  assert.match(texteBilan({ gameId: "c3", cible: 77, essais: 40, joueurs: 20, trouve: null }, null), /personne n'a trouvé.*77.*40 essais par 20 joueurs/);
  assert.match(texteBilan({ gameId: "c4", cible: 9, essais: 0, joueurs: 0, trouve: null }, null), /personne n'a cherché/);
  assert.equal(texteBilan(null, null), null);
  const mes = [{ nombre: 300, indice: "frais" }];
  assert.match(texteReponse({ statut: "rate", nombre: 300, indice: "frais", dejaPropose: true, mesEssais: mes }), /déjà été proposé[\s\S]*\*\*300\*\* : frais[\s\S]*- 300 : frais/);
  assert.match(texteReponse({ statut: "deja_joue", mesEssais: mes }), /Reviens demain/);
  assert.ok(!texteReponse({ statut: "trouve", nombre: 5, mesEssais: [] }).includes("—"));
});

test("déroulé d'une manche (faux Redis)", { skip: !Redis.isFake }, async () => {
  const jeudi = new Date("2026-12-03T18:12:00Z");
  const j1 = Date.parse("2026-12-03T20:00:00Z");
  const j2 = Date.parse("2026-12-04T09:00:00Z");
  const j3 = Date.parse("2026-12-05T09:00:00Z");
  const state = await startNewGame("salon", { now: jeudi, alea: () => 0.5 });
  assert.equal(state.cible, 501);
  const id = state.gameId;
  await writeState({ ...state, messageId: "m1" });

  // Saisie invalide : rien n'est compté
  assert.equal((await proposer(id, "a", "Alice", "abc", { now: j1 })).statut, "invalide");
  let r = await proposer(id, "a", "Alice", "320", { now: j1 });
  assert.equal(r.statut, "rate");
  assert.equal(r.indice, "frais");
  assert.equal(r.dejaPropose, false);
  // Deuxième proposition le même jour : refusée
  assert.equal((await proposer(id, "a", "Alice", "700", { now: j1 })).statut, "deja_joue");
  // Redite : refusée sans consommer l'essai du jour
  r = await proposer(id, "a", "Alice", "320", { now: j2 });
  assert.equal(r.statut, "redite");
  assert.equal(r.indice, "frais");
  r = await proposer(id, "a", "Alice", "480", { now: j2 });
  assert.equal(r.statut, "rate");
  assert.deepEqual(r.mesEssais.map((e) => e.nombre), [320, 480]);

  // Nombre déjà proposé par un autre : compté, avec son indice
  r = await proposer(id, "b", "Bob", "480", { now: j2 });
  assert.equal(r.statut, "rate");
  assert.equal(r.dejaPropose, true);
  assert.deepEqual(await compteurs(id), { essais: 3, joueurs: 2 });
  assert.equal(await hasPlayerInteracted(id, "b"), true);
  assert.equal(await hasPlayerInteracted(id, "c"), false);

  // Victoire : un seul gagnant, manche close, record
  r = await proposer(id, "c", "displaynone", "501", { now: j3 });
  assert.equal(r.statut, "trouve");
  assert.equal(r.essais, 4);
  assert.equal(r.joueurs, 3);
  assert.equal(r.nouveauRecord, true);
  const apres = await readState();
  assert.equal(apres.messageId, "m1");
  assert.equal(apres.trouve.pseudo, "displaynone");
  const ferme = await proposer(id, "d", "Dan", "501", { now: j3 });
  assert.equal(ferme.statut, "fermee");
  assert.equal(ferme.trouve.nombre, 501);
  assert.deepEqual(await readRecord(), { essais: 4, joueurs: 3, gameId: id });
  assert.deepEqual(await essaisDuJoueur(id, "c"), [501]);

  // Bilan, puis nouvelle manche : compteurs purgés, record conservé
  const bilan = await bilanManche(await readState());
  assert.equal(bilan.trouve.nombre, 501);
  assert.equal(bilan.essais, 4);
  const suivante = await startNewGame("salon", { now: new Date("2026-12-10T18:12:00Z"), alea: () => 0 });
  assert.notEqual(suivante.gameId, id);
  assert.deepEqual(await compteurs(id), { essais: 0, joueurs: 0 });
  assert.equal((await proposer(id, "a", "Alice", "10", { now: j3 })).statut, "fermee"); // ancienne manche
  // Manche plus longue : le record ne bouge pas
  for (const [i, j] of ["e", "f", "g", "h", "i"].entries()) await proposer(suivante.gameId, j, j, String(900 - i), { now: j1 });
  assert.equal((await proposer(suivante.gameId, "k", "k", "1", { now: j1 })).nouveauRecord, false);
  assert.equal((await readRecord()).essais, 4);

  await resetCacheCache();
  assert.equal(await readState(), null);
  assert.equal(await readRecord(), null);
});
