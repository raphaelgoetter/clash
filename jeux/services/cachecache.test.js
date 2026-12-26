// Cache-cache : règles (paliers, saisie, jour de Paris), déroulé d'une
// manche sur le faux Redis (une proposition par jour, redite, nombre déjà
// proposé, victoire unique, record), plateau (URL, courbe et taches).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import {
  PLAGE_MAX,
  PLAGE_HISTORIQUE,
  paliersPour,
  milliers,
  indice,
  lireNombre,
  tirerCible,
  jourDeJeu,
  jourDeManche,
  joueursDuJour,
  donneesPlateau,
  gameIdPour,
  startNewGame,
  readState,
  writeState,
  proposer,
  blocageProposition,
  compteurs,
  readRecord,
  bilanManche,
  essaisDuJoueur,
  hasPlayerInteracted,
  resetCacheCache,
  majRecord,
} from "./cachecache.js";
import { lirePlateau, queryPlateau, buildPlateauSvg, positionNombre, tache, lireVictoire, queryVictoire, buildVictoireSvg } from "./cachecacheImage.js";
import { texteBilan, texteReponse, texteManchePrecedente, buildMancheEmbed, buildMancheComponents, buildVictoireEmbed, corpsAnnonceVictoire } from "../discord/handlers/cachecache.js";

test("paliers de distance, sans le sens, à l'échelle de la plage", () => {
  assert.equal(PLAGE_MAX, 10000);
  assert.deepEqual(paliersPour(10000).map((p) => p.max), [10, 200, 500, 1000, 2000, 3500, Infinity]);
  assert.equal(indice(5000, 5000), "🔥 tu brûles");
  assert.equal(indice(4990, 5000), "🔥 tu brûles");
  assert.equal(indice(5011, 5000), "tu chauffes");
  assert.equal(indice(4800, 5000), "tu chauffes");
  assert.equal(indice(5201, 5000), "tiède");
  assert.equal(indice(6000, 5000), "frais");
  assert.equal(indice(3000, 5000), "froid");
  assert.equal(indice(1500, 5000), "très froid");
  assert.equal(indice(8501, 5000), "🧊 tu gèles");
  // Même écart de part et d'autre : même indice
  assert.equal(indice(4300, 5000), indice(5700, 5000));
  // Manches d'avant 10 000 : paliers de 1000
  assert.equal(indice(480, 500, PLAGE_HISTORIQUE), "🔥 tu brûles");
  assert.equal(indice(521, 500, PLAGE_HISTORIQUE), "tu chauffes");
  assert.equal(indice(150, 500, PLAGE_HISTORIQUE), "froid");
  assert.equal(indice(851, 500, PLAGE_HISTORIQUE), "🧊 tu gèles");
});

test("saisie : entier de 1 à la plage seulement", () => {
  assert.equal(lireNombre("42"), 42);
  assert.equal(lireNombre(" 10 000 "), 10000);
  assert.equal(lireNombre("10001"), null);
  assert.equal(lireNombre("1001", PLAGE_HISTORIQUE), null);
  assert.equal(lireNombre(" 1 000 ", PLAGE_HISTORIQUE), 1000);
  assert.equal(lireNombre("0"), null);
  assert.equal(lireNombre("12.5"), null);
  assert.equal(lireNombre("-3"), null);
  assert.equal(lireNombre("abc"), null);
  assert.equal(tirerCible(() => 0), 1);
  assert.equal(tirerCible(() => 0.9999), PLAGE_MAX);
  assert.equal(tirerCible(() => 0.9999, PLAGE_HISTORIQUE), 1000);
  assert.equal(milliers(10000), "10\u00a0000");
  assert.equal(milliers(350), "350");
});

test("jour de jeu : jour calendaire de Paris", () => {
  // 23h30 UTC en hiver = 0h30 à Paris le lendemain
  assert.equal(jourDeJeu(Date.UTC(2026, 11, 3, 23, 30)), "2026-12-04");
  assert.equal(jourDeJeu(Date.UTC(2026, 11, 3, 22, 59)), "2026-12-03");
  assert.equal(gameIdPour(new Date("2026-12-03T18:12:00Z")), "c20261203");
  // Jour de manche : publiée jeudi 19h12 (Paris), Jour 2 dès minuit à Paris
  const state = { startedAt: "2026-12-03T18:12:00Z" };
  assert.equal(jourDeManche(state, Date.UTC(2026, 11, 3, 22, 59)), 1);
  assert.equal(jourDeManche(state, Date.UTC(2026, 11, 3, 23, 1)), 2);
  assert.equal(jourDeManche(state, Date.UTC(2026, 11, 10, 12)), 8);
  assert.equal(jourDeManche(null), 1);
});

