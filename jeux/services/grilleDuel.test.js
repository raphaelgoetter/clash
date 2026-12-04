import assert from "assert";
import { Redis } from "@upstash/redis";
import { agirDuel, isNewRecord, lireRecord, nouveauDuel, serieApres } from "./grilleDuel.js";

// ── serieApres : +1 par victoire, 0 par défaite, intacte sur un nul ──
assert.strictEqual(serieApres(3, "victoire"), 4);
assert.strictEqual(serieApres(3, "defaite"), 0);
assert.strictEqual(serieApres(3, "nul"), 3);

// ── isNewRecord : record strictement battu, jamais une série nulle ──
assert.strictEqual(isNewRecord(null, 1), true);
assert.strictEqual(isNewRecord(null, 0), false);
assert.strictEqual(isNewRecord({ serie: 7 }, 7), false); // égalité : le détenteur garde le record
assert.strictEqual(isNewRecord({ serie: 7 }, 8), true);

// ── Contre Kévina (Redis en mémoire) ──
if (Redis.isFake) {
  const now = new Date("2026-10-27T20:00:00Z");
  const finir = (fin) => agirDuel("1", (d) => Object.assign(d, { termine: true, ...fin }), { nom: "libertade", now });

  await nouveauDuel("1");
  assert.strictEqual((await finir({ gagnant: "joueur" })).duel.series.serie, 1);
  await nouveauDuel("1");
  assert.strictEqual((await finir({ gagnant: "nul" })).duel.series.serie, 1); // nul : série intacte
  await nouveauDuel("1");
  const { duel: gagne } = await finir({ gagnant: "joueur" });
  assert.deepStrictEqual([gagne.series.serie, gagne.series.record.serie, gagne.series.record.username], [2, 2, "libertade"]);
  assert.strictEqual((await lireRecord("bot", now)).serie, 2);

  // Abandon : défaite, série perdue, record intact
  await nouveauDuel("1");
  const { duel: abandon } = await finir({ gagnant: "bot", abandon: "joueur" });
  assert.deepStrictEqual([abandon.series.avant, abandon.series.serie], [2, 0]);
  assert.strictEqual((await lireRecord("bot", now)).serie, 2);

  // Partie abandonnée (relance sans finir) : comptée comme une défaite
  await nouveauDuel("1");
  await finir({ gagnant: "joueur" });
  await nouveauDuel("1");
  await nouveauDuel("1");
  const { duel } = await finir({ gagnant: "joueur" });
  assert.deepStrictEqual([duel.series.avant, duel.series.serie], [0, 1]);
}

console.log("grilleDuel.test.js OK");
