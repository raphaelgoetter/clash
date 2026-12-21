import assert from "assert";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Redis } from "@upstash/redis";
import { normalizeAnswer } from "@clash/commun/textNormalize.js";
import * as yeux from "./yeux.js";
import { renderYeuxStages, cadrageBandeau, SERRE } from "./yeuxImage.js";

// Ce test écrit dans Redis : il ne doit jamais tourner sur l'Upstash de prod.
if (!Redis.isFake) {
  throw new Error("yeux.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement");
}

console.log("Running yeux tests...");

const IMAGES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "jeux-visuels", "yeux", "images");
const CATEGORIES = ["cinema", "musique", "sport", "personnalite"];

// Barème de Zoom logo : -1 par erreur, indice domaine -1, indice image -3, plancher 1.
assert.strictEqual(yeux.computeScore(0, false), 10);
assert.strictEqual(yeux.computeScore(0, false, true), 9);
assert.strictEqual(yeux.computeScore(1, true, true), 5);
assert.strictEqual(yeux.computeScore(9, true, true), 1);
console.log("✓ barème");

// Catalogue : numero = position, image JPEG aux bonnes dimensions, cadrage
// plausible, nom complet accepté, aucun terme accepté pour deux personnes.
const catalog = await yeux.loadYeuxCatalog();
const vus = new Map();
catalog.forEach((e, i) => {
  const ref = `n° ${e.numero}`;
  assert.strictEqual(e.numero, i + 1, ref);
  assert.strictEqual(e.image, `${yeux.gameIdFor(e)}.jpg`, `image nommée d'après le gameId (${ref})`);
  assert.ok(CATEGORIES.includes(e.categorie), `catégorie (${ref})`);
  assert.ok(typeof e.domaine === "string" && e.domaine.trim(), `domaine (${ref})`);
  assert.ok(yeux.checkAnswer(e, e.nom), `nom complet accepté (${ref})`);
  const { x, y, largeur } = e.yeux;
  assert.ok([x, y].every((v) => v > 0 && v < 1) && largeur > 0 && largeur <= 1, `cadrage (${ref})`);
  const jpg = fs.readFileSync(path.join(IMAGES_DIR, e.image));
  assert.strictEqual(jpg.toString("hex", 0, 2), "ffd8", `JPEG (${ref})`);
  for (const terme of e.accepte) {
    const t = normalizeAnswer(terme);
    assert.ok(t.length >= 2, `terme trop court (${ref})`);
    assert.ok(!vus.has(t), `« ${t} » accepté pour ${vus.get(t)} et ${e.nom}`);
    vus.set(t, e.nom);
  }
});
assert.strictEqual(new Set(catalog.map(yeux.gameIdFor)).size, catalog.length, "gameId uniques");
assert.strictEqual(fs.readdirSync(IMAGES_DIR).length, catalog.length, "aucune image orpheline");
console.log("✓ catalogue valide");

// Ordre : chaque catégorie répartie sur toute la liste (écart minimal entre deux
// personnalités de même catégorie, proportionnel à sa rareté), bouclage compris.
const effectifs = {};
for (const e of catalog) effectifs[e.categorie] = (effectifs[e.categorie] || 0) + 1;
catalog.forEach((e, i) => {
  const ecart = Math.max(2, Math.floor((catalog.length / effectifs[e.categorie]) * 0.6));
  for (let d = 1; d < ecart; d++) {
    const suivant = catalog[(i + d) % catalog.length];
    assert.notStrictEqual(e.categorie, suivant.categorie, `${e.nom} (n° ${e.numero}) et ${suivant.nom} : trop proches`);
  }
});
console.log("✓ catégories réparties");

// Réponse : nom de famille (ou nom de scène) en mots entiers, prénom facultatif.
const musk = catalog.find((e) => e.nom === "Elon Musk");
assert.strictEqual(yeux.checkAnswer(musk, "Elon Musk"), true);
assert.strictEqual(yeux.checkAnswer(musk, "musk"), true);
assert.strictEqual(yeux.checkAnswer(musk, "Ellon Musk"), true, "prénom mal écrit toléré");
assert.strictEqual(yeux.checkAnswer(musk, "Muskogee"), false, "pas de sous-chaîne");
const funes = catalog.find((e) => e.nom === "Louis de Funès");
assert.strictEqual(yeux.checkAnswer(funes, "de funes"), true);
assert.strictEqual(yeux.checkAnswer(funes, "Louis de Funès"), true);
const chalamet = catalog.find((e) => e.nom === "Timothée Chalamet");
assert.strictEqual(yeux.checkAnswer(chalamet, "timothee chalamet"), true);
assert.strictEqual(yeux.checkAnswer(chalamet, "Timothée"), false, "le prénom seul ne suffit pas");
const lepen = catalog.find((e) => e.nom === "Marine Le Pen");
assert.strictEqual(yeux.checkAnswer(lepen, "le pen"), true);
assert.strictEqual(yeux.checkAnswer(lepen, "Marine"), false);
console.log("✓ vérification des réponses");

