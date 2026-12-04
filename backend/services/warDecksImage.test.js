import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { Resvg } from "@resvg/resvg-js";
import { buildWarDecksImage } from "./warDecksImage.js";

// Ce test écrit dans Redis : il ne doit jamais tourner sur l'Upstash de prod.
if (!Redis.isFake) {
  throw new Error(
    "warDecksImage.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement",
  );
}

const ICON_HOST = "https://icones.test/";
const PNG = Buffer.from(
  new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#f00"/></svg>',
  )
    .render()
    .asPng(),
);

// Decks sans résultat : pas de pastilles, donc pas de police Blob requise.
function decks(suffix) {
  return [
    {
      cardIds: [1, 2, 3, 4, 5, 6, 7, 8],
      cardIcons: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${ICON_HOST}${suffix}-${n}.png`),
      matches: [{ opponentName: "Adversaire", score: "1-0", matchup: 0.5 }],
    },
  ];
}

const redis = new Redis({ automaticDeserialization: false });

async function cacheKeys() {
  const [, keys] = await redis.scan(0, { match: "warDecksImage:*" });
  return keys;
}

// fetch simulé : illustrations servies si `iconsOk`, tout le reste en erreur
// (définitions de cartes de l'API Clash comprises).
function mockFetch(iconsOk) {
  globalThis.fetch = async (url) => {
    if (iconsOk && String(url).startsWith(ICON_HOST)) {
      return new Response(PNG, { headers: { "content-type": "image/png" } });
    }
    return new Response("indisponible", { status: 500 });
  };
}

test("image de /matchup-gdc mise en cache puis relue sans nouveau rendu", async () => {
  mockFetch(true);
  const first = await buildWarDecksImage(decks("a"), { cache: true });
  assert.ok(first?.buffer?.length > 0);
  const keys = await cacheKeys();
  assert.equal(keys.length, 1);
  assert.deepEqual(Buffer.from(await redis.get(keys[0]), "base64"), first.buffer);

  // Valeur repère en cache : la relire prouve que resvg n'a pas tourné.
  await redis.set(keys[0], Buffer.from("repere").toString("base64"));
  const second = await buildWarDecksImage(decks("a"), { cache: true });
  assert.equal(second.buffer.toString(), "repere");
});

test("autres decks = autre clé ; rendu dégradé jamais mis en cache", async () => {
  mockFetch(false);
  const before = (await cacheKeys()).length;
  const degraded = await buildWarDecksImage(decks("b"), { cache: true });
  assert.ok(degraded?.buffer?.length > 0);
  assert.equal((await cacheKeys()).length, before);

  mockFetch(true);
  await buildWarDecksImage(decks("b"), { cache: true });
  assert.equal((await cacheKeys()).length, before + 1);
});

test("sans l'option cache (/matchup, Exploit du jour), rien n'est écrit", async () => {
  mockFetch(true);
  const before = (await cacheKeys()).length;
  await buildWarDecksImage(decks("c"));
  assert.equal((await cacheKeys()).length, before);
});
