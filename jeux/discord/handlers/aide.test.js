// /aide de Kévina : chaque commande du bot des jeux y figure, message
// éphémère sous la limite de Discord.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildAideMessage } from "./aide.js";
import { SERVEUR_AVANT_PREMIERE_ID } from "../../serveur.js";

const racine = join(dirname(fileURLToPath(import.meta.url)), "../../..");

// JEUX_COMMANDS lu dans le texte de scripts/registerCommands.js (jamais importé).
function jeuxCommands() {
  const source = readFileSync(join(racine, "scripts/registerCommands.js"), "utf8");
  const bloc = source.match(/const JEUX_COMMANDS = new Set\(\[([\s\S]*?)\]\)/);
  assert.ok(bloc, "JEUX_COMMANDS introuvable dans scripts/registerCommands.js");
  return [...bloc[1].matchAll(/"([a-z0-9-]+)"/g)].map(([, c]) => c);
}

test("/aide liste chaque commande de Kévina (phase 3 : tout ouvert)", () => {
  const { content } = buildAideMessage(3);
  const commandes = jeuxCommands();
  assert.ok(commandes.length >= 10);
  // Avant-première : /bredele n'est pas listée (refusée là où /aide répond)
  const listees = commandes.filter((c) => c !== "aide" && !(SERVEUR_AVANT_PREMIERE_ID && c === "bredele"));
  if (SERVEUR_AVANT_PREMIERE_ID) assert.ok(!content.includes("/bredele"), "/bredele listée pendant l'avant-première");
  for (const commande of listees) {
    assert.ok(content.includes(`\`/${commande}\``) || content.includes(`\`/${commande} `), `/${commande} absente de /aide`);
  }
});

test("/aide : éphémère, sous 2000 caractères, sans tiret cadratin", () => {
  const message = buildAideMessage(3);
  assert.equal(message.flags, 64);
  assert.ok(message.content.length <= 2000, `${message.content.length} caractères`);
  assert.ok(!message.content.includes("—"));
});
