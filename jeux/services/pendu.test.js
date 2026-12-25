import assert from "assert";
import { Redis } from "@upstash/redis";
import * as pendu from "./pendu.js";
import { CONSONNES, VOYELLES, normaliser, proposerLettre, proposerMot } from "./penduRules.js";

// Ce test écrit dans Redis : il ne doit jamais tourner sur l'Upstash de prod.
if (!Redis.isFake) {
  throw new Error("pendu.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement");
}

console.log("Running pendu (mini-jeu) tests...");

// Mots jouables : 5 à 8 lettres, accents ignorés.
const eligibles = pendu.motsEligibles();
assert.ok(eligibles.length > 3000, "assez de mots pour des années de manches");
assert.ok(eligibles.every((m) => normaliser(m).length >= 5 && normaliser(m).length <= 8));
assert.deepStrictEqual(pendu.motsEligibles(["chat", "école", "éléphant", "abricotier"]), ["école", "éléphant"]);
console.log("✓ mots de 5 à 8 lettres");

// Jamais deux fois le même mot, tant qu'il en reste.
assert.strictEqual(pendu.tirerMotDeLaSemaine(["avion", "barque"], { mots: ["avion", "barque", "canot"], rng: () => 0 }), "canot");
assert.strictEqual(pendu.tirerMotDeLaSemaine(["avion"], { mots: ["avion"], rng: () => 0 }), "avion", "liste épuisée : rejouée");
console.log("✓ tirage sans répétition");

// Barème : 10 − erreurs, 0 si pendu (géré par enregistrerFin).
assert.strictEqual(pendu.computeScore(0), 10);
assert.strictEqual(pendu.computeScore(5), 5);
console.log("✓ barème");

// Manche : le mot est gardé dans l'état et dans `pendu:mots`.
const { state } = await pendu.startNewGame("salon-test", { rng: () => 0.5 });
assert.strictEqual(state.gameId, "p001");
assert.strictEqual(await pendu.getPenduLabel("p001"), pendu.motAffiche(state.mot));
const cible = normaliser(state.mot);
const absentes = [...VOYELLES, ...CONSONNES].filter((l) => !cible.includes(l));

// u1 trouve sans erreur : 10 pts, archivé une seule fois.
const ouverte = await pendu.ouvrirPartie(state, "u1", "Alice", "https://webhook/u1");
assert.strictEqual(ouverte.nouvelle, true);
assert.strictEqual(await pendu.countPlayers("p001"), 1);
let fin = null;
for (const l of new Set(cible)) {
  const { resultat } = await pendu.agir("p001", "u1", (p) => {
    proposerLettre(p.duel, "joueur", l);
  });
  if (resultat.vientDeFinir) fin = resultat;
}
assert.ok(fin?.participant?.solved, "mot trouvé");
assert.strictEqual(fin.participant.score, 10);
// Une seule partie par manche : Jouer rouvre la partie finie, sans en créer une autre
const rejouee = await pendu.ouvrirPartie(state, "u1", "Alice", "https://webhook/u1b");
assert.strictEqual(rejouee.nouvelle, false);
assert.strictEqual(rejouee.partie.fini, true);
assert.strictEqual(rejouee.resultat.vientDeFinir, false);
console.log("✓ mot trouvé sans erreur, une seule partie");

// u2 : un mot faux (+2 erreurs) puis le bon mot : 8 pts.
await pendu.ouvrirPartie(state, "u2", "Bob", null);
await pendu.agir("p001", "u2", (p) => {
  proposerMot(p.duel, "joueur", "zzzz");
});
const { resultat: r2 } = await pendu.agir("p001", "u2", (p) => {
  proposerMot(p.duel, "joueur", state.mot.toUpperCase());
});
assert.strictEqual(r2.participant.score, 8);

// u3 : six lettres absentes, pendu : 0 pt, pas d'archive.
await pendu.ouvrirPartie(state, "u3", "Chloé", null);
let r3 = null;
for (const l of absentes.slice(0, 6)) ({ resultat: r3 } = await pendu.agir("p001", "u3", (p) => void proposerLettre(p.duel, "joueur", l)));
assert.strictEqual(r3.participant.fin, "pendu");
assert.strictEqual(r3.participant.score, 0);

// u4 : plus d'une minute sans jouer : pendu par le délai.
await pendu.ouvrirPartie(state, "u4", "Dan", null, { now: Date.now() - 2 * 60_000 });
const { resultat: r4 } = await pendu.agir("p001", "u4", () => ({}));
assert.strictEqual(r4.participant.fin, "temps");
assert.strictEqual(r4.participant.score, 0);
console.log("✓ mot faux, pendu, délai dépassé");

const ranking = await pendu.computeSeasonRanking(state.seasonId);
assert.deepStrictEqual(ranking.map((r) => [r.discordId, r.totalScore]), [["u1", 10], ["u2", 8]]);
assert.deepStrictEqual((await pendu.computeGameRanking("p001")).map((r) => r.discordId), ["u1", "u2"]);
assert.deepStrictEqual((await pendu.listGamePlayersInProgress("p001")).map((r) => r.discordId), ["u3", "u4"]);
assert.strictEqual((await pendu.getAllArchivedResults()).length, 2);
assert.strictEqual(await pendu.hasPlayerInteracted("p001", "u3"), true);
console.log("✓ classements et archives");

// Manche suivante : autre mot, listes purgées, archives conservées.
const suivante = await pendu.startNewGame("salon-test", { rng: () => 0.5 });
assert.strictEqual(suivante.state.gameId, "p002");
assert.notStrictEqual(suivante.state.mot, state.mot);
assert.strictEqual(await pendu.readParticipant("p001", "u1"), null);
assert.strictEqual((await pendu.getAllArchivedResults()).length, 2);

await pendu.resetGame();
assert.strictEqual(await pendu.readState(), null);
assert.strictEqual((await pendu.getAllArchivedResults()).length, 0);
console.log("✓ manche suivante et remise à zéro");