// Cadrage : bandeau 3:1, serré plus étroit que l'indice, toujours dans la photo.
for (const e of catalog) {
  for (const facteur of [SERRE, 1]) {
    const { x, y, cw, ch } = cadrageBandeau(e, facteur);
    assert.ok(Math.abs(cw / ch - 3) < 1e-9, `format 3:1 (n° ${e.numero})`);
    assert.ok(x >= 0 && y >= 0 && x + cw <= e.width + 1e-6 && y + ch <= e.height + 1e-6, `dans la photo (n° ${e.numero})`);
  }
  assert.ok(cadrageBandeau(e, SERRE).cw < cadrageBandeau(e, 1).cw, `serré plus étroit (n° ${e.numero})`);
}
console.log("✓ cadrages");

// Rendu des trois images d'une entrée, sans Redis ni Blob.
const rendu = renderYeuxStages(catalog[0], fs.readFileSync(path.join(IMAGES_DIR, catalog[0].image)));
for (const etape of ["stage0", "stage1", "reveal"]) {
  assert.strictEqual(rendu[etape].buffer.toString("hex", 0, 4), "89504e47", etape);
}
console.log("✓ rendu des images");

// Manche complète : indices, tentative ratée, résolution, archive.
assert.strictEqual(await yeux.isGamePosted("y001"), false, "anti-spoiler avant publication");
const { state, entry } = await yeux.startNewGame("salon-test");
assert.strictEqual(state.gameId, "y001");
assert.strictEqual(entry, catalog[0]);
assert.strictEqual(await yeux.isGamePosted("y001"), true);
assert.strictEqual(await yeux.isGamePosted("y002"), false);
assert.strictEqual((await yeux.recordHintUsed("y001", "u1", "u1")).alreadyUsed, false);
assert.strictEqual((await yeux.recordHintUsed("y001", "u1", "u1")).alreadyUsed, true);
assert.strictEqual((await yeux.recordDomaineHintUsed("y001", "u1", "u1")).alreadyUsed, false);
await yeux.recordAttempt("y001", "u1", "u1");
const { participant, score } = await yeux.markSolved("y001", "u1", "u1");
assert.strictEqual(score, 5, "10 - 1 (1 erreur) - 3 (indice image) - 1 (indice domaine)");
await yeux.archiveSolve(state, entry, "u1", "u1", score, participant.solvedAt);
await yeux.archiveSolve(state, entry, "u1", "u1", score, participant.solvedAt); // double soumission
const { score: s2, participant: p2 } = await yeux.markSolved("y001", "u2", "u2");
await yeux.archiveSolve(state, entry, "u2", "u2", s2, p2.solvedAt);
const ranking = await yeux.computeSeasonRanking(state.seasonId);
assert.deepStrictEqual(ranking.map((r) => [r.discordId, r.totalScore]), [["u2", 10], ["u1", 5]]);
assert.strictEqual(await yeux.getYeuxRoundLabel("y001"), entry.nom);
assert.strictEqual((await yeux.getAllArchivedResults())[0].answer, entry.nom);
console.log("✓ manche complète");

// Manche suivante : purge de la progression, archives conservées.
const suivante = await yeux.startNewGame("salon-test");
assert.strictEqual(suivante.state.gameId, "y002");
assert.strictEqual(await yeux.readParticipant("y001", "u1"), null);
assert.strictEqual((await yeux.getAllArchivedResults()).length, 2);

await yeux.resetGame();
assert.strictEqual(await yeux.readState(), null);
assert.strictEqual(await yeux.isGamePosted("y001"), false);
assert.strictEqual((await yeux.getAllArchivedResults()).length, 0);
console.log("✓ manche suivante et remise à zéro");
