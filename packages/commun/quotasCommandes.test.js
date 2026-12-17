import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Redis } from "@upstash/redis";
import { QUOTAS, jourParis, memoriserMessage, nomCommande, quotaDe, verifierQuota as verifier } from "./quotasCommandes.js";

// Message de refus seul (null si autorisée)
const verifierQuota = async (...args) => (await verifier(...args)).refus;

if (!Redis.isFake) throw new Error("Test à lancer sur le faux Redis (npm test)");

const redis = new Redis();
// 17/12/2026 à 23 h 30 à Paris (22 h 30 UTC)
const SOIR = Date.UTC(2026, 11, 17, 22, 30);
const LENDEMAIN = Date.UTC(2026, 11, 17, 23, 30);

const commande = (name, { id = "111", sous = null, options = [] } = {}) => ({
  type: 2,
  member: { user: { id } },
  data: { name, options: sous ? [{ type: 1, name: sous, options }] : options },
});

const lancer = async (n, body, now) => {
  const refus = [];
  for (let i = 0; i < n; i++) refus.push(await verifierQuota(body, { redis, now }));
  return refus;
};

test("jour calendaire à l'heure de Paris", () => {
  assert.equal(jourParis(SOIR), "2026-12-17");
  assert.equal(jourParis(LENDEMAIN), "2026-12-18");
});

test("nom de commande avec sous-commande, /pokemon seul = vitrine", () => {
  assert.equal(nomCommande(commande("pokemon", { sous: "skins" })), "pokemon skins");
  assert.equal(nomCommande(commande("pokemon")), "pokemon vitrine");
  assert.equal(nomCommande(commande("stats")), "stats");
  assert.equal(nomCommande({ type: 3, data: { custom_id: "x" } }), null);
});

test("commandes sans limite : aucune requête, toujours autorisées", async () => {
  for (const nom of ["help", "late", "late-ping", "discord-link"]) {
    assert.equal(quotaDe(commande(nom), SOIR), null);
  }
  assert.equal(quotaDe(commande("blacklist", { sous: "consulte" }), SOIR), null);
  const refus = await lancer(30, commande("help"), SOIR);
  assert.ok(refus.every((r) => r === null));
});

test("1 par joueur et par jour : /matchup-gdc", async () => {
  const [premier, second] = await lancer(2, commande("matchup-gdc", { id: "201" }), SOIR);
  assert.equal(premier, null);
  assert.match(second, /une fois par jour/);
  // Un autre joueur n'est pas bloqué, ni le même joueur le lendemain
  assert.equal(await verifierQuota(commande("matchup-gdc", { id: "202" }), { redis, now: SOIR }), null);
  assert.equal(await verifierQuota(commande("matchup-gdc", { id: "201" }), { redis, now: LENDEMAIN }), null);
});

test("1 par jour pour tout le serveur : /pokemon skins et /mini-jeux", async () => {
  assert.equal(await verifierQuota(commande("pokemon", { id: "301", sous: "skins" }), { redis, now: SOIR }), null);
  assert.match(await verifierQuota(commande("pokemon", { id: "302", sous: "skins" }), { redis, now: SOIR }), /sur le serveur/);
  // La vitrine garde son propre compteur, par joueur
  assert.equal(await verifierQuota(commande("pokemon", { id: "302", sous: "vitrine" }), { redis, now: SOIR }), null);
  assert.equal(await verifierQuota(commande("mini-jeux", { id: "303" }), { redis, now: SOIR }), null);
  assert.match(await verifierQuota(commande("mini-jeux", { id: "304" }), { redis, now: SOIR }), /sur le serveur/);
});

test("10 par joueur et par jour : duels et commandes TrustRoyale", async () => {
  const quatre = await lancer(11, commande("quatre", { id: "401" }), SOIR);
  assert.ok(quatre.slice(0, 10).every((r) => r === null));
  assert.match(quatre[10], /10 fois par jour/);
  // Compteur propre à chaque duel
  assert.equal(await verifierQuota(commande("punto", { id: "401" }), { redis, now: SOIR }), null);
  const stats = await lancer(11, commande("stats", { id: "402" }), SOIR);
  assert.equal(stats.filter(Boolean).length, 1);
});

test("Redis en erreur ou trop lent : commande autorisée", async () => {
  const enPanne = { pipeline: () => { throw new Error("hors service"); } };
  assert.equal(await verifierQuota(commande("matchup-gdc"), { redis: enPanne, now: SOIR }), null);
  const lent = { pipeline: () => ({ incr() { return this; }, expire() { return this; }, exec: () => new Promise(() => {}) }) };
  assert.equal(await verifierQuota(commande("matchup-gdc"), { redis: lent, now: SOIR, delaiMs: 20 }), null);
});

test("chaque commande limitée existe dans scripts/registerCommands.js", () => {
  const source = readFileSync(new URL("../../scripts/registerCommands.js", import.meta.url), "utf8");
  for (const [nom, regle] of Object.entries(QUOTAS)) {
    if (regle.cle) continue; // alias d'une autre commande
    for (const partie of nom.split(" ")) {
      assert.ok(source.includes(`name: "${partie}"`), `commande inconnue : /${nom}`);
    }
  }
});

test("limite de serveur : lien du message du jour mémorisé puis donné dans le refus", async () => {
  const body = { ...commande("mini-jeux-champions", { id: "501" }), token: "jeton", application_id: "app", guild_id: "g1", channel_id: "c1" };
  const premier = await verifier(body, { redis, now: SOIR });
  assert.equal(premier.refus, null);
  assert.equal(premier.cleMessage, "quota:mini-jeux-champions:2026-12-17:message");
  // Discord n'a pas encore créé la réponse différée au premier essai
  const appels = [];
  const fetch = async (url) => {
    appels.push(url);
    return appels.length === 1 ? { ok: false } : { ok: true, json: async () => ({ id: "m9", channel_id: "c1" }) };
  };
  await memoriserMessage(body, premier.cleMessage, { redis, fetch, pauseMs: 0 });
  assert.equal(appels[0], "https://discord.com/api/v10/webhooks/app/jeton/messages/@original");
  assert.equal(appels.length, 2);
  const second = await verifier(commande("mini-jeux-champions", { id: "502" }), { redis, now: SOIR });
  assert.match(second.refus, /Le message du jour : https:\/\/discord\.com\/channels\/g1\/c1\/m9$/);
  assert.equal(second.cleMessage, null);
  // Limite par joueur : rien à mémoriser
  assert.equal((await verifier(commande("stats", { id: "503" }), { redis, now: SOIR })).cleMessage, null);
});

test("lien introuvable : refus sans lien", async () => {
  await verifier(commande("pokemon", { id: "601", sous: "classement" }), { redis, now: SOIR });
  const refus = await verifierQuota(commande("pokemon", { id: "602", sous: "classement" }), { redis, now: SOIR });
  assert.doesNotMatch(refus, /message du jour/);
});
