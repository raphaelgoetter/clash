// « ⚡ Les plus rapides » : un seul message par manche, au 5e joueur qui
// trouve, dans le salon général pour une manche publique (salon de la manche
// sinon), sans ping. Aucun appel Discord réel : fetch est remplacé.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { construireMessage, formaterDelai, noterTrouve, SEUIL_RAPIDES } from "../../services/plusRapides.js";
import { salonDuMessage, signalerTrouve } from "./plusRapides.js";

if (!Redis.isFake) {
  throw new Error("plusRapides.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement");
}

const DEBUT = Date.parse("2027-01-02T18:10:00Z");
const apres = (s) => new Date(DEBUT + s * 1000).toISOString();

async function avecFauxDiscord(env, fn) {
  const vraiFetch = globalThis.fetch;
  const avant = {};
  for (const [k, v] of Object.entries({ DISCORD_TOKEN: "test", ...env })) {
    avant[k] = process.env[k];
    process.env[k] = v;
  }
  const appels = [];
  globalThis.fetch = async (url, opts = {}) => {
    appels.push({ url: String(url), method: opts.method ?? "GET", body: opts.body ? JSON.parse(opts.body) : null });
    return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
  };
  try {
    await fn(appels);
  } finally {
    globalThis.fetch = vraiFetch;
    for (const [k, v] of Object.entries(avant)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("délai lisible", () => {
  assert.equal(formaterDelai(42_000), "42 s");
  assert.equal(formaterDelai(133_000), "2 min 13 s");
  assert.equal(formaterDelai(3_900_000), "1 h 5 min");
  assert.equal(formaterDelai(183_600_000), "2 j 3 h");
});

test("liste au 5e joueur seulement, une fois, du plus rapide au moins rapide (faux Redis)", async () => {
  const noter = (id, s) => noterTrouve({ prefixe: "pendu", gameId: "t1", discordId: id, pseudo: `J${id}`, at: apres(s) });
  // Ordre d'arrivée différent de l'ordre des heures de réponse
  for (const [id, s] of [["1", 50], ["2", 10], ["3", 30], ["4", 20]]) assert.equal(await noter(id, s), null);
  assert.equal(await noter("2", 5), null, "même joueur : compté une fois");
  const liste = await noter("5", 40);
  assert.deepEqual(liste.map((r) => r.pseudo), ["J2", "J4", "J3", "J5", "J1"]);
  assert.equal(await noter("6", 60), null, "message déjà publié");
  assert.equal(SEUIL_RAPIDES, 5);
  assert.equal(await noterTrouve({ prefixe: "triviageek", gameId: "t1", discordId: "1", at: apres(1) }), null, "QCM exclu");

  assert.equal(
    construireMessage({ prefixe: "pendu", debut: DEBUT, rapides: liste.slice(0, 2), salonJeux: "99" }),
    "# ⚡ Pendu : les 2 plus rapides\nLe mini-jeu du Pendu a commencé, 2 participants ont déjà trouvé le mot, à toi de jouer dans <#99> !\n\n1\\. J2 (10 s)\n2\\. J4 (20 s)",
  );
});

test("salon du message : général pour une manche publique, salon de la manche sinon", () => {
  const env = { DISCORD_CHANNEL_JEUX_PUBLIC: "pub", DISCORD_CHANNEL_GENERAL: "gen" };
  assert.equal(salonDuMessage("pub", env), "gen");
  assert.equal(salonDuMessage("test", env), "test");
  assert.equal(salonDuMessage("pub", { DISCORD_CHANNEL_JEUX_PUBLIC: "pub" }), null, "salon général non configuré");
});

test("salon général manquant : message publié dès qu'il est configuré (faux Redis)", async () => {
  await avecFauxDiscord({ DISCORD_CHANNEL_JEUX_PUBLIC: "pub", DISCORD_CHANNEL_GENERAL: "" }, async (appels) => {
    for (let i = 1; i <= 5; i++) {
      await signalerTrouve({ prefixe: "platpays", gameId: "pp1", channelId: "pub", debut: DEBUT, discordId: String(i), pseudo: `P${i}`, at: apres(i * 10) });
    }
    assert.equal(appels.filter((a) => a.method === "POST").length, 0, "rien sans salon");
    process.env.DISCORD_CHANNEL_GENERAL = "gen";
    await signalerTrouve({ prefixe: "platpays", gameId: "pp1", channelId: "pub", debut: DEBUT, discordId: "6", pseudo: "P6", at: apres(70) });
    const posts = appels.filter((a) => a.method === "POST");
    assert.equal(posts.length, 1);
    assert.ok(posts[0].body.content.includes("1\\. P1 (10 s)"), "les 5 premiers, pas le 6e");
    assert.ok(!posts[0].body.content.includes("P6"));
  });
});

test("publication dans le salon général, sans ping (faux Redis)", async () => {
  await avecFauxDiscord({ DISCORD_CHANNEL_JEUX_PUBLIC: "pub", DISCORD_CHANNEL_GENERAL: "gen" }, async (appels) => {
    for (let i = 1; i <= 6; i++) {
      await signalerTrouve({ prefixe: "zoom2", gameId: "z9", channelId: "pub", debut: DEBUT, discordId: String(i), pseudo: `P${i}`, at: apres(i * 61) });
    }
    const posts = appels.filter((a) => a.method === "POST");
    assert.equal(posts.length, 1, "un seul message");
    assert.ok(posts[0].url.endsWith("/channels/gen/messages"));
    assert.deepEqual(posts[0].body.allowed_mentions, { parse: [] });
    assert.ok(posts[0].body.content.startsWith("# ⚡ Zoom logo : les 5 plus rapides\nLe mini-jeu de Zoom logo a commencé, cinq participants ont déjà trouvé la bonne réponse, à toi de jouer dans <#pub> !\n\n1\\. P1 (1 min 1 s)"));
    assert.ok(!posts[0].body.content.includes("<@"), "aucune mention");
  });
});
