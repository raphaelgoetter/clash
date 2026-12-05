import assert from "assert";
import { Redis } from "@upstash/redis";
import { agirDuel, isNewRecord, lireRecord, nouveauDuel, serieApres } from "./quatreDuel.js";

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
  const finir = (gagnant) => agirDuel("1", (d) => Object.assign(d, { termine: true, gagnant }), { nom: "libertade", now });

  await nouveauDuel("1");
  assert.deepStrictEqual((await finir("joueur")).duel.series.serie, 1);
  await nouveauDuel("1");
  assert.strictEqual((await finir("nul")).duel.series.serie, 1); // nul : série intacte
  await nouveauDuel("1");
  assert.strictEqual((await finir("joueur")).duel.series.serie, 2);
  assert.strictEqual((await lireRecord("bot", now)).serie, 2);

  // Partie abandonnée (relance sans finir) : comptée comme une défaite
  await nouveauDuel("1");
  await nouveauDuel("1");
  const { duel } = await finir("joueur");
  assert.deepStrictEqual([duel.series.avant, duel.series.serie], [0, 1]);
  assert.strictEqual((await lireRecord("bot", now)).serie, 2);

  // Nouveau mois : série et record repartent de zéro
  const novembre = new Date("2026-11-02T20:00:00Z");
  assert.strictEqual(await lireRecord("bot", novembre), null);
  await nouveauDuel("1");
  const fin = await agirDuel("1", (d) => Object.assign(d, { termine: true, gagnant: "joueur" }), { nom: "libertade", now: novembre });
  assert.deepStrictEqual([fin.duel.series.avant, fin.duel.series.serie], [0, 1]);
  assert.strictEqual((await lireRecord("bot", novembre)).serie, 1);
}

console.log("quatreDuel.test.js OK");
