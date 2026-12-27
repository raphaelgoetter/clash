import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUserPingFields, getGuildRoles } from "./discordRoles.js";

test("buildUserPingFields : mentionne les vrais identifiants, sans PNJ ni doublon", () => {
  const r = buildUserPingFields(["643461492599029782", "pnj-1", "643461492599029782", "497391862307487751"]);
  assert.equal(r.content, "<@643461492599029782> <@497391862307487751>");
  assert.deepEqual(r.allowed_mentions, { parse: [], users: ["643461492599029782", "497391862307487751"] });
});

test("buildUserPingFields : rien à mentionner → aucun champ", () => {
  assert.deepEqual(buildUserPingFields([]), {});
  assert.deepEqual(buildUserPingFields(["pnj-2"]), {});
});

test("getGuildRoles : rôles du serveur demandé, en cache par serveur, échec non mis en cache", async () => {
  const fetchAvant = globalThis.fetch;
  const envAvant = { guild: process.env.DISCORD_GUILD_ID, token: process.env.DISCORD_TOKEN };
  process.env.DISCORD_GUILD_ID = "serveur-defaut";
  process.env.DISCORD_TOKEN = "jeton";
  const urls = [];
  let enPanne = true;
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (enPanne) return new Response("panne", { status: 500 });
    return new Response(JSON.stringify([{ id: "r1", name: "Lion" }]), { status: 200 });
  };
  try {
    assert.deepEqual(await getGuildRoles("autre-serveur"), []);
    enPanne = false;
    assert.deepEqual(await getGuildRoles("autre-serveur"), [{ id: "r1", name: "Lion" }]);
    assert.deepEqual(await getGuildRoles("autre-serveur"), [{ id: "r1", name: "Lion" }]);
    assert.deepEqual(urls, [
      "https://discord.com/api/v10/guilds/autre-serveur/roles",
      "https://discord.com/api/v10/guilds/autre-serveur/roles",
    ]);
  } finally {
    globalThis.fetch = fetchAvant;
    process.env.DISCORD_GUILD_ID = envAvant.guild ?? "";
    process.env.DISCORD_TOKEN = envAvant.token ?? "";
    if (envAvant.guild === undefined) delete process.env.DISCORD_GUILD_ID;
    if (envAvant.token === undefined) delete process.env.DISCORD_TOKEN;
  }
});
