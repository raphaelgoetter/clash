import assert from "assert";
import { Redis } from "@upstash/redis";
import {
  aUnBoss,
  resultatsAPublier,
  BOSS_JEUX,
  entreePalmares,
  lirePalmares,
  jeuDeSaison,
  classer,
  clotureDe,
  cloturerBoss,
  demarrer,
  effacerTentative,
  INACTIVITE_MS,
  jouer,
  lireJeu,
  ouvrirBoss,
  rngBoss,
  statutJoueur,
} from "./boss.js";
import { BOSS_QUATRE } from "./bossQuatre.js";
import { lireCompteurs, noterManche, noterVictoireDuel } from "./passeport.js";

// ── Hasard commun : même graine et même étape = même suite ──
const tirage = (g, e) => Array.from({ length: 3 }, rngBoss(g, e));
assert.deepStrictEqual(tirage("abc", 4), tirage("abc", 4));
assert.notDeepStrictEqual(tirage("abc", 4), tirage("abc", 5));
assert.ok(tirage("abc", 4).every((x) => x >= 0 && x < 1));

// ── jeuDeSaison : roulement dans l'ordre de BOSS_JEUX ──
const ordre = Object.keys(BOSS_JEUX);
assert.deepStrictEqual(ordre.map((_, i) => jeuDeSaison(138 + i)), ordre);
assert.strictEqual(jeuDeSaison(138 + ordre.length), ordre[0]);

// ── aUnBoss : pas avant le premier Boss, ni avant la première saison du serveur ──
assert.strictEqual(aUnBoss(137, 138), false);
assert.strictEqual(aUnBoss(138, 138), true);
assert.strictEqual(aUnBoss(139, 140), false, "décembre 2026, joué sur l'ancien serveur");
assert.strictEqual(aUnBoss(140, 140), true);
assert.strictEqual(aUnBoss(137, 100), false, "jamais avant PREMIERE_SAISON_BOSS");
// Rotation des duels inchangée par le réglage du serveur
assert.strictEqual(jeuDeSaison(140), Object.keys(BOSS_JEUX)[2]);

// ── resultatsAPublier : classement publié seulement avec des qualifiés ──
assert.strictEqual(resultatsAPublier({ qualifies: [] }), false);
assert.strictEqual(resultatsAPublier({ qualifies: ["1"] }), true);
assert.strictEqual(resultatsAPublier(null), false);

// ── clotureDe : le 8 du mois suivant à minuit, heure de Paris ──
assert.strictEqual(clotureDe(138).toISOString(), "2026-12-07T23:00:00.000Z");

// ── Score de Quatre : victoire rapide > victoire lente > nul > défaite longue ──
const fin = (gagnant, coups) => ({ gagnant, coups, termine: true });
assert.ok(BOSS_QUATRE.score(fin("joueur", 7)) > BOSS_QUATRE.score(fin("joueur", 30)));
assert.ok(BOSS_QUATRE.score(fin("joueur", 41)) > BOSS_QUATRE.score(fin("nul", 42)));
assert.ok(BOSS_QUATRE.score(fin("nul", 42)) > BOSS_QUATRE.score(fin("bot", 40)));
assert.ok(BOSS_QUATRE.score(fin("bot", 30)) > BOSS_QUATRE.score(fin("bot", 10)));
assert.strictEqual(BOSS_QUATRE.score(fin("joueur", 9), { inactif: true }), 9);

// ── classer : score décroissant, puis la plus courte ; rangs partagés ──
const t = (score, minutes) => ({
  statut: "fini",
  score,
  debutAt: "2026-12-01T10:00:00Z",
  finAt: new Date(Date.parse("2026-12-01T10:00:00Z") + minutes * 60_000).toISOString(),
});
const c = classer([t(40, 5), t(120, 9), t(120, 3), { statut: "enCours" }, t(40, 5)]);
assert.deepStrictEqual(c.map((x) => [x.score, x.rang]), [[120, 1], [120, 1], [40, 3], [40, 3]]);
assert.strictEqual(c[0].duree, 3 * 60_000);

