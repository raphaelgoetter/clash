import assert from "assert";
import { Redis } from "@upstash/redis";
import { avecSalon } from "../salonInteraction.js";
import { semaineDe } from "./saison.js";
import { OBJECTIFS, QUETES_DU_MOIS, calculerTampons, objectifsDe, lireHebdo, lirePasseport, lirePasseportsComplets, memoriserPseudosComplets, noterJeuSpecial, noterDuelJoue, noterBredele, noterManche, noterVictoireDuel, queteDuMois } from "./passeport.js";

const base = { manches: [], victoiresKevina: 0, victoiresQuete: 0, quete: QUETES_DU_MOIS[0], speciauxJoueur: [], speciauxMois: [], moisTermine: false };
const valides = (registre) => calculerTampons({ ...base, ...registre }).map((t) => t.valide);

// ── calculerTampons ──
assert.deepStrictEqual(valides({}), [false, false, false, false, false, false]);
assert.strictEqual(valides({ victoiresQuete: 1 })[4], true);
// 6e tampon : Fortune Bredele, absent avant PREMIERE_SAISON_BREDELE
assert.strictEqual(valides({ bredele: 9 })[5], false);
assert.strictEqual(valides({ bredele: 10 })[5], true);
assert.strictEqual(calculerTampons({ ...base }).at(-1).libelle, "Ouvrir 10 Fortune Bredele (/bredele)");
assert.strictEqual(calculerTampons({ ...base, objectifs: objectifsDe(139) }).length, 5);

// ── objectifsDe : novembre 2026 et janvier 2027 allégés, complets sinon ;
// pas de tampon Fortune Bredele avant janvier 2027 ──
assert.deepStrictEqual(objectifsDe(138), { jeux: 3, manches: 5, kevina: 1, bredele: null });
assert.deepStrictEqual(objectifsDe(139), { ...OBJECTIFS, bredele: null });
assert.deepStrictEqual(objectifsDe(140), { jeux: 4, manches: 8, kevina: 1, bredele: 6 });
assert.deepStrictEqual(objectifsDe(141), OBJECTIFS);
const allege = calculerTampons({ ...base, objectifs: objectifsDe(138), manches: ["frame:1", "concept:2", "zoom2:3", "frame:4", "frame:5"], victoiresKevina: 1 });
assert.deepStrictEqual(allege.slice(0, 3).map((t) => t.valide), [true, true, true]);
assert.strictEqual(allege[0].libelle, "Jouer à 3 mini-jeux différents");

// ── queteDuMois : rotation, novembre 2026 = Frise ──
assert.strictEqual(queteDuMois(138).jeu, "frise");
assert.strictEqual(queteDuMois(139).jeu, "punto");
assert.strictEqual(queteDuMois(138 + QUETES_DU_MOIS.length).jeu, "frise");
assert.strictEqual(queteDuMois(137).jeu, QUETES_DU_MOIS.at(-1).jeu);
// Nouveau serveur (PREMIERE_SAISON_SERVEUR = 140) : la rotation repart de Frise
assert.strictEqual(queteDuMois(140, 140).jeu, "frise");
assert.strictEqual(queteDuMois(141, 140).jeu, "punto");
// 5 jeux différents, mais 5 manches seulement
assert.deepStrictEqual(valides({ manches: ["frame:1", "concept:2", "zoom2:3", "trivia:4", "cachecache:5"] }).slice(0, 2), [true, false]);
// 12 manches d'un même jeu : un seul jeu différent
const douzeFrames = Array.from({ length: 12 }, (_, i) => `frame:${i}`);
assert.deepStrictEqual(valides({ manches: douzeFrames }).slice(0, 2), [false, true]);
assert.deepStrictEqual(valides({ manches: douzeFrames.slice(1) }).slice(0, 2), [false, false]);
assert.strictEqual(valides({ victoiresKevina: 1 })[2], false);
assert.strictEqual(valides({ victoiresKevina: 2 })[2], true);
// Jeu spécial : joué, ou aucun dans le mois une fois le mois fini
assert.strictEqual(valides({ speciauxJoueur: ["meow"], speciauxMois: ["meow"] })[3], true);
assert.strictEqual(valides({ speciauxMois: ["meow"], moisTermine: true })[3], false);
assert.strictEqual(valides({ moisTermine: false })[3], false);
assert.strictEqual(valides({ moisTermine: true })[3], true);

