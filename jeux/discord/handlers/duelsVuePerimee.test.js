// Vue dépassée à Bang! et Quatre à la suite : le numéro du coup affiché
// (`d.coups`) est dans le custom_id ; un double clic ou un clic sur une vue
// antérieure est refusé (« Le plateau a changé depuis ») au lieu d'être
// joué au tour suivant. Redis en mémoire, TOUS les appels Discord
// interceptés (aucun message réel).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";

if (!Redis.isFake) throw new Error("À lancer avec registerFakeRedis.js (npm test)");

const PERIME = "Le plateau a changé depuis";
// Corps des PATCH/POST envoyés à Discord (vues éphémères et messages publics)
const envois = [];
const fetchReel = globalThis.fetch;
const setTimeoutReel = globalThis.setTimeout;
const tokenReel = process.env.DISCORD_TOKEN;

before(() => {
  process.env.DISCORD_TOKEN = "faux";
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith("https://discord.test") && !u.startsWith("https://discord.com")) {
      throw new Error(`Appel réseau inattendu : ${u}`);
    }
    if (init.body) envois.push(init.body);
    if (init.method === "POST") return new Response(JSON.stringify({ id: `m-${envois.length}` }));
    return new Response("{}");
  };
  // Pauses instantanées (réflexion de Kévina, explosions, surveillance du délai)
  globalThis.setTimeout = (fn, _ms, ...args) => setTimeoutReel(fn, 0, ...args);
});

after(() => {
  globalThis.fetch = fetchReel;
  globalThis.setTimeout = setTimeoutReel;
  if (tokenReel === undefined) delete process.env.DISCORD_TOKEN;
  else process.env.DISCORD_TOKEN = tokenReel;
});

const membre = (id, nom) => ({ member: { user: { id, username: nom } }, channel_id: "salon" });
const perimeEnvoye = (depuis) => envois.slice(depuis).some((b) => b.includes(PERIME));

test("route : numéro de coup et mode lus dans la fin du custom_id", async () => {
  const { lireCoupEtMode } = await import("../routes/duels.js");
  assert.deepEqual(lireCoupEtMode(["7"]), { coup: 7, pvp: false });
  assert.deepEqual(lireCoupEtMode(["7", "pvp"]), { coup: 7, pvp: true });
  // Anciens boutons sans numéro de coup
  assert.deepEqual(lireCoupEtMode([]), { coup: null, pvp: false });
  assert.deepEqual(lireCoupEtMode(["pvp"]), { coup: null, pvp: true });
});

test("Quatre à la suite contre Kévina : double clic refusé, un seul coup joué", async () => {
  const h = await import("./quatreDuel.js");
  const { readDuel } = await import("../../services/quatreDuel.js");
  const W = "https://discord.test/q-solo";
  await h.handleQuatreCommand(W, membre("q-solo", "Alice"));
  assert.ok(envois.some((b) => b.includes("quatreduel_poser:3:0")), "numéro du coup absent du bouton ⬇️");
  const depuis = envois.length;
  const opts = { coup: 0, channelId: "salon", pseudo: "Alice" };
  await Promise.all([h.handleQuatrePoser(W, "q-solo", 3, opts), h.handleQuatrePoser(W, "q-solo", 3, opts)]);
  const d = await readDuel("q-solo");
  // Coup du joueur et réponse de Kévina, pas de second coup du joueur
  assert.equal(d.coups, 2);
  assert.equal(d.colonnes[3].filter((s) => s === "joueur").length, 1);
  assert.ok(perimeEnvoye(depuis), "second clic non signalé");
  // Flèche d'une vue dépassée : refusée aussi
  const avant = envois.length;
  await h.handleQuatreCurseur(W, "q-solo", 4, { coup: 0 });
  assert.ok(perimeEnvoye(avant));
  // Flèche de la vue à jour : pion déplacé
  const ok = envois.length;
  await h.handleQuatreCurseur(W, "q-solo", 4, { coup: 2 });
  assert.ok(!perimeEnvoye(ok));
  assert.ok(envois.slice(ok).some((b) => b.includes("quatreduel_poser:4:2")));
  // Ancien bouton sans numéro : accepté
  await h.handleQuatrePoser(W, "q-solo", 0, { channelId: "salon", pseudo: "Alice" });
  assert.equal((await readDuel("q-solo")).coups, 4);
});

test("Quatre à la suite en 1v1 : double clic refusé", async () => {
  const h = await import("./quatreDuel.js");
  const { readPvp } = await import("../../services/quatreDuel.js");
  await h.handleQuatrePvpCommand("https://discord.test/qa", membre("qa", "Alice"));
  await h.handleQuatreOuvrir("https://discord.test/qb", membre("qb", "Bob"));
  const p = await readPvp();
  const actif = p.sieges[p.duel.actif];
  const W = `https://discord.test/${actif}`;
  const depuis = envois.length;
  const opts = { pvp: true, coup: 0 };
  await Promise.all([h.handleQuatrePoser(W, actif, 3, opts), h.handleQuatrePoser(W, actif, 3, opts)]);
  const apres = await readPvp();
  assert.equal(apres.duel.coups, 1);
  assert.ok(perimeEnvoye(depuis));
});

test("Bang! contre Kévina : double clic refusé, un seul dé posé", async () => {
  const h = await import("./grilleDuel.js");
  const { readDuel } = await import("../../services/grilleDuel.js");
  const W = "https://discord.test/g-solo";
  await h.handleGrilleCommand(W, membre("g-solo", "Alice"));
  assert.ok(envois.some((b) => b.includes("grilleduel_poser:1:0")), "numéro du coup absent des boutons");
  const depuis = envois.length;
  const opts = { coup: 0, channelId: "salon", pseudo: "Alice" };
  await Promise.all([h.handleGrillePoser(W, "g-solo", 1, opts), h.handleGrillePoser(W, "g-solo", 1, opts)]);
  const d = await readDuel("g-solo");
  assert.equal(d.coups, 2);
  assert.ok(perimeEnvoye(depuis));
  // Ancien bouton sans numéro : accepté
  await h.handleGrillePoser(W, "g-solo", 0, { channelId: "salon", pseudo: "Alice" });
  assert.equal((await readDuel("g-solo")).coups, 4);
});

test("Bang! en 1v1 : double clic refusé", async () => {
  const h = await import("./grilleDuel.js");
  const { readPvp } = await import("../../services/grilleDuel.js");
  await h.handleGrillePvpCommand("https://discord.test/ga", membre("ga", "Alice"));
  await h.handleGrilleOuvrir("https://discord.test/gb", membre("gb", "Bob"));
  const p = await readPvp();
  const actif = p.sieges[p.duel.actif];
  const W = `https://discord.test/${actif}`;
  const depuis = envois.length;
  const opts = { pvp: true, coup: 0 };
  await Promise.all([h.handleGrillePoser(W, actif, 1, opts), h.handleGrillePoser(W, actif, 1, opts)]);
  assert.equal((await readPvp()).duel.coups, 1);
  assert.ok(perimeEnvoye(depuis));
});

test("Bang! : les règles annoncent le match nul", async () => {
  const h = await import("./grilleDuel.js");
  const depuis = envois.length;
  await h.handleGrilleRegles("https://discord.test/regles");
  assert.ok(envois.slice(depuis).some((b) => b.includes("Match nul")));
});