// ── Déroulé complet (Redis en mémoire) ──
if (Redis.isFake) {
  const novembre = new Date("2026-12-20T12:00:00Z"); // saison 139 (objectifs complets)
  const ouverture = new Date("2027-01-01T09:00:00Z");

  // Passeport complet de novembre pour "1" et "2" (aucun jeu spécial dans
  // le mois : tampon validé d'office), incomplet pour "3"
  for (const id of ["1", "2"]) {
    for (let i = 0; i < 12; i++) await noterManche(id, ["frame", "concept", "zoom2", "trivia", "cachecache"][i % 5], `m${i}`, novembre);
    await noterVictoireDuel(id, "punto", "pvp", novembre); // quête de décembre
    await noterVictoireDuel(id, "frise", "bot", novembre);
    await noterVictoireDuel(id, "quatre", "bot", novembre);
  }
  await noterManche("3", "frame", "m0", novembre);

  await assert.rejects(ouvrirBoss(139, { now: novembre })); // saison pas finie
  await assert.rejects(ouvrirBoss(137, { now: ouverture })); // avant le passeport, pas de Boss
  const ouvert = await ouvrirBoss(139, { now: ouverture, rng: () => 0.5 });
  const { deja } = ouvert;
  // Déroulé testé sur Quatre à la suite (chaque duel a ses propres tests boss<Jeu>.test.js)
  const boss = { ...ouvert.boss, jeu: "quatre" };
  assert.strictEqual(deja, false);
  assert.strictEqual(ouvert.boss.jeu, jeuDeSaison(139));
  assert.deepStrictEqual([...boss.qualifies].sort(), ["1", "2"]);
  assert.strictEqual((await ouvrirBoss(139, { now: ouverture })).boss.graine, boss.graine);

  assert.strictEqual(statutJoueur(boss, null, "3", ouverture), "nonQualifie");
  assert.strictEqual(statutJoueur(boss, null, "1", new Date("2027-01-08T10:00:00Z")), "ferme");
  assert.strictEqual((await demarrer(boss, "3", "trois", { now: ouverture })).erreur, "nonQualifie");

  // Une seule tentative
  assert.ok((await demarrer(boss, "1", "un", { now: ouverture })).etat);
  assert.strictEqual((await demarrer(boss, "1", "un", { now: ouverture })).erreur, "dejaJoue");
  assert.ok((await demarrer(boss, "2", "deux", { now: ouverture })).etat);

  // Même donne : mêmes coups du joueur, mêmes réponses de Kévina
  const colonnesKevina = async (id) => {
    const coups = [];
    for (const colonne of [3, 3, 2]) {
      const r = await jouer(boss, id, { colonne }, { now: ouverture });
      coups.push(r.resultat.coupKevina?.colonne);
    }
    return coups;
  };
  assert.deepStrictEqual(await colonnesKevina("1"), await colonnesKevina("2"));

  // Tentative effacée (incident) : plus de partie, une nouvelle est possible
  assert.strictEqual((await effacerTentative(boss, "2")).statut, "enCours");
  assert.strictEqual(await lireJeu(boss, "2", { now: ouverture }), null);
  assert.strictEqual(await effacerTentative(boss, "2"), null);
  assert.strictEqual((await demarrer(boss, "2", "deux", { now: ouverture })).etat.coups, 0);
  await assert.rejects(effacerTentative({ ...boss, cloture: true }, "2"));

  // Joueur 1 joue jusqu'au bout (première colonne libre à chaque coup)
  let r;
  do {
    const { etat } = await lireJeu(boss, "1", { now: ouverture });
    const colonne = etat.colonnes.findIndex((col) => col.length < 6);
    r = await jouer(boss, "1", { colonne }, { now: ouverture });
  } while (r.tentative.statut !== "fini");
  assert.strictEqual(r.tentative.score, BOSS_QUATRE.score(r.etat));
  assert.strictEqual((await jouer(boss, "1", { colonne: 0 }, { now: ouverture })).resultat.erreur, "termine");

  // Joueur 2 inactif plus d'une heure : partie perdue avec le score atteint
  const tard = new Date(ouverture.getTime() + INACTIVITE_MS + 1000);
  const j2 = await lireJeu(boss, "2", { now: tard });
  assert.strictEqual(j2.tentative.statut, "fini");
  assert.strictEqual(j2.tentative.inactif, true);
  assert.strictEqual(j2.tentative.resultat, "defaite");

  // Clôture : compteurs permanents, une seule fois
  const cloture = new Date("2027-01-08T08:00:00Z");
  const res = await cloturerBoss(139, { now: cloture });
  assert.strictEqual(res.deja, false);
  assert.strictEqual(res.classement.length, 2);
  assert.strictEqual(res.boss.cloture, true);
  assert.strictEqual((await cloturerBoss(139, { now: cloture })).deja, true);
  const c1 = await lireCompteurs("1");
  assert.strictEqual(c1.passeports, 1);
  assert.strictEqual(c1.boss, r.tentative.resultat === "victoire" ? 1 : 0);
  assert.deepStrictEqual(await lireCompteurs("2"), { passeports: 1, boss: 0 });
  assert.deepStrictEqual(await lireCompteurs("3"), { passeports: 0, boss: 0 });

  // Palmarès permanent : champion seulement si Kévina est vaincue, autres qualifiés en finalistes
  const [palmares, ...autres] = await lirePalmares();
  assert.strictEqual(autres.length, 0);
  assert.strictEqual(palmares.seasonId, 139);
  const victoire = r.tentative.resultat === "victoire";
  assert.deepStrictEqual(palmares.champions.map((j) => j.pseudo), victoire ? ["un"] : []);
  assert.deepStrictEqual(palmares.finalistes.map((j) => j.discordId).sort(), victoire ? ["2"] : ["1", "2"]);
}

// Pure : ex aequo vainqueurs tous champions, qualifié sans tentative en finaliste
{
  const t = (discordId, score, resultat, rang) => ({ discordId, pseudo: `p${discordId}`, score, resultat, rang });
  const entree = entreePalmares({ seasonId: 140, jeu: "frise", qualifies: ["a", "b", "c", "d"] }, [t("b", 120, "victoire", 1), t("a", 120, "victoire", 1), t("c", 30, "defaite", 3)]);
  assert.deepStrictEqual(entree.champions.map((j) => j.discordId), ["b", "a"]);
  assert.deepStrictEqual(entree.finalistes, [{ discordId: "c", pseudo: "pc" }, { discordId: "d", pseudo: null }]);
  // Kévina invaincue : pas de champion, tous finalistes
  const invaincue = entreePalmares({ seasonId: 140, jeu: "frise", qualifies: ["a"] }, [t("a", 40, "defaite", 1)]);
  assert.deepStrictEqual(invaincue.champions, []);
  assert.strictEqual(invaincue.finalistes.length, 1);
}

console.log("boss.test.js OK");
