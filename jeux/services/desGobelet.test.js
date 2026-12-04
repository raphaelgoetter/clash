import { test } from "node:test";
import assert from "node:assert/strict";
import { Resvg } from "@resvg/resvg-js";
import { buildDeGobeletSvg, formatDeGobelet, loadDesGobeletConfig, tousLesEmojisDes } from "./desGobelet.js";

test("6 dés aux noms valides pour Discord", () => {
  const noms = tousLesEmojisDes().map((e) => e.nom);
  assert.deepEqual(noms, [1, 2, 3, 4, 5, 6].map((v) => `gobelet_de_${v}`));
});

test("dé en emoji d'application si son ID est connu, sinon en keycap", () => {
  const { emojis } = loadDesGobeletConfig();
  const avant = emojis.gobelet_de_5;
  try {
    emojis.gobelet_de_5 = "42";
    assert.equal(formatDeGobelet(5), "<:gobelet_de_5:42>");
    delete emojis.gobelet_de_5;
    assert.equal(formatDeGobelet(5), "5️⃣");
  } finally {
    if (avant) emojis.gobelet_de_5 = avant;
  }
});

test("chaque face se rend en PNG 128×128", () => {
  for (const { valeur } of tousLesEmojisDes()) {
    const rendu = new Resvg(buildDeGobeletSvg(valeur)).render();
    assert.equal(rendu.width, 128);
  }
});
