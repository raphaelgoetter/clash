import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CRONS, cronUtc, heureCron, heureRondeCron, formatHeure, dateCloture, instantCron, jourDeJeu } from "./horairesCrons.js";
import { parisInstant } from "./meowRules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKFLOWS = path.resolve(__dirname, "..", "..", ".github", "workflows");

// Crons actifs (lignes non commentées) d'un workflow : [[h, m], …]
function cronsDuWorkflow(fichier) {
  const texte = fs.readFileSync(path.join(WORKFLOWS, fichier), "utf8");
  return [...texte.matchAll(/^\s*-\s*cron:\s*"(\d+) (\d+) \* \* \*"/gm)].map(([, m, h]) => [Number(h), Number(m)]);
}

test("chaque workflow porte les crons déclarés dans horairesCrons.js", () => {
  for (const [jeu, { workflow, crons }] of Object.entries(CRONS)) {
    assert.deepEqual(cronsDuWorkflow(workflow), crons, `${workflow} (${jeu})`);
  }
});

test("crons du matin entre 7h02 et 7h14 UTC, minute paire distincte", () => {
  const minutes = Object.keys(CRONS).map((jeu) => cronUtc(jeu));
  for (const { h, m } of minutes) {
    assert.equal(h, 7);
    assert.ok(m >= 2 && m <= 14 && m % 2 === 0, `minute ${m}`);
  }
  assert.equal(new Set(minutes.map(({ m }) => m)).size, minutes.length);
});

test("affichage en heure de Paris, été comme hiver", () => {
  const hiver = Date.UTC(2026, 11, 3, 12);
  const ete = Date.UTC(2026, 6, 3, 12);
  assert.equal(heureCron("marioclash", hiver), "8h02");
  assert.equal(heureCron("marioclash", ete), "9h02");
  assert.equal(heureCron("pont", hiver, 1), "14h04");
  assert.equal(heureCron("tresor", hiver, 1), "18h04");
  assert.equal(heureCron("tresor", ete), "9h14");
  assert.equal(heureRondeCron("pokedex", ete), 9);
  assert.equal(formatHeure(8), "8h");
  assert.equal(formatHeure(8, 30), "8h30");
});

test("clôture des inscriptions à l'heure du cron, J + n", () => {
  assert.equal(dateCloture("meow", 2, new Date(Date.UTC(2026, 11, 3, 15))), "2026-12-05T07:04:00.000Z");
  assert.equal(instantCron("meow", "2026-12-05"), Date.UTC(2026, 11, 5, 7, 4));
});

test("jourDeJeu : de 8h à 8h, heure de Paris", () => {
  const a = (date, h, min = 0) => parisInstant(date, h) + min * 60_000;
  assert.equal(jourDeJeu(a("2026-11-16", 8)), "2026-11-16");
  assert.equal(jourDeJeu(a("2026-11-17", 0, 30)), "2026-11-16");
  assert.equal(jourDeJeu(a("2026-11-17", 7, 59)), "2026-11-16");
  assert.equal(jourDeJeu(a("2026-07-02", 7, 59)), "2026-07-01");
});
