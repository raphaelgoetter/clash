import assert from "assert";
import { REFONTE_SEASON, REFONTE_PAIRS, REMPLACEMENTS, getRefonteGame, getWiredGame, groupLabel } from "./refonte.js";
import { getActiveCultureGame } from "./jeuxculture.js";
import { getActiveBlindGame } from "./jeuxaveugle.js";
import { getActiveLetterGame } from "./jeuxdelettres.js";
import { getActiveVisualGame } from "./jeuxvisuels.js";
import { getActiveClashGame, publicationWeekday, CLASH_WEEKDAY } from "./jeuxclash.js";
import { countRemainingWeekdayOccurrences } from "./saison.js";
import { computeSeasonMancheTotal as triviaMancheTotal } from "./trivia.js";
import { computeSeasonMancheTotal as zoomMancheTotal } from "./zoom.js";

console.log("Running refonte tests...");

const GROUPS = {
  culture: getActiveCultureGame,
  aveugle: getActiveBlindGame,
  lettres: getActiveLetterGame,
  visuels: getActiveVisualGame,
  clash: getActiveClashGame,
};

// Avant la bascule (octobre 2026 = 137), aucun groupe n'a de jeu actif.
for (const [group, getActive] of Object.entries(GROUPS)) assert.strictEqual(getActive(137), null, group);
console.log("✓ aucun jeu avant la bascule");

// Jeu attendu, compte tenu des remplacements prévus (REMPLACEMENTS).
const attendu = (group, seasonId, game) =>
  (REMPLACEMENTS[group] ?? []).find((r) => r.ancien === game && seasonId >= r.saison)?.nouveau ?? game;
for (const [group, getActive] of Object.entries(GROUPS)) {
  const bascule = REFONTE_SEASON[group];
  const [premier, second] = REFONTE_PAIRS[group];
  assert.strictEqual(getRefonteGame(group, bascule - 1), null, group);
  assert.strictEqual(getActive(bascule), attendu(group, bascule, premier), group);
  assert.strictEqual(getActive(bascule + 1), attendu(group, bascule + 1, second), group);
  assert.strictEqual(getActive(bascule + 2), attendu(group, bascule + 2, premier), group);
  assert.strictEqual(getActive(bascule + 11), attendu(group, bascule + 11, second), group);
}
console.log("✓ nouvelles paires à partir de la saison de bascule");

// Novembre 2026 = 1er jeu de chaque nouvelle paire, décembre = 2nd.
assert.strictEqual(getActiveCultureGame(138), "synopsis");
assert.strictEqual(getActiveBlindGame(138), "triviageek");
assert.strictEqual(getActiveLetterGame(138), "concept");
assert.strictEqual(getActiveVisualGame(138), "zoom2");
assert.strictEqual(getActiveVisualGame(139), "platpays");
assert.strictEqual(getActiveCultureGame(139), "frame");
assert.strictEqual(getActiveBlindGame(139), "intrus");
assert.strictEqual(getActiveLetterGame(139), "pelemele");
console.log("✓ calendrier novembre/décembre");

// Jeux prêts : seuls ceux de REFONTE_PRETS, dans leur propre paire (Zoom
// carte n'est jamais lancé par le groupe visuels).
assert.strictEqual(getWiredGame("visuels", 139, "zoom"), null);
for (const [group, getActive] of Object.entries(GROUPS)) {
  // Concept (lettres, novembre 2026) est supprimé : plus jamais lancé
  for (const s of [138, 139]) {
    const jeu = getActive(s);
    assert.strictEqual(getWiredGame(group, s, jeu), jeu === "concept" ? null : jeu, `${group} ${s}`);
  }
}
console.log("✓ seuls les jeux prêts sont lancés après la bascule");

// Groupe Curiosités : rien avant la bascule, puis Trivia (nov.) / Zoom truc
// (déc.), jamais Zoom truc et Zoom logo le même mois.
assert.strictEqual(getActiveClashGame(137), null);
assert.strictEqual(getActiveClashGame(138), "trivia");
assert.strictEqual(getActiveClashGame(139), "zoom");
// Sékoidon remplace le Trivia à partir de janvier 2027 (140) ; le Trivia
// garde novembre 2026 (récap et historique).
assert.strictEqual(getActiveClashGame(140), "sekoidon");
assert.strictEqual(getActiveClashGame(141), "zoom");
assert.strictEqual(getActiveClashGame(142), "sekoidon");
assert.strictEqual(getWiredGame("clash", 138, "trivia"), "trivia");
assert.strictEqual(getWiredGame("clash", 140, "trivia"), null);
assert.strictEqual(getWiredGame("clash", 140, "sekoidon"), "sekoidon");
assert.strictEqual(getWiredGame("clash", 138, "sekoidon"), null);
// Dans les yeux remplace L'Intrus du Pokédex à partir de février 2027 (141) ;
// L'Intrus garde décembre 2026 (récap et historique).
assert.strictEqual(getActiveBlindGame(139), "intrus");
assert.strictEqual(getActiveBlindGame(140), "triviageek");
assert.strictEqual(getActiveBlindGame(141), "yeux");
assert.strictEqual(getActiveBlindGame(143), "yeux");
assert.strictEqual(getWiredGame("aveugle", 139, "intrus"), "intrus");
assert.strictEqual(getWiredGame("aveugle", 141, "intrus"), null);
assert.strictEqual(getWiredGame("aveugle", 141, "yeux"), "yeux");
assert.strictEqual(getWiredGame("aveugle", 139, "yeux"), null);
// Le Pendu remplace Concept (supprimé, jamais relancé) à partir de janvier
// 2027 (140) ; Pêle-mêle garde les mois impairs.
assert.strictEqual(getActiveLetterGame(140), "pendu");
assert.strictEqual(getActiveLetterGame(141), "pelemele");
assert.strictEqual(getActiveLetterGame(142), "pendu");
assert.strictEqual(getWiredGame("lettres", 138, "concept"), null);
assert.strictEqual(getWiredGame("lettres", 140, "pendu"), "pendu");
assert.strictEqual(getWiredGame("lettres", 139, "pendu"), null);
for (let s = 138; s < 150; s++) {
  assert.ok(!(getActiveClashGame(s) === "zoom" && getActiveVisualGame(s) === "zoom2"), `saison ${s}`);
}
// Créneau : ancien jour jusqu'en octobre, mardi ensuite (total de manches).
assert.strictEqual(publicationWeekday(137, 3), 3);
assert.strictEqual(publicationWeekday(138, 3), CLASH_WEEKDAY);
const oct = new Date("2026-10-28T18:00:00Z");
const nov = new Date("2026-11-03T18:00:00Z");
const dec = new Date("2026-12-01T18:00:00Z");
assert.strictEqual(triviaMancheTotal(1, oct), 1 + countRemainingWeekdayOccurrences(oct, 3));
assert.strictEqual(triviaMancheTotal(1, nov), 1 + countRemainingWeekdayOccurrences(nov, CLASH_WEEKDAY));
assert.strictEqual(zoomMancheTotal(1, dec), 1 + countRemainingWeekdayOccurrences(dec, CLASH_WEEKDAY));
console.log("✓ groupe Clash (alternance et créneau du mardi)");

assert.strictEqual(groupLabel("aveugle", 137), "🙈 Jeux à l'aveugle");
assert.strictEqual(groupLabel("aveugle", 138), "🎮 Culture geek");
console.log("✓ libellés de groupe selon la saison");
