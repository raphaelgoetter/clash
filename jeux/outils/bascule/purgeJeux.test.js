import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { classerCle, classerCles, purgerJeux } from "./purgeJeux.js";

test("classerCle : TrustRoyale, quotas, Bredele (et son tampon du passeport) et mots validés du Bac gardés ; jeux effacés ; inconnues signalées", () => {
  for (const cle of [
    "predictions:session",
    "dedup:warexploit",
    "discordlinks",
    "quota:pokemon:2027-01-06",
    "bredele:vus:123",
    "bredele:jour:2027-01-06:123",
    "bacduel:ajouts",
    "passeport:140:123:bredele",
  ])
    assert.equal(classerCle(cle), "garder", cle);
  for (const cle of [
    "pokedex:state",
    "passeport:140:123",
    "passeport:140:123:manches",
    "passeport:140:bredele:x",
    "tresor:derniere_ile",
    "bacduel:contestations",
    "bacduel:records",
    "frame:season:140",
    "anagram:state",
  ])
    assert.equal(classerCle(cle), "effacer", cle);
  for (const cle of ["nouveauPrefixe:x", "cle-sans-prefixe"])
    assert.equal(classerCle(cle), "inconnue", cle);
});

test("classerCles : résumé par préfixe", () => {
  const { resume } = classerCles([
    "pokedex:a",
    "pokedex:b",
    "quota:x",
    "mystere:1",
  ]);
  assert.deepEqual(resume, {
    garder: { quota: 1 },
    effacer: { pokedex: 2 },
    inconnue: { mystere: 1 },
  });
});

if (Redis.isFake) {
  test("purgerJeux : aperçu sans effacement, puis effacement des seules clés des jeux (faux Redis)", async () => {
    const redis = new Redis();
    // « purgetest-pokedex » : préfixe inconnu, jamais effacé
    for (const cle of [
      "pokedex:purgetest",
      "bacduel:ajouts",
      "bredele:vus:purgetest",
      "predictions:purgetest",
      "purgetest-pokedex",
    ])
      await redis.set(cle, "1");

    const apercu = await purgerJeux(redis);
    assert.equal(apercu.effacees, 0);
    assert.ok(apercu.effacer.includes("pokedex:purgetest"));
    assert.equal(await redis.get("pokedex:purgetest"), "1");

    const purge = await purgerJeux(redis, { ecrire: true });
    assert.ok(purge.effacees >= 1);
    assert.equal(await redis.get("pokedex:purgetest"), null);
    for (const cle of [
      "bacduel:ajouts",
      "bredele:vus:purgetest",
      "predictions:purgetest",
      "purgetest-pokedex",
    ])
      assert.equal(await redis.get(cle), "1", cle);
  });
}
