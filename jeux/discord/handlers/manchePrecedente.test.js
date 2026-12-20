// Bouton « ⏮️ Manche précédente » : choix de la manche (même saison, saisons
// d'avant), réponse éphémère de Pêle-mêle (solutions, ✅ des noms trouvés)
// et du moteur Trivia (bonne réponse avec sa lettre). Redis en mémoire,
// fetch remplacé : aucun appel Discord réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { choisirManchePrecedente, trouverManchePrecedente } from "../../services/manchePrecedente.js";
import { boutonManchePrecedente, ligneResultat } from "./manchePrecedente.js";
import { handleManchePrecedente as peleMelePrecedente } from "./pelemele.js";
import { handleManchePrecedente as triviaPrecedente } from "./trivia.js";

if (!Redis.isFake) {
  throw new Error("manchePrecedente.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement");
}

const redis = new Redis({});

// Capture la réponse éphémère (PATCH du message d'origine).
async function reponseEphemere(handler, discordId) {
  const vraiFetch = globalThis.fetch;
  let payload = null;
  globalThis.fetch = async (_url, opts = {}) => {
    payload = JSON.parse(opts.body);
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    await handler("https://discord.test/webhooks/app/token", discordId);
  } finally {
    globalThis.fetch = vraiFetch;
  }
  return payload;
}

test("choisirManchePrecedente : plus grand numéro sous la manche en cours", () => {
  assert.deepEqual(choisirManchePrecedente({ a: "1", b: "2", c: "3" }, "c"), { gameId: "b", seasonManche: 2 });
  assert.equal(choisirManchePrecedente({ a: "1" }, "a"), null);
  assert.deepEqual(choisirManchePrecedente({ a: "1", b: "4" }), { gameId: "b", seasonManche: 4 });
  assert.equal(choisirManchePrecedente({}), null);
});

test("trouverManchePrecedente : remonte aux saisons d'avant", async () => {
  await redis.hset("testprec:season:200:manche_numbers", { x9: "1" });
  await redis.hset("testprec:season:198:manche_numbers", { x7: "3", x8: "4" });
  assert.deepEqual(await trouverManchePrecedente("testprec", { gameId: "x9", seasonId: 200 }), {
    seasonId: 198,
    gameId: "x8",
    seasonManche: 4,
  });
  await redis.hset("testprec:season:200:manche_numbers", { x10: "2" });
  assert.deepEqual(await trouverManchePrecedente("testprec", { gameId: "x10", seasonId: 200 }), {
    seasonId: 200,
    gameId: "x9",
    seasonManche: 1,
  });
  assert.equal(await trouverManchePrecedente("testprec", { gameId: "z", seasonId: 100 }), null);
});

test("bouton et ligne de résultat", () => {
  assert.equal(boutonManchePrecedente("concept").custom_id, "concept_precedente");
  assert.equal(ligneResultat({ score: 8 }), "✅ Tu avais trouvé (8 pts).");
  assert.equal(ligneResultat({ score: 0 }), "Tu n'avais pas trouvé.");
  assert.equal(ligneResultat(null), "Tu n'avais pas trouvé.");
});

test("Pêle-mêle : solutions de la manche précédente, ✅ sur les noms trouvés", async () => {
  await redis.set("pelemele:state", JSON.stringify({ gameId: "51", seasonId: 300, theme: "capitales" }));
  await redis.hset("pelemele:season:300:manche_numbers", { 50: "1", 51: "2" });
  await redis.set(
    "pelemele:manche_precedente",
    JSON.stringify({ gameId: "50", seasonId: 300, theme: "fruitslegumes", listVersion: 2, letters: [..."KIWIPOREAX"] }),
  );
  await redis.hset("pelemele:archived:300", {
    "50:111": JSON.stringify({ gameId: "50", seasonId: 300, reponse: "KIWI", score: 1 }),
  });

  const { embeds } = await reponseEphemere(peleMelePrecedente, "111");
  const description = embeds[0].description;
  assert.match(embeds[0].title, /Pêle-mêle : manche précédente/);
  assert.match(description, /Manche 1\*\*/);
  assert.match(description, /✅ \*\*Kiwi\*\*/);
  assert.match(description, /Poire/);
  assert.match(description, /✅ 1\/\d+ fruit ou légume trouvé \(1 pt\)\./);

  const autre = await reponseEphemere(peleMelePrecedente, "222");
  assert.match(autre.embeds[0].description, /Tu n'avais rien trouvé\./);
});

test("Pêle-mêle : sans manche précédente", async () => {
  await redis.set("pelemele:state", JSON.stringify({ gameId: "70", seasonId: 400, theme: "capitales" }));
  await redis.hset("pelemele:season:400:manche_numbers", { 70: "1" });
  const { content } = await reponseEphemere(peleMelePrecedente, "111");
  assert.equal(content, "Pas encore de manche précédente.");
});

test("Trivia : bonne réponse avec sa lettre et résultat du joueur", async () => {
  await redis.set("trivia:state", JSON.stringify({ gameId: "q001", seasonId: 500 }));
  await redis.hset("trivia:season:500:manche_numbers", { q000: "1", q001: "2" });
  await redis.set("trivia:order:q000", JSON.stringify([2, 0, 1, 3]));
  await redis.hset("trivia:archived:500", {
    "q000:111": JSON.stringify({ gameId: "q000", seasonId: 500, score: 1 }),
  });

  const { embeds } = await reponseEphemere(triviaPrecedente, "111");
  const description = embeds[0].description;
  assert.match(description, /Réponse : \*\*B\. /);
  assert.match(description, /✅ Tu avais trouvé \(1 pt\)\./);
});
