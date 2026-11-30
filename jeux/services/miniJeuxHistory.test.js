import assert from "assert";
import { Redis } from "@upstash/redis";
import { archiveSolve as archiveFrame } from "./frames.js";
import { archiveAnswer as archiveTrivia } from "./trivia.js";
import { getSeasonWinnersHistory } from "./miniJeuxHistory.js";

// Écrit dans Redis : seulement sur le Redis en mémoire.
if (Redis.isFake) {
  // Octobre 2026 (137) : Frame et Trivia (groupe culture avant la refonte)
  const octobre = { seasonId: 137, startedAt: "2026-10-07T18:04:00Z" };
  await archiveFrame({ ...octobre, gameId: "f1" }, { titre: "Film" }, "1", "Alice", 10, "2026-10-08T10:00:00Z");
  await archiveFrame({ ...octobre, gameId: "f1" }, { titre: "Film" }, "2", "Bob", 4, "2026-10-08T11:00:00Z");
  await archiveTrivia({ ...octobre, gameId: "t1" }, { question: "?", options: ["a"] }, "2", "Bob", 8, "2026-10-09T10:00:00Z");

  const history = await getSeasonWinnersHistory(new Date("2026-12-20T12:00:00Z"));
  const oct = history.find((s) => s.start.toISOString() === new Date("2026-09-30T22:00:00Z").toISOString());
  assert.ok(oct, "saison d'octobre présente");
  const culture = oct.games.find((g) => g.key === "culture");
  assert.ok(culture.label.endsWith("(Trouve le film, Trivia)"), culture.label);
  assert.deepStrictEqual(culture.winners.map((w) => [w.name, w.total]), [["Bob", 12]]);
  // Saison en cours exclue
  assert.ok(!history.some((s) => s.start.getMonth() === 11 && s.start.getFullYear() === 2026));
}

console.log("miniJeuxHistory.test.js OK");
