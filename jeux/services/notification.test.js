// Notifications et inscrits : liste lue dans les réactions ✅ (bots exclus,
// pages de 100, cache), repli sur le rôle MINI-JEUX quand la liste n'est pas
// configurée (serveur actuel) ou illisible. Aucun appel réseau réel.

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_MENTIONS,
  champsNotification,
  inscritsConfigures,
  lireInscrits,
  membreAutoriseAuxJeux,
  texteRefusDuel,
  viderCacheInscrits,
} from "./notification.js";
import { versV2 } from "../discord/composantsV2.js";

const NOW = Date.UTC(2026, 11, 23, 12);
const ID = (n) => String(100000000000000000n + BigInt(n));
const sauvegarde = {};
const VARIABLES = [
  "DISCORD_CHANNEL_JEUX_INSCRITS",
  "DISCORD_MESSAGE_JEUX_INSCRITS",
  "DISCORD_GUILD_ID",
];

beforeEach(() => {
  for (const v of VARIABLES) sauvegarde[v] = process.env[v];
  viderCacheInscrits();
});
afterEach(() => {
  for (const v of VARIABLES) {
    if (sauvegarde[v] === undefined) delete process.env[v];
    else process.env[v] = sauvegarde[v];
  }
  viderCacheInscrits();
});

const configurer = () => {
  process.env.DISCORD_CHANNEL_JEUX_INSCRITS = "111";
  process.env.DISCORD_MESSAGE_JEUX_INSCRITS = "222";
  process.env.DISCORD_GUILD_ID = "333";
};

// Faux Discord : réactions servies par pages de 100 après `after`.
function fauxDiscord(users, { status = 200 } = {}) {
  const appels = [];
  const fetchImpl = async (url) => {
    appels.push(url);
    if (status !== 200) return { ok: false, status, json: async () => ({}) };
    const after = new URL(url).searchParams.get("after");
    const debut = after ? users.findIndex((u) => u.id === after) + 1 : 0;
    return {
      ok: true,
      status,
      json: async () => users.slice(debut, debut + 100),
    };
  };
  return { fetchImpl, appels };
}

test("serveur actuel (liste non configurée) : aucune lecture, texte du rôle", async () => {
  delete process.env.DISCORD_CHANNEL_JEUX_INSCRITS;
  delete process.env.DISCORD_MESSAGE_JEUX_INSCRITS;
  const { fetchImpl, appels } = fauxDiscord([{ id: ID(1) }]);
  assert.equal(inscritsConfigures(), false);
  assert.equal(await lireInscrits({ fetchImpl, now: NOW }), null);
  assert.equal(appels.length, 0);
  assert.equal(
    texteRefusDuel(),
    "Tu n'as pas le rôle nécessaire (MINI-JEUX) pour lancer une partie.",
  );
});

test("inscrits : bots exclus, plusieurs pages, cache puis relecture fraîche", async () => {
  configurer();
  const users = [
    { id: ID(0), bot: true },
    ...Array.from({ length: 150 }, (_, i) => ({ id: ID(i + 1) })),
  ];
  const { fetchImpl, appels } = fauxDiscord(users);
  const ids = await lireInscrits({ fetchImpl, now: NOW });
  assert.equal(ids.length, 150);
  assert.ok(!ids.includes(ID(0)));
  assert.equal(appels.length, 2);
  assert.match(
    appels[0],
    /\/channels\/111\/messages\/222\/reactions\/%E2%9C%85\?limit=100$/,
  );
  await lireInscrits({ fetchImpl, now: NOW + 30_000 });
  assert.equal(appels.length, 2, "cache");
  await lireInscrits({ fetchImpl, now: NOW + 30_000, frais: true });
  assert.equal(appels.length, 4, "relecture fraîche");
});

test("liste illisible : null (repli sur le rôle)", async () => {
  configurer();
  const { fetchImpl } = fauxDiscord([], { status: 403 });
  assert.equal(await lireInscrits({ fetchImpl, now: NOW }), null);
});

test("duels : inscrit autorisé, non-inscrit refusé avec le lien d'inscription", async () => {
  configurer();
  const { fetchImpl } = fauxDiscord([{ id: ID(1) }]);
  const membre = (id) => ({ member: { user: { id }, roles: [] } });
  assert.equal(
    await membreAutoriseAuxJeux(membre(ID(1)), { fetchImpl, now: NOW }),
    true,
  );
  assert.equal(
    await membreAutoriseAuxJeux(membre(ID(2)), { fetchImpl, now: NOW }),
    false,
  );
  assert.match(
    texteRefusDuel(),
    /réaction ✅ sur \[ce message\]\(https:\/\/discord\.com\/channels\/333\/111\/222\)/,
  );
});

test("champsNotification : inscrits, rôle (états anciens compris), personne", () => {
  const ids = Array.from({ length: 120 }, (_, i) => ID(i + 1));
  const users = champsNotification({ users: ids });
  assert.equal(users.allowed_mentions.users.length, MAX_MENTIONS);
  assert.ok(users.content.length <= 2000);
  assert.deepEqual(users.allowed_mentions.parse, []);
  assert.deepEqual(champsNotification({ roles: ["999"] }), {
    content: "<@&999>",
    allowed_mentions: { parse: [], roles: ["999"] },
  });
  assert.deepEqual(
    champsNotification("999"),
    champsNotification({ roles: ["999"] }),
  );
  assert.deepEqual(champsNotification({ users: [] }), {});
  assert.deepEqual(champsNotification(null), {});
});

test("versV2 : mentions des inscrits en tête, rôle d'un état ancien, rien sans cible", () => {
  const embeds = [{ title: "T", description: "D" }];
  const inscrits = versV2(embeds, [], { users: [ID(1), ID(2)] });
  assert.equal(inscrits.components[0].content, `<@${ID(1)}> <@${ID(2)}>`);
  assert.deepEqual(inscrits.allowed_mentions, {
    parse: [],
    users: [ID(1), ID(2)],
  });
  const ancien = versV2(embeds, [], "999");
  assert.equal(ancien.components[0].content, "<@&999>");
  const sans = versV2(embeds, [], null);
  assert.equal(sans.allowed_mentions, undefined);
  assert.equal(sans.components[0].type, 17);
});