test("message public : Jour N et joueurs du jour", () => {
  const e = buildMancheEmbed({ essais: 5, jour: 2, joueursJour: 3 });
  assert.equal(e.title, "🫣 Cache-cache (Jour 2)");
  assert.match(e.footer.text, /3 joueurs aujourd'hui · Une proposition par jour, nouveau jour à minuit/);
  assert.match(buildVictoireEmbed({ nombre: 7, joueurs: 2, essais: 3, pseudo: "x" }, false).footer.text, /jeudi prochain/);
});

test("plateau : URL sans nombre, taches sur la courbe compacte", () => {
  // L'URL ne porte que la manche et le nombre d'essais
  assert.equal(queryPlateau({ gameId: "c20261217", essais: 37 }), "g=c20261217&e=37");
  assert.deepEqual(lirePlateau({ g: "c20261217", e: "37" }), { gameId: "c20261217", essais: 37 });
  assert.deepEqual(lirePlateau({ e: "12" }), { gameId: null, essais: 12 }); // ancienne URL : toile vide
  assert.equal(lirePlateau({ e: "-1" }), null);
  assert.equal(lirePlateau({ g: "../x", e: "1" }), null);
  // Courbe compacte : nombres proches = positions proches, toute la plage dans la toile
  const p = (n) => positionNombre(n, 10000);
  const ecart = (a, b) => Math.hypot(p(a).x - p(b).x, p(a).y - p(b).y);
  assert.ok(ecart(5000, 5003) < 15);
  assert.ok(ecart(1, 10000) > 100);
  for (const n of [1, 2500, 10000]) {
    const { x, y } = p(n);
    assert.ok(x > 34 && x < 589 && y > 176 && y < 528);
  }
  // Une tache par nombre distinct, toujours la même pour un nombre donné
  assert.equal(tache(4242, { x: 100, y: 200 }), tache(4242, { x: 100, y: 200 }));
  assert.notEqual(tache(4242, { x: 100, y: 200 }), tache(4243, { x: 100, y: 200 }));
  const svg = buildPlateauSvg({ essais: 4, nombres: [1200, 4300, 4300, 9999], record: 18 });
  assert.equal((svg.match(/<path /g) ?? []).length, 3);
  assert.ok(svg.includes('clip-path="url(#toile)"') && svg.includes("Record : 18") && svg.includes("propositions"));
  assert.ok(svg.includes("10\u00a0000 cachettes"));
});
test("bilan et réponses privées", () => {
  // Manche trouvée : pas de bilan, la victoire a été annoncée à chaud
  const trouve = { pseudo: "displaynone", nombre: 642, essais: 23, joueurs: 14 };
  assert.equal(texteBilan({ gameId: "c1", trouve, cible: 642 }), null);
  assert.match(texteBilan({ gameId: "c3", cible: 77, essais: 40, joueurs: 20, trouve: null }), /personne n'a trouvé.*77.*40 essais par 20 joueurs/);
  assert.match(texteBilan({ gameId: "c4", cible: 9, essais: 0, joueurs: 0, trouve: null }), /personne n'a cherché/);
  assert.equal(texteBilan(null), null);
  const mes = [{ nombre: 300, indice: "frais" }];
  assert.match(texteReponse({ statut: "rate", nombre: 300, indice: "frais", dejaPropose: true, mesEssais: mes }), /déjà été proposé[\s\S]*\*\*300\*\* : frais[\s\S]*- 300 : frais/);
  assert.match(texteReponse({ statut: "deja_joue", mesEssais: mes }), /à partir de minuit/);
  assert.ok(!texteReponse({ statut: "trouve", nombre: 5, mesEssais: [] }).includes("—"));
});

test("déroulé d'une manche (faux Redis)", { skip: !Redis.isFake }, async () => {
  const jeudi = new Date("2026-12-03T18:12:00Z");
  const j1 = Date.parse("2026-12-03T20:00:00Z");
  const j2 = Date.parse("2026-12-04T09:00:00Z");
  const j3 = Date.parse("2026-12-05T09:00:00Z");
  const state = await startNewGame("salon", { now: jeudi, alea: () => 0.5 });
  assert.equal(state.cible, 5001);
  assert.equal(state.precedente, null);
  assert.equal(state.plage, 10000);
  const id = state.gameId;
  await writeState({ ...state, messageId: "m1" });

  // Saisie invalide : rien n'est compté
  assert.equal((await proposer(id, "a", "Alice", "abc", { now: j1 })).statut, "invalide");
  let r = await proposer(id, "a", "Alice", "3200", { now: j1 });
  assert.equal(r.statut, "rate");
  assert.equal(r.indice, "froid");
  assert.equal(r.dejaPropose, false);
  // Deuxième proposition le même jour : bloquée dès le bouton, et refusée à l'envoi
  assert.equal((await blocageProposition(id, "b", { now: j1 })).statut, "ok");
  const bloque = await blocageProposition(id, "a", { now: j1 });
  assert.equal(bloque.statut, "deja_joue");
  assert.deepEqual(bloque.mesEssais, [{ nombre: 3200, indice: "froid" }]);
  assert.equal((await blocageProposition(id, "a", { now: j2 })).statut, "ok");
  assert.equal((await proposer(id, "a", "Alice", "7000", { now: j1 })).statut, "deja_joue");
  // Redite : refusée sans consommer l'essai du jour
  r = await proposer(id, "a", "Alice", "3200", { now: j2 });
  assert.equal(r.statut, "redite");
  assert.equal(r.indice, "froid");
  r = await proposer(id, "a", "Alice", "4800", { now: j2 });
  assert.equal(r.statut, "rate");
  assert.equal(r.indice, "tiède");
  assert.deepEqual(r.mesEssais.map((e) => e.nombre), [3200, 4800]);

  // Nombre déjà proposé par un autre : compté, avec son indice
  r = await proposer(id, "b", "Bob", "4800", { now: j2 });
  assert.equal(r.statut, "rate");
  assert.equal(r.dejaPropose, true);
  assert.deepEqual(await compteurs(id), { essais: 3, joueurs: 2 });
  assert.equal(await joueursDuJour(id, j2), 2);
  const avant = await donneesPlateau(id);
  assert.deepEqual(avant.nombres.sort((a, b) => a - b), [3200, 4800]);
  assert.equal(avant.plage, 10000);
  assert.equal(await joueursDuJour(id, j1), 1);
  assert.equal(await hasPlayerInteracted(id, "b"), true);
  assert.equal(await hasPlayerInteracted(id, "c"), false);

  // Victoire : un seul gagnant, manche close, record
  r = await proposer(id, "c", "displaynone", "5001", { now: j3 });
  assert.equal(r.statut, "trouve");
  assert.equal(r.essais, 4);
  assert.equal(r.joueurs, 3);
  assert.equal(r.nouveauRecord, true);
  const apres = await readState();
  assert.equal(apres.messageId, "m1");
  assert.equal(apres.trouve.pseudo, "displaynone");
  const ferme = await proposer(id, "d", "Dan", "5001", { now: j3 });
  assert.equal(ferme.statut, "fermee");
  assert.equal(ferme.trouve.nombre, 5001);
  assert.equal((await blocageProposition(id, "d", { now: j3 })).statut, "fermee");
  assert.deepEqual(await readRecord(), { essais: 4, joueurs: 3, gameId: id, plage: 10000 });
  assert.equal(await readRecord(PLAGE_HISTORIQUE), null);
  assert.deepEqual(await essaisDuJoueur(id, "c"), [5001]);
  assert.equal((await donneesPlateau(id)).record, 4);

  // Bilan, puis nouvelle manche : compteurs purgés, record conservé
  const bilan = await bilanManche(await readState());
  assert.equal(bilan.trouve.nombre, 5001);
  assert.equal(bilan.essais, 4);
  const suivante = await startNewGame("salon", { now: new Date("2026-12-10T18:12:00Z"), alea: () => 0 });
  assert.notEqual(suivante.gameId, id);
  // Manche précédente résumée avant la purge, gardée par une relance le même jour
  const resume = { gameId: id, cible: 5001, plage: 10000, essais: 4, joueurs: 3, trouve: { pseudo: "displaynone", nombre: 5001 } };
  assert.deepEqual(suivante.precedente, resume);
  assert.deepEqual((await startNewGame("salon", { now: new Date("2026-12-10T19:00:00Z"), alea: () => 0 })).precedente, resume);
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

test("manche d'avant 10 000 : plage, paliers et record de 1000 (faux Redis)", { skip: !Redis.isFake }, async () => {
  await resetCacheCache();
  const now = Date.parse("2026-12-10T20:00:00Z");
  const state = await startNewGame("salon", { now: new Date("2026-12-10T18:12:00Z") });
  // État écrit avant le passage à 10 000 : pas de `plage`
  const { plage: _p, ...ancien } = state;
  await writeState({ ...ancien, cible: 501 });
  await majRecord({ essais: 9, joueurs: 5, gameId: "c20261203", plage: PLAGE_HISTORIQUE });
  assert.equal((await readRecord(PLAGE_HISTORIQUE)).essais, 9);
  assert.equal(await readRecord(), null); // pas de record à 10 000
  assert.equal((await blocageProposition(state.gameId, "a", { now })).plage, PLAGE_HISTORIQUE);
  const hors = await proposer(state.gameId, "a", "Alice", "5000", { now });
  assert.equal(hors.statut, "invalide");
  assert.equal(hors.plage, PLAGE_HISTORIQUE);
  const r = await proposer(state.gameId, "a", "Alice", "480", { now });
  assert.equal(r.indice, "tu chauffes"); // écart 21 : paliers de 1000
  // Premier record à 10 000 : remplace celui de 1000
  assert.equal(await majRecord({ essais: 40, joueurs: 12, gameId: "c20261217" }), true);
  assert.equal((await readRecord()).essais, 40);
  assert.equal(await readRecord(PLAGE_HISTORIQUE), null);
  await resetCacheCache();
});

test("image de victoire : URL, pancarte et légende", () => {
  const v = { nombre: 7342, essais: 52, joueurs: 18, pseudo: "displaynone", record: true };
  assert.equal(queryVictoire(v), "n=7342&e=52&j=18&u=displaynone&r=1");
  assert.deepEqual(lireVictoire({ n: "7342", e: "52", j: "18", u: "displaynone", r: "1" }), v);
  assert.equal(lireVictoire({ n: "0", e: "3" }), null);
  assert.equal(lireVictoire({ n: "12" }), null);
  const svg = buildVictoireSvg(v);
  assert.ok(svg.includes(">7\u00a0342<") && svg.includes("Coucou !"));
  assert.ok(svg.includes(">displaynone<") && svg.includes("52 essais · 18 joueurs · nouveau record !"));
  // Pseudo échappé et tronqué
  const piege = buildVictoireSvg({ nombre: 1, essais: 1, pseudo: "<b>Tom & Jerry le pseudo trop long</b>" });
  assert.ok(!piege.includes("<b>") && piege.includes("&lt;b&gt;Tom &amp;") && piege.includes("…"));
  assert.ok(buildVictoireSvg({ nombre: 1, essais: 1, joueurs: 1 }).includes("1 essai · 1 joueur<"));
  // Message de la manche : plateau en cours ; une fois trouvée (annonce en
  // échec), une ligne et l'image de victoire, sans bouton
  assert.match(buildMancheEmbed({ gameId: "c20261217", essais: 5 }).image.url, /\/api\/cachecache\/plateau\?g=c20261217&e=5$/);
  assert.equal(buildMancheComponents("c20261217").length, 1);
  // Bouton « Manche précédente »
  assert.equal(texteManchePrecedente(null), "Pas encore de manche précédente.");
  assert.equal(
    texteManchePrecedente({ cible: 1255, essais: 24, joueurs: 12, trouve: { pseudo: "displaynone", nombre: 1255 } }),
    "Kévina a été trouvée au **1\u00a0255** par **displaynone** (24 essais par 12 joueurs).",
  );
  assert.equal(texteManchePrecedente({ essais: 16, joueurs: 12, trouve: {} }), "Kévina a été trouvée en 16 essais par 12 joueurs.");
  assert.equal(
    texteManchePrecedente({ cible: 7342, essais: 1, joueurs: 1, trouve: null }),
    "Personne n'a trouvé Kévina : elle se cachait au **7\u00a0342** (1 essai par 1 joueur).",
  );
  assert.deepEqual(buildMancheComponents("c20261217", { trouve: true }), []);
  const trouve = { nombre: 7342, essais: 52, joueurs: 18, pseudo: "displaynone" };
  const close = buildMancheEmbed({ gameId: "c20261217", essais: 52, trouve, nouveauRecord: true });
  assert.match(close.description, /7\u00a0342.*displaynone/);
  assert.match(close.image.url, /\/api\/cachecache\/victoire\?n=7342&e=52&j=18&u=displaynone&r=1$/);
  const annonce = buildVictoireEmbed(trouve, true);
  assert.match(annonce.image.url, /\/api\/cachecache\/victoire\?n=7342&e=52&j=18&u=displaynone&r=1$/);
  assert.match(annonce.description, /displaynone.*7\u00a0342/);
  // Annonce de victoire : ping du rôle notifié par la manche, sinon aucun
  const pinguee = corpsAnnonceVictoire({ roleId: { roles: ["42"] } }, { ...trouve, nouveauRecord: true });
  assert.equal(pinguee.content, "<@&42>");
  assert.deepEqual(pinguee.allowed_mentions, { parse: [], roles: ["42"] });
  assert.equal(pinguee.embeds[0].title, "🫣 Cache-cache : trouvée !");
  // Bouton « Manche précédente » seulement s'il y en a une
  assert.equal(pinguee.components, undefined);
  const avecPrecedente = corpsAnnonceVictoire({ precedente: { cible: 3, essais: 1, joueurs: 1, trouve: null } }, trouve);
  assert.equal(avecPrecedente.components[0].components[0].custom_id, "cachecache_precedente");
  const muette = corpsAnnonceVictoire({ roleId: null }, trouve);
  assert.equal(muette.content, undefined);
  assert.deepEqual(muette.allowed_mentions, { parse: [] });
});
