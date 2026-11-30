// Réessai sur 429 Discord : fetch et sleep injectés, aucune attente réelle,
// aucun appel réseau.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { fetchDiscord, _resetPauseGlobale } from "./discordFetch.js";

const reponse = (status, corps = {}, headers = {}) =>
  new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json", ...headers } });

// Faux fetch qui renvoie les réponses dans l'ordre et compte les appels
function fauxFetch(...reponses) {
  const appels = [];
  const fn = async (url, init) => {
    appels.push({ url, init });
    return reponses[Math.min(appels.length - 1, reponses.length - 1)]();
  };
  return { fn, appels };
}

function fauxSleep() {
  const attentes = [];
  return { fn: async (ms) => attentes.push(ms), attentes };
}

beforeEach(() => _resetPauseGlobale());

test("429 puis 200 : attend retry_after puis réessaie", async () => {
  const f = fauxFetch(() => reponse(429, { retry_after: 1.5 }), () => reponse(200, { id: "m1" }));
  const s = fauxSleep();
  const res = await fetchDiscord("https://discord.com/api/v10/x", { method: "POST" }, { fetch: f.fn, sleep: s.fn });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { id: "m1" });
  assert.equal(f.appels.length, 2);
  assert.equal(f.appels[1].init.method, "POST");
  assert.deepEqual(s.attentes, [1500]);
});

test("429 répétés : abandon après 2 réessais, réponse 429 lisible", async () => {
  const f = fauxFetch(() => reponse(429, { retry_after: 0.5 }));
  const s = fauxSleep();
  const res = await fetchDiscord("u", {}, { fetch: f.fn, sleep: s.fn });
  assert.equal(res.status, 429);
  assert.equal(f.appels.length, 3);
  assert.deepEqual(s.attentes, [500, 500]);
  assert.equal((await res.json()).retry_after, 0.5);
});

test("500 et 404 : jamais réessayés", async () => {
  for (const status of [500, 404]) {
    const f = fauxFetch(() => reponse(status));
    const s = fauxSleep();
    const res = await fetchDiscord("u", {}, { fetch: f.fn, sleep: s.fn });
    assert.equal(res.status, status);
    assert.equal(f.appels.length, 1);
    assert.deepEqual(s.attentes, []);
  }
});

test("Retry-After en en-tête (corps sans retry_after)", async () => {
  const f = fauxFetch(
    () => new Response("trop vite", { status: 429, headers: { "Retry-After": "2" } }),
    () => reponse(200),
  );
  const s = fauxSleep();
  const res = await fetchDiscord("u", {}, { fetch: f.fn, sleep: s.fn });
  assert.equal(res.status, 200);
  assert.deepEqual(s.attentes, [2000]);
});

test("Attente hors budget (5 s cumulés) : pas d'attente, 429 renvoyé", async () => {
  const f = fauxFetch(() => reponse(429, { retry_after: 3 }));
  const s = fauxSleep();
  const res = await fetchDiscord("u", {}, { fetch: f.fn, sleep: s.fn });
  assert.equal(res.status, 429);
  // 3 s attendues une fois, la seconde ferait 6 s > 5 s
  assert.deepEqual(s.attentes, [3000]);
  assert.equal(f.appels.length, 2);
});

test("429 global : l'appel suivant attend la fin de la pause", async () => {
  let t = 1_000_000;
  const now = () => t;
  const s = { attentes: [], fn: async (ms) => s.attentes.push(ms) };
  const f1 = fauxFetch(() => reponse(429, { retry_after: 1, global: true }), () => reponse(200));
  await fetchDiscord("u", {}, { fetch: f1.fn, sleep: s.fn, now });
  // Le temps n'a pas avancé (sleep factice) : pause encore active
  const f2 = fauxFetch(() => reponse(200));
  await fetchDiscord("u", {}, { fetch: f2.fn, sleep: s.fn, now });
  assert.deepEqual(s.attentes, [1000, 1000]);
  t += 2000;
  await fetchDiscord("u", {}, { fetch: f2.fn, sleep: s.fn, now });
  assert.deepEqual(s.attentes, [1000, 1000]);
});
