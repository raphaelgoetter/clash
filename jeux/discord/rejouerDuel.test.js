// Bouton 🔁 Rejouer des duels : custom_id émis, puis converti en commande
// slash équivalente par le routeur (même membre, salon et jeton).

import { test } from "node:test";
import assert from "node:assert/strict";
import { COMMANDES_REJOUER, boutonRejouer, commandeRejouer } from "./rejouerDuel.js";
import { ROUTE_PAR_COMMANDE, ROUTE_PAR_FAMILLE, familleCustomId } from "./routes/aiguillage.js";
import { quotaDe } from "@clash/commun/quotasCommandes.js";

const clic = (custom_id) => ({
  type: 3,
  token: "jeton",
  application_id: "app",
  channel_id: "salon",
  member: { user: { id: "42", username: "displaynone" }, roles: ["r"] },
  data: { custom_id, component_type: 2 },
});

test("boutonRejouer : custom_id préfixé, options dans l'ordre, ≤ 100 caractères", () => {
  const b = boutonRejouer("blackjackduel", { adversaire: "1v1", manches: 10 });
  assert.equal(b.custom_id, "blackjackduel_rejouer:adversaire=1v1:manches=10");
  assert.equal(b.label, "Rejouer");
  assert.ok(b.custom_id.length <= 100);
  assert.equal(boutonRejouer("quatreduel", { adversaire: "bot", vide: null }).custom_id, "quatreduel_rejouer:adversaire=bot");
});

test("commandeRejouer : bouton converti en commande du même duel, avec ses options", () => {
  const body = commandeRejouer(clic("bacduel_rejouer:adversaire=bot:difficulte=difficile"));
  assert.equal(body.type, 2);
  assert.equal(body.data.name, "bac");
  assert.deepEqual(
    body.data.options.map((o) => [o.name, o.value]),
    [["adversaire", "bot"], ["difficulte", "difficile"]],
  );
  // Membre, salon et jeton conservés : la réponse part sur le clic
  assert.equal(body.channel_id, "salon");
  assert.equal(body.token, "jeton");
  assert.equal(body.member.user.id, "42");

  const bj = commandeRejouer(clic("blackjackduel_rejouer:adversaire=1v1:manches=10"));
  assert.equal(bj.data.name, "blackjack");
  assert.equal(bj.data.options.find((o) => o.name === "manches").value, 10);
  assert.equal(commandeRejouer(clic("penduduel_rejouer:mode=solo")).data.options[0].value, "solo");
});

test("commandeRejouer : tout autre bouton est ignoré", () => {
  assert.equal(commandeRejouer(clic("quatreduel_regles")), null);
  assert.equal(commandeRejouer(clic("quatreduel_poser:3:1:pvp")), null);
  assert.equal(commandeRejouer(clic("zoom_rejouer:x=1")), null);
  assert.equal(commandeRejouer({ type: 2, data: { name: "quatre" } }), null);
});

test("chaque duel rejouable mène à une commande et une famille de la route des duels", () => {
  for (const [prefixe, commande] of Object.entries(COMMANDES_REJOUER)) {
    assert.equal(ROUTE_PAR_COMMANDE[commande], "duels", commande);
    assert.equal(ROUTE_PAR_FAMILLE[familleCustomId(boutonRejouer(prefixe).custom_id)], "duels", prefixe);
  }
});

test("🔁 Rejouer compte dans le quota du duel (10 par joueur et par jour)", () => {
  for (const [prefixe, commande] of Object.entries(COMMANDES_REJOUER)) {
    const quota = quotaDe(commandeRejouer(clic(boutonRejouer(prefixe).custom_id)));
    assert.equal(quota?.max, 10, prefixe);
    assert.match(quota.cle, new RegExp(`^quota:${commande}:`), prefixe);
  }
});
