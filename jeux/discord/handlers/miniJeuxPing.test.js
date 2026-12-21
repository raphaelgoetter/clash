// Verrou de ping des mini-jeux hebdomadaires : hors salon public (`isPublic`
// absent ou faux), jamais de ping du rôle MINI-JEUX, même avec noPing: false.
// Couvre deux jeux à modal (Concept, Dans les yeux) et le moteur Trivia (Trivia), manche et
// récap de fin de saison, et Cache-cache (hors paires, sans récap). Aucun appel Discord réel : fetch est remplacé.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { postConcept, postSeasonRecap as recapConcept } from "./concept.js";
import { postTrivia, postSeasonRecap as recapTrivia } from "./trivia.js";
import * as conceptSvc from "../../services/concept.js";
import * as triviaSvc from "../../services/trivia.js";
import { postCacheCache } from "./cachecache.js";
import { postYeux, postSeasonRecap as recapYeux } from "./yeux.js";
import * as yeuxSvc from "../../services/yeux.js";

if (!Redis.isFake) {
  throw new Error("miniJeuxPing.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement");
}

const SAISON_FINIE = 900;
const ROLE_ID = "42";

// Remplace fetch le temps du test : rôles du serveur (MINI-JEUX = 42), puis
// réponse générique pour les messages.
async function avecFauxDiscord(fn) {
  const vraiFetch = globalThis.fetch;
  const envAvant = { token: process.env.DISCORD_TOKEN, guild: process.env.DISCORD_GUILD_ID };
  process.env.DISCORD_TOKEN = "test";
  process.env.DISCORD_GUILD_ID = "guild-test";
  const appels = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    appels.push({ url: u, method: opts.method ?? "GET", body: opts.body ? JSON.parse(opts.body) : null });
    if (u.includes("/roles")) return new Response(JSON.stringify([{ id: ROLE_ID, name: "MINI-JEUX" }]), { status: 200 });
    return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
  };
  try {
    await fn(appels);
  } finally {
    globalThis.fetch = vraiFetch;
    for (const [cle, nom] of [["token", "DISCORD_TOKEN"], ["guild", "DISCORD_GUILD_ID"]]) {
      if (envAvant[cle] === undefined) delete process.env[nom];
      else process.env[nom] = envAvant[cle];
    }
  }
}

function postsMessages(appels) {
  return appels.filter((a) => a.method === "POST" && a.url.endsWith("/messages"));
}

function assertSansPing(post) {
  assert.equal(post.body.content, undefined);
  assert.equal(post.body.allowed_mentions, undefined);
  assert.ok(!JSON.stringify(post.body).includes("<@&"), "aucune mention de rôle");
}

const JEUX = [
  { nom: "Concept", post: postConcept, recap: recapConcept, svc: conceptSvc, prefixe: "concept" },
  { nom: "Trivia (moteur QCM)", post: postTrivia, recap: recapTrivia, svc: triviaSvc, prefixe: "trivia" },
  { nom: "Dans les yeux", post: postYeux, recap: recapYeux, svc: yeuxSvc, prefixe: "yeux" },
];

for (const jeu of JEUX) {
  test(`${jeu.nom} : jamais de ping hors salon public, manche et récap (faux Redis)`, async () => {
    await avecFauxDiscord(async (appels) => {
      // noPing: false volontaire : le verrou interne doit suffire hors public
      await jeu.post("salon-test", { force: true, noPing: false });
      await jeu.post("salon-test", { force: true, noPing: false, isPublic: false });
      const r = new Redis({});
      await r.zincrby(`${jeu.prefixe}:season:${SAISON_FINIE}`, 5, "123");
      assert.ok((await jeu.svc.computeSeasonRanking(SAISON_FINIE)).length > 0, "classement de saison amorcé");
      await jeu.recap("salon-test", SAISON_FINIE, SAISON_FINIE + 1, { noPing: false });

      const posts = postsMessages(appels);
      assert.equal(posts.length, 3);
      posts.forEach(assertSansPing);
      assert.ok(appels.every((a) => !a.url.includes("/roles")), "aucune lecture des rôles");

      // Salon public : le ping du rôle part bien (manche et récap)
      appels.length = 0;
      await jeu.post("salon-public", { force: true, noPing: false, isPublic: true });
      await jeu.recap("salon-public", SAISON_FINIE, SAISON_FINIE + 1, { noPing: false, isPublic: true });
      const publics = postsMessages(appels);
      assert.equal(publics.length, 2);
      for (const p of publics) assert.equal(p.body.content, `<@&${ROLE_ID}>`);

      // Public avec --no-ping : toujours sans ping
      appels.length = 0;
      await jeu.post("salon-public", { force: true, noPing: true, isPublic: true });
      postsMessages(appels).forEach(assertSansPing);
    });
    await new Redis({}).del(`${jeu.prefixe}:season:${SAISON_FINIE}`);
  });
}

test("Cache-cache : jamais de ping hors salon public (faux Redis)", async () => {
  await avecFauxDiscord(async (appels) => {
    await postCacheCache("salon-test", { force: true, noPing: false });
    await postCacheCache("salon-test", { force: true, noPing: false, isPublic: false });
    const posts = postsMessages(appels);
    assert.equal(posts.length, 2);
    posts.forEach(assertSansPing);
    assert.ok(appels.every((a) => !a.url.includes("/roles")), "aucune lecture des rôles");

    appels.length = 0;
    await postCacheCache("salon-public", { force: true, noPing: false, isPublic: true });
    assert.equal(postsMessages(appels)[0].body.content, `<@&${ROLE_ID}>`);

    appels.length = 0;
    await postCacheCache("salon-public", { force: true, noPing: true, isPublic: true });
    postsMessages(appels).forEach(assertSansPing);
  });
});