// ── Registre (Redis en mémoire) ──
if (Redis.isFake) {
  const novembre = new Date("2026-11-13T20:00:00Z");
  const decembre = new Date("2026-12-02T20:00:00Z");

  await noterManche("1", "frame", "f001", novembre);
  await noterManche("1", "frame", "f001", novembre); // idempotent
  await noterManche("1", "concept", "c001", novembre);
  await noterManche("1", "zoom2", "z001", decembre); // compte pour décembre
  await noterVictoireDuel("1", "frise", "bot", novembre);
  await noterVictoireDuel("1", "quatre", "bot", novembre);
  await noterVictoireDuel("1", "punto", "pvp", novembre); // 1v1 : pas pour Kévina
  await noterVictoireDuel("1", "frise", "pvp", decembre); // Frise : quête de novembre, pas de décembre
  await noterVictoireDuel("1", "punto", "pvp", decembre); // Punto en 1v1 : quête de décembre
  await noterJeuSpecial("2", "meow", novembre); // un autre joueur

  const p = await lirePasseport("1", { now: novembre });
  assert.strictEqual(p.seasonId, 138);
  const parCle = Object.fromEntries(p.tampons.map((t) => [t.cle, t]));
  assert.strictEqual(parCle.jeux.valeur, 2);
  assert.strictEqual(parCle.manches.valeur, 2);
  assert.strictEqual(parCle.kevina.valeur, 2);
  assert.strictEqual(parCle.kevina.valide, true);
  assert.strictEqual(parCle.special.valide, false); // Meow a eu lieu, sans lui
  assert.strictEqual(parCle.quete.valide, true); // Frise gagnée contre Kévina
  assert.strictEqual(p.complet, false);

  // Décembre : sans jeu spécial, validé d'office une fois le mois fini
  const dec = await lirePasseport("1", { now: decembre });
  assert.strictEqual(dec.tampons.find((t) => t.cle === "manches").valeur, 1);
  assert.strictEqual(dec.quete.jeu, "punto");
  assert.strictEqual(dec.tampons.find((t) => t.cle === "quete").valide, true);
  const finDec = await lirePasseport("1", { now: new Date("2027-01-02T10:00:00Z"), seasonId: 139 });
  assert.strictEqual(finDec.tampons.find((t) => t.cle === "special").valide, true);

  // Fortune Bredele avant PREMIERE_SAISON_BREDELE : rien d'écrit
  await noterBredele("1", "2026-12-02", decembre);
  assert.strictEqual(await new Redis({}).exists("passeport:139:1:bredele"), 0);
  // Janvier 2027 : objectif allégé à 6
  const janvier = new Date("2027-01-08T12:00:00Z");
  await noterBredele("1", "2027-01-08", janvier);
  const tamponJanvier = (await lirePasseport("1", { now: janvier })).tampons.find((t) => t.cle === "bredele");
  assert.deepStrictEqual([tamponJanvier.valeur, tamponJanvier.objectif, tamponJanvier.valide], [1, 6, false]);

  // Entrées invalides ignorées, jamais d'erreur
  await noterVictoireDuel("1", "frise", "nul", novembre);
  await noterManche(null, "frame", "f002", novembre);
  assert.strictEqual((await lirePasseport("1", { now: novembre })).tampons[2].valeur, 2);

  // ── Index des passeports complets (saison 141, février 2027, quête Bang!) ──
  const fevrier = new Date("2027-02-10T12:00:00Z");
  const redis = new Redis({});
  // Compte les appels d'une commande du faux Redis pendant `fn`.
  const compter = async (commande, fn) => {
    const original = Redis.prototype[commande];
    let n = 0;
    Redis.prototype[commande] = function (...args) {
      n++;
      return original.apply(this, args);
    };
    try {
      await fn();
    } finally {
      Redis.prototype[commande] = original;
    }
    return n;
  };
  const jeux = ["frame", "concept", "zoom2", "trivia", "cachecache"];
  // Joueur 20 complet avant l'index (registre écrit à la main) : amorçage
  await redis.sadd("passeport:141:20:manches", ...Array.from({ length: 12 }, (_, i) => `${jeux[i % 5]}:m${i}`));
  await redis.hset("passeport:141:20:duels", { bot: "2", "bot:grille": "1" });
  await redis.sadd("passeport:141:20:speciaux", "meow");
  await redis.sadd("passeport:141:20:bredele", ...Array.from({ length: 10 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`));
  await redis.sadd("passeport:141:speciaux", "meow");
  await redis.sadd("passeport:141:joueurs", "20");
  assert.deepStrictEqual(await lirePasseportsComplets(141, { now: fevrier }), [{ discordId: "20", pseudo: "" }]);

  // Joueur 21 : indexé par les écritures dès qu'il devient complet
  for (let i = 0; i < 12; i++) await noterManche("21", jeux[i % 5], `m${i}`, fevrier);
  await noterVictoireDuel("21", "grille", "bot", fevrier);
  await noterVictoireDuel("21", "quatre", "bot", fevrier);
  assert.strictEqual((await lirePasseportsComplets(141, { now: fevrier })).length, 1); // pas encore de jeu spécial
  await noterJeuSpecial("21", "meow", fevrier);
  assert.strictEqual((await lirePasseportsComplets(141, { now: fevrier })).length, 1); // 9 bredele seulement
  for (let i = 1; i <= 9; i++) await noterBredele("21", `2027-02-0${i}`, fevrier);
  await noterBredele("21", "2027-02-09", fevrier); // même jour : une fois
  assert.strictEqual((await lirePasseport("21", { now: fevrier })).tampons.find((t) => t.cle === "bredele").valeur, 9);
  assert.strictEqual((await lirePasseportsComplets(141, { now: fevrier })).length, 1);
  await noterBredele("21", "2027-02-10", fevrier); // 10e : passeport complet
  // Manche déjà notée : une seule commande, sans pipeline. Jeu spécial déjà
  // noté (mois et semaine) : un seul aller-retour, sans EXPIRE.
  assert.strictEqual(await compter("pipeline", () => noterManche("21", "frame", "m0", fevrier)), 0);
  assert.strictEqual(await compter("pipeline", () => noterJeuSpecial("21", "meow", fevrier)), 1);
  assert.strictEqual(await compter("expire", () => noterJeuSpecial("21", "meow", fevrier)), 0);

  // Passeport devenu complet : noté dans la semaine de l'action
  assert.deepStrictEqual((await lireHebdo(semaineDe(fevrier))).passeports, ["21"]);

  // Clic : l'index seul, aucun passeport relu
  let complets;
  assert.strictEqual(await compter("smembers", async () => (complets = await lirePasseportsComplets(141, { now: fevrier }))), 0);
  assert.deepStrictEqual(complets.map((c) => c.discordId), ["20", "21"]);
  await memoriserPseudosComplets(141, { 20: "displaynone" });
  assert.deepStrictEqual(await lirePasseportsComplets(141, { now: fevrier }), [
    { discordId: "20", pseudo: "displaynone" },
    { discordId: "21", pseudo: "" },
  ]);
  // Mois fini : calcul exact, pseudos de l'index conservés
  assert.deepStrictEqual(
    (await lirePasseportsComplets(141, { now: new Date("2027-03-02T12:00:00Z") })).map((c) => c.pseudo),
    ["displaynone", ""],
  );
}

// ── Registre de la semaine (lundi-dimanche, heure de Paris) ──
if (Redis.isFake) {
  const mardi = new Date("2027-04-06T19:00:00Z");
  const samedi = new Date("2027-04-10T19:00:00Z");
  const lundiSuivant = new Date("2027-04-12T19:00:00Z");
  await noterManche("50", "frame", "h001", mardi);
  await noterManche("50", "frame", "h001", samedi); // même manche : une fois
  await noterManche("51", "frame", "h001", samedi);
  await noterManche("51", "concept", "h002", lundiSuivant); // semaine suivante
  // Victoire seule : ne compte pas comme duel joué (noterDuelJoue() à part)
  await noterVictoireDuel("52", "quatre", "bot", mardi);
  await noterDuelJoue(["52"], mardi, "quatre"); // défaite contre Kévina
  await noterDuelJoue(["52", "54"], samedi, "quatre"); // 1v1
  // Jeu spécial joué toute la semaine suivante : compté aussi cette semaine-là
  await noterJeuSpecial("53", "coffre", mardi);
  await noterJeuSpecial("53", "coffre", lundiSuivant);

  const semaine = await lireHebdo("2027-04-05");
  assert.deepStrictEqual(semaine.joueurs.sort(), ["50", "51", "52", "53", "54"]);
  assert.strictEqual(semaine.manches, 2);
  assert.strictEqual(semaine.duels, 2);
  assert.deepStrictEqual(semaine.duelsParJeu, { quatre: 2 });
  assert.deepStrictEqual(semaine.passeports, []);
  const suivante = await lireHebdo("2027-04-12");
  assert.deepStrictEqual(suivante.joueurs.sort(), ["51", "53"]);
  assert.strictEqual(suivante.manches, 1);
  assert.strictEqual(suivante.duels, 0);
  assert.deepStrictEqual(suivante.duelsParJeu, {});

  // Salon de test : aucune écriture (passeport ni récap hebdomadaire), y
  // compris depuis une tâche de fond lancée par l'interaction.
  process.env.DISCORD_CHANNEL_JEUX_TEST = "salon-test";
  const mai = new Date("2027-05-12T20:00:00Z");
  await avecSalon("salon-test", async () => {
    await noterManche("60", "frame", "f060", mai);
    await noterVictoireDuel("60", "quatre", "bot", mai);
    await noterDuelJoue(["60"], mai, "quatre");
    await new Promise((resolve) => setTimeout(() => noterJeuSpecial("60", "tresor", mai).then(resolve), 0));
  });
  const enTest = await lirePasseport("60", { now: mai });
  assert.deepStrictEqual(enTest.tampons.map((t) => t.valide), [false, false, false, false, false, false]);
  assert.deepStrictEqual((await lireHebdo(semaineDe(mai))).joueurs, []);
  // Salon public, ou hors interaction (script) : compté
  await avecSalon("salon-public", () => noterJeuSpecial("60", "tresor", mai));
  await noterManche("60", "frame", "f060", mai);
  const enPublic = Object.fromEntries((await lirePasseport("60", { now: mai })).tampons.map((t) => [t.cle, t]));
  assert.strictEqual(enPublic.special.valide, true);
  assert.strictEqual(enPublic.manches.valeur, 1);
}

console.log("passeport.test.js OK");
