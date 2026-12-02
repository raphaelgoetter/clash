import test from "node:test";
import assert from "node:assert";
import { normalizeAnswer } from "./textNormalize.js";

test("normalizeAnswer", () => {
  // accents, casse et ponctuation ignorés
  assert.strictEqual(normalizeAnswer("  Éléphant  "), "elephant");
  assert.strictEqual(normalizeAnswer("N'Djaména"), "n djamena");
  // ligatures développées, comme un joueur les tape au clavier
  assert.strictEqual(normalizeAnswer("Bœuf"), normalizeAnswer("boeuf"));
  assert.strictEqual(normalizeAnswer("Ex æquo"), "ex aequo");
});
