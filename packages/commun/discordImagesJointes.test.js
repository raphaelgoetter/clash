// Images des messages en pièces jointes : faux fetch, aucun appel réseau.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { activerImagesJointes, joindreImages } from "./discordImagesJointes.js";
import { fetchDiscord } from "./discordFetch.js";

const JEUX = "https://jeux.example";
const SALON = "https://discord.com/api/v10/channels/1/messages";
const MESSAGE = `${SALON}/2`;
const WEBHOOK = "https://discord.com/api/v10/webhooks/3/jeton/messages/@original";

// Faux fetch : images servies par JEUX, message existant pour les GET Discord
function fauxFetch({ attachments = [], embeds = [], statutImage = 200 } = {}) {
  const appels = [];
  const fn = async (url, init = {}) => {
    appels.push({ url, method: init.method || "GET", init });
    if (url.startsWith(JEUX)) {
      return new Response(statutImage === 200 ? new Uint8Array([1, 2, 3]) : "absente", {
        status: statutImage,
        headers: { "Content-Type": "image/webp" },
      });
    }
    if ((init.method || "GET") === "GET") return Response.json({ id: "2", attachments, embeds });
    return Response.json({ id: "2" });
  };
  return { fn, appels };
}

const init = (method, payload) => ({
  method,
  headers: { Authorization: "Bot x", "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});

const lirePayload = (body) => JSON.parse(body instanceof FormData ? body.get("payload_json") : body);

beforeEach(() => activerImagesJointes([JEUX]));
after(() => activerImagesJointes([]));

test("POST : image du préfixe jointe, embed en attachment://", async () => {
  const f = fauxFetch();
  const r = await joindreImages(SALON, init("POST", { embeds: [{ title: "t", image: { url: `${JEUX}/api/x?v=1` } }] }), f.fn);
  assert.ok(r.body instanceof FormData);
  const payload = lirePayload(r.body);
  const nom = payload.embeds[0].image.url.replace("attachment://", "");
  assert.match(nom, /^img-[0-9a-f]{12}\.webp$/);
  assert.deepEqual(payload.attachments, [{ id: 0, filename: nom }]);
  assert.equal(r.body.get("files[0]").name, nom);
  assert.equal(r.headers["Content-Type"], undefined);
  assert.equal(r.headers.Authorization, "Bot x");
  // Pas de GET du message sur un POST
  assert.equal(f.appels.filter((a) => a.url.startsWith("https://discord.com")).length, 0);
});

test("PATCH : image déjà jointe gardée par son id, rien n'est renvoyé", async () => {
  const url = `${JEUX}/api/x?v=1`;
  const premier = lirePayload((await joindreImages(SALON, init("POST", { embeds: [{ image: { url } }] }), fauxFetch().fn)).body);
  const nom = premier.attachments[0].filename;
  const f = fauxFetch({ attachments: [{ id: "99", filename: nom }] });
  const r = await joindreImages(MESSAGE, init("PATCH", { embeds: [{ description: "maj", image: { url } }] }), f.fn);
  assert.equal(typeof r.body, "string");
  const payload = lirePayload(r.body);
  assert.deepEqual(payload.attachments, [{ id: "99" }]);
  assert.equal(payload.embeds[0].image.url, `attachment://${nom}`);
  assert.equal(f.appels.filter((a) => a.url.startsWith(JEUX)).length, 0);
});

test("PATCH : image affichée par l'embed (absente d'`attachments`) gardée par son id", async () => {
  const url = `${JEUX}/api/x?v=1`;
  const nom = lirePayload((await joindreImages(SALON, init("POST", { embeds: [{ image: { url } }] }), fauxFetch().fn)).body).attachments[0].filename;
  const cdn = `https://cdn.discordapp.com/attachments/1/123456/${nom}?ex=6b1e&is=6b1d&hm=abc&`;
  const f = fauxFetch({ embeds: [{ image: { url: cdn, proxy_url: cdn.replace("cdn.discordapp.com", "media.discordapp.net") } }] });
  const payload = lirePayload((await joindreImages(MESSAGE, init("PATCH", { embeds: [{ footer: { text: "maj" }, image: { url } }] }), f.fn)).body);
  assert.deepEqual(payload.attachments, [{ id: "123456" }]);
  assert.equal(payload.embeds[0].image.url, `attachment://${nom}`);
  assert.equal(f.appels.filter((a) => a.url.startsWith(JEUX)).length, 0, "image ni retéléchargée ni renvoyée");
});

test("PATCH de composants V2 : image toujours renvoyée, l'ancienne retirée", async () => {
  const url = `${JEUX}/api/x?v=1`;
  const v2 = { flags: 32768, components: [{ type: 17, components: [{ type: 12, items: [{ media: { url } }] }] }] };
  const nom = lirePayload((await joindreImages(SALON, init("POST", v2), fauxFetch().fn)).body).attachments[0].filename;
  const f = fauxFetch();
  const r = await joindreImages(MESSAGE, init("PATCH", v2), f.fn);
  assert.ok(r.body instanceof FormData);
  const payload = lirePayload(r.body);
  assert.deepEqual(payload.attachments, [{ id: 0, filename: nom }]);
  assert.equal(payload.components[0].components[0].items[0].media.url, `attachment://${nom}`);
  assert.equal(f.appels.filter((a) => a.url.startsWith("https://discord.com")).length, 0, "pas de GET du message");
});

test("PATCH : nouvelle image envoyée, l'ancienne retirée", async () => {
  const f = fauxFetch({ attachments: [{ id: "99", filename: "img-000000000000.webp" }] });
  const r = await joindreImages(WEBHOOK, init("PATCH", { embeds: [{ image: { url: `${JEUX}/api/y` } }] }), f.fn);
  const payload = lirePayload(r.body);
  assert.equal(payload.attachments.length, 1);
  assert.equal(payload.attachments[0].id, 0);
});

test("Même image deux fois et composants V2 : un seul fichier", async () => {
  const url = `${JEUX}/api/z`;
  const payload = {
    flags: 32768,
    components: [{ type: 17, components: [{ type: 12, items: [{ media: { url } }] }, { type: 12, items: [{ media: { url } }] }] }],
  };
  const r = await joindreImages(SALON, init("POST", payload), fauxFetch().fn);
  const sortie = lirePayload(r.body);
  assert.equal(sortie.attachments.length, 1);
  const items = sortie.components[0].components.map((c) => c.items[0].media.url);
  assert.ok(items.every((u) => u === `attachment://${sortie.attachments[0].filename}`));
});

test("Image en erreur : l'URL reste, pas de fichier", async () => {
  const url = `${JEUX}/api/absente`;
  const r = await joindreImages(SALON, init("POST", { embeds: [{ image: { url } }] }), fauxFetch({ statutImage: 404 }).fn);
  const payload = lirePayload(r.body);
  assert.equal(payload.embeds[0].image.url, url);
  assert.deepEqual(payload.attachments, []);
});

test("Rien à faire : autre hôte, corps multipart, attachments explicites, GET, autre route", async () => {
  const f = fauxFetch();
  const autres = [
    [SALON, init("POST", { embeds: [{ image: { url: "https://ailleurs.example/i.png" } }] })],
    [SALON, init("POST", { embeds: [{ image: { url: `${JEUX}/a` } }], attachments: [] })],
    [SALON, { method: "POST", body: new FormData() }],
    [MESSAGE, { method: "GET" }],
    ["https://discord.com/api/v10/guilds/1/roles", init("POST", { embeds: [{ image: { url: `${JEUX}/a` } }] })],
  ];
  for (const [url, i] of autres) assert.equal(await joindreImages(url, i, f.fn), i);
  assert.equal(f.appels.length, 0);
});

test("PATCH d'embeds sans image : anciennes pièces jointes retirées ; boutons seuls : inchangé", async () => {
  const f = fauxFetch();
  const r = await joindreImages(MESSAGE, init("PATCH", { embeds: [{ description: "fin" }] }), f.fn);
  assert.deepEqual(lirePayload(r.body).attachments, []);
  const boutons = init("PATCH", { components: [{ type: 1, components: [] }] });
  assert.equal(await joindreImages(MESSAGE, boutons, f.fn), boutons);
});

test("Inactif sans préfixe", async () => {
  activerImagesJointes([]);
  const i = init("POST", { embeds: [{ image: { url: `${JEUX}/a` } }] });
  assert.equal(await joindreImages(SALON, i, fauxFetch().fn), i);
});

test("fetchDiscord envoie le message réécrit", async () => {
  const f = fauxFetch();
  await fetchDiscord(SALON, init("POST", { embeds: [{ image: { url: `${JEUX}/api/x` } }] }), { fetch: f.fn });
  const envoi = f.appels.find((a) => a.url === SALON);
  assert.ok(envoi.init.body instanceof FormData);
});
