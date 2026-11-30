import assert from "assert";
import { Redis } from "@upstash/redis";
import { clesArchives, cleIndexArchives, indexerSaisonArchivee } from "./archivesIndex.js";

// Écrit dans Redis : seulement sur le Redis en mémoire.
if (Redis.isFake) {
  const redis = new Redis({});
  let scans = 0;
  const scanOriginal = Redis.prototype.scan;
  Redis.prototype.scan = function (...args) {
    scans++;
    return scanOriginal.apply(this, args);
  };

  // Archives antérieures à l'index : amorçage par un SCAN unique
  await redis.hset("testjeu:archived:138", { "a:1": "{}" });
  await redis.hset("testjeu:archived:99", { "b:1": "{}" });
  await redis.hset("testjeu2:archived:138", { "c:1": "{}" }); // autre jeu, ignoré
  assert.deepStrictEqual(await clesArchives(redis, "testjeu"), ["testjeu:archived:99", "testjeu:archived:138"]);
  assert.strictEqual(scans, 1);

  // Ensuite : l'index seul, alimenté par l'archivage
  await redis.hset("testjeu:archived:139", { "d:1": "{}" });
  await indexerSaisonArchivee(redis, "testjeu", 139);
  assert.deepStrictEqual(await clesArchives(redis, "testjeu"), ["testjeu:archived:99", "testjeu:archived:138", "testjeu:archived:139"]);
  assert.strictEqual(scans, 1);

  // Jeu sans archive : amorcé à vide, plus de SCAN ensuite
  assert.deepStrictEqual(await clesArchives(redis, "vide"), []);
  assert.deepStrictEqual(await clesArchives(redis, "vide"), []);
  assert.strictEqual(scans, 2);

  // Index effacé (reset du jeu) : nouvel amorçage
  await redis.del(cleIndexArchives("testjeu"), "testjeu:archived:99", "testjeu:archived:138", "testjeu:archived:139");
  assert.deepStrictEqual(await clesArchives(redis, "testjeu"), []);
  assert.strictEqual(scans, 3);

  Redis.prototype.scan = scanOriginal;
}

console.log("archivesIndex.test.js OK");
