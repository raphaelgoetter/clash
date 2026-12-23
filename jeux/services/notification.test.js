// Rôle des jeux : cible de notification, champs du message, rendu V2 et
// refus d'un duel. Aucun appel réseau réel.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  champsNotification,
  normaliserCible,
  texteRefusDuel,
} from "./notification.js";
import { versV2 } from "../discord/composantsV2.js";
import { ROLE_JEUX } from "../serveur.js";

test("champsNotification : rôle (états anciens compris), rien sans cible", () => {
  assert.deepEqual(champsNotification({ roles: ["999"] }), {
    content: "<@&999>",
    allowed_mentions: { parse: [], roles: ["999"] },
  });
  assert.deepEqual(
    champsNotification("999"),
    champsNotification({ roles: ["999"] }),
  );
  assert.deepEqual(normaliserCible("999"), { roles: ["999"] });
  assert.deepEqual(champsNotification(null), {});
});

test("versV2 : mention du rôle en tête, rien sans cible", () => {
  const embeds = [{ title: "T", description: "D" }];
  const avec = versV2(embeds, [], { roles: ["999"] });
  assert.equal(avec.components[0].content, "<@&999>");
  assert.deepEqual(avec.allowed_mentions, { parse: [], roles: ["999"] });
  assert.equal(versV2(embeds, [], "999").components[0].content, "<@&999>");
  const sans = versV2(embeds, [], null);
  assert.equal(sans.allowed_mentions, undefined);
  assert.equal(sans.components[0].type, 17);
});

test("refus d'un duel : nomme le rôle des jeux", () => {
  assert.equal(
    texteRefusDuel(),
    `Tu n'as pas le rôle nécessaire (${ROLE_JEUX}) pour lancer une partie.`,
  );
  assert.match(
    texteRefusDuel("générer une image"),
    /pour générer une image\.$/,
  );
});
