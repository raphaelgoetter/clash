import assert from "assert";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Redis } from "@upstash/redis";
import * as intrus from "./intrus.js";
import * as triviaGeek from "./triviageek.js";
import { buildGridSvg } from "./intrusImage.js";

// Ce test écrit dans Redis : il ne doit jamais tourner sur l'Upstash de prod.
if (!Redis.isFake) {
  throw new Error("intrus.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement");
}

console.log("Running intrus tests...");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMAGES_DIR = path.resolve(__dirname, "..", "data", "jeux-visuels", "intrus", "images");

// Catalogue : au moins 30 manches, 4 Pokémon distincts, chacun dans une
// seule manche, une lignée par manche (vérifiée à la génération), artwork
// présent, et un seul Pokémon isolé quel que soit le critère regardé : le
// bon intrus, par les critères annoncés de la manche.
const manches = await intrus.loadManches();
assert.ok(manches.length >= 30, `au moins 30 manches (${manches.length})`);
const vus = new Set();
manches.forEach((m, i) => {
  assert.strictEqual(m.numero, i + 1, `numero ${m.numero}`);
  assert.ok(intrus.CRITERES_MANCHE[m.critere], `critère manche ${m.numero}`);
  assert.strictEqual(m.pokemons.length, 4, `4 Pokémon manche ${m.numero}`);
  for (const p of m.pokemons) {
    assert.ok(!vus.has(p.id), `Pokémon ${p.nom} réutilisé (manche ${m.numero})`);
    vus.add(p.id);
    assert.ok(p.nom && intrus.ENERGIES.includes(p.energie) && p.types.length >= 1 && p.types.length <= 2, `fiche de ${p.nom}`);
    assert.ok(Number.isInteger(p.generation) && typeof p.evolue === "boolean" && typeof p.legendaire === "boolean", `fiche de ${p.nom}`);
    assert.ok(fs.existsSync(path.join(IMAGES_DIR, `${p.id}.png`)), `artwork ${p.id}.png`);
  }
  const iso = intrus.isolements(m.pokemons);
  const isoles = m.pokemons.filter((_, k) => iso[k].length);
  assert.deepStrictEqual(isoles.map((p) => p.id), [m.intrus], `manche ${m.numero} : un seul intrus possible`);
  const k = m.pokemons.findIndex((p) => p.id === m.intrus);
  assert.deepStrictEqual(iso[k], intrus.CRITERES.filter((c) => intrus.CRITERES_MANCHE[m.critere].includes(c)), `critères manche ${m.numero}`);
  assert.ok(!intrus.expliquer(m).includes("—"), `explication manche ${m.numero}`);
});
for (const c of Object.keys(intrus.CRITERES_MANCHE)) {
  assert.ok(manches.some((m) => m.critere === c), `au moins une manche « ${c} »`);
}
console.log("✓ catalogue valide");

// Unicité : deux Pokémon isolés (Énergie et génération) → manche refusée.
const fiche = (id, energie, types, generation, evolue = false) => ({ id, nom: `P${id}`, energie, types, evolue, legendaire: false, generation });
const ambigue = [fiche(1, "Feu", ["Feu"], 1), fiche(2, "Feu", ["Feu"], 1), fiche(3, "Feu", ["Feu"], 2), fiche(4, "Eau", ["Eau"], 1)];
assert.strictEqual(intrus.isolements(ambigue).filter((l) => l.length).length, 2);
// Type : 3 Pokémon partagent Vol (doubles types), l'intrus ne l'a pas.
const vol = [fiche(1, "Incolore", ["Normal", "Vol"], 1), fiche(2, "Psy", ["Spectre", "Vol"], 1), fiche(3, "Plante", ["Insecte", "Vol"], 1), fiche(4, "Psy", ["Psy"], 1)];
assert.deepStrictEqual(intrus.isolements(vol), [[], [], [], ["type"]]);
console.log("✓ règle d'unicité");

// Entrée du moteur : l'intrus est toujours options[0], avec son artwork.
const catalog = await intrus.loadTriviaCatalog();
const premiere = catalog[0];
const intrus1 = manches[0].pokemons.find((p) => p.id === manches[0].intrus);
assert.strictEqual(premiere.id, "i001");
assert.strictEqual(premiere.options[0], intrus1.nom);
assert.strictEqual(premiere.images[0], `${intrus1.id}.png`);
assert.strictEqual(premiere.optionNotes.length, 4);
assert.ok(premiere.explication.includes(intrus1.nom));
assert.ok(premiere.label.includes(intrus1.nom));
assert.throws(() => intrus.parseIntrusEntry({ ...manches[0], intrus: -1 }), /inconnu/);
console.log("✓ entrées du moteur");

// Image : 4 artworks, les 4 lettres et les noms.
const svg = buildGridSvg(["A", "B", "C", "D"].map((letter, i) => ({ letter, dataUrl: "data:image/png;base64,AA==", nom: `Poké${i} & co` })));
assert.strictEqual((svg.match(/<image /g) || []).length, 4);
for (const l of ["A", "B", "C", "D"]) assert.ok(svg.includes(`>${l}</text>`));
assert.ok(svg.includes(">Poké0 &amp; co</text>"), "nom échappé sous l'artwork");
console.log("✓ grille 2×2");

// Manche complète, isolée de Trivia Geek.
const { state, order } = await intrus.startNewGame("salon-test");
assert.strictEqual(state.gameId, "i001");
const bonne = intrus.getCorrectLetter(order);
const mauvaise = intrus.LETTERS.find((l) => l !== bonne);
for (const [id, lettre] of [["u1", bonne], ["u2", mauvaise]]) {
  const correct = intrus.checkAnswer(order, lettre);
  const { participant } = await intrus.recordAnswer(state.gameId, id, id, lettre, correct, intrus.computeScore(correct));
  await intrus.archiveAnswer(state, premiere, id, id, participant.score, participant.answeredAt);
}
const ranking = await intrus.computeSeasonRanking(state.seasonId);
assert.deepStrictEqual(ranking.map((r) => [r.discordId, r.totalScore]), [["u1", 1], ["u2", 0]]);
assert.strictEqual(await intrus.isGamePosted("i001"), true);
assert.strictEqual(await intrus.isGamePosted("i002"), false);
assert.ok(premiere.label.startsWith((await intrus.getTriviaRoundLabel("i001")).replace(/…$/, "")));
assert.strictEqual(await triviaGeek.readState(), null, "Trivia Geek intact");
console.log("✓ manche Intrus isolée de Trivia Geek");

console.log("All intrus tests passed.");
