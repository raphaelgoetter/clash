import { test } from "node:test";
import assert from "node:assert/strict";
import { Resvg } from "@resvg/resvg-js";
import {
  buildCarteSvg,
  buildDosSvg,
  emojiNameCarte,
  formatCarte,
  loadCartesConfig,
  tousLesEmojisCartes,
} from "./cartesEmojis.js";

test("53 emojis aux noms uniques et valides pour Discord", () => {
  const noms = tousLesEmojisCartes().map((e) => e.nom);
  assert.equal(noms.length, 53);
  assert.equal(new Set(noms).size, 53);
  for (const nom of noms) assert.match(nom, /^[a-z0-9_A-Z]{2,32}$/);
});

test("nom d'emoji indépendant du sélecteur de variante des couleurs", () => {
  assert.equal(emojiNameCarte("K", "♣️"), "carte_K_trefle");
  assert.equal(emojiNameCarte("10", "♥"), "carte_10_coeur");
});

test("carte en emoji d'application si son ID est connu, sinon en texte", () => {
  const { emojis } = loadCartesConfig();
  const nom = emojiNameCarte("A", "♠️");
  const avant = emojis[nom];
  try {
    emojis[nom] = "123";
    assert.equal(formatCarte({ rank: "A", suit: "♠️" }), "<:carte_A_pique:123>");
    delete emojis[nom];
    assert.equal(formatCarte({ rank: "A", suit: "♠️" }), "A♠️");
  } finally {
    if (avant) emojis[nom] = avant;
  }
});

test("chaque carte et le dos se rendent en PNG 128×128", () => {
  const svgs = [buildDosSvg(), ...tousLesEmojisCartes().filter((e) => !e.dos).map((e) => buildCarteSvg(e.rang, e.couleur))];
  for (const svg of svgs) {
    const rendu = new Resvg(svg).render();
    assert.equal(rendu.width, 128);
    assert.equal(rendu.height, 128);
  }
});
