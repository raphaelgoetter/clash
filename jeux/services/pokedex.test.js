import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import {
  actionCapturer,
  actionEchanger,
  actionTransformer,
  readJoueur,
  readState,
  writeState,
  lireJoueursActifs,
  lireEvenements,
  compteurJour,
  estPerdu,
  resetPokedex,
} from "./pokedex.js";
import { postPokedex, heurePublication, lignesRecap, lignesTop, buildResume, enV2 } from "../discord/handlers/pokedex.js";
import { buildCartesSvg } from "./pokedexImage.js";
import { nouveauJoueur, indexer } from "./pokedexRules.js";

test("heure de publication : 8h18 en hiver, 9h18 en été (cron à 7h18 UTC)", () => {
  assert.equal(heurePublication(new Date(Date.UTC(2026, 11, 3))), "8h18");
  assert.equal(heurePublication(new Date(Date.UTC(2026, 6, 3))), "9h18");
});

test("récap et top : pseudos sans mention, rang au point échappé", () => {
  const index = indexer([{ id: 150, nom: "Mewtwo", rarete: "legendaire" }]);
  const lignes = lignesRecap(
    [
      { type: "legendaire", username: "Alice", id: 150 },
      { type: "palier", valeur: 100, username: "Bob" },
      { type: "presque", username: "Chloé", id: 150 },
    ],
    index,
  );
  assert.deepEqual(lignes, ["🟡 Nouveaux légendaires : Alice (Mewtwo)", "💯 100/150 : Bob", "⏳ Plus qu'un Pokémon : Chloé"]);
  const top = lignesTop(
    [
      { username: "A", total: 90, legendaires: 2 },
      { username: "B", total: 90, legendaires: 2 },
      { username: "C", total: 12, legendaires: 0 },
    ],
    5,
  );
  assert.deepEqual(top, ["1\\. A : 90/150 (🟡 2)", "1\\. B : 90/150 (🟡 2)", "3\\. C : 12/150"]);
});

test("réponses en Components V2 (image en grand) ; ♀ et ♂ dessinés, jamais écrits", () => {
  const v2 = enV2({ embeds: [{ title: "T", description: "D", image: { url: "https://x/i.png" } }], components: [] });
  assert.equal(v2.flags, 1 << 15);
  assert.equal(v2.content, undefined);
  assert.ok(JSON.stringify(v2).includes('"type":12'), "galerie");
  assert.equal(enV2({ content: "Fini" }).components[0].content, "Fini");
  const svg = buildCartesSvg([{ id: 29, etat: "nouveau", nom: "Nidoran♀", rarete: "commun", dataUrl: "" }]);
  assert.ok(!svg.includes("♀"));
  assert.ok(svg.includes(">Nidoran<"));
});

if (Redis.isFake) {
  // Remplace fetch (Discord) le temps d'un test
  async function avecDiscord(fn) {
    const vraiFetch = globalThis.fetch;
    const tokenAvant = process.env.DISCORD_TOKEN;
    process.env.DISCORD_TOKEN = "test";
    const appels = [];
    globalThis.fetch = async (url, opts = {}) => {
      appels.push({ url: String(url), method: opts.method ?? "GET", body: opts.body ? JSON.parse(opts.body) : null });
      return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
    };
    try {
      await fn(appels);
    } finally {
      globalThis.fetch = vraiFetch;
      if (tokenAvant === undefined) delete process.env.DISCORD_TOKEN;
      else process.env.DISCORD_TOKEN = tokenAvant;
    }
  }

  test("capture : une par jour, compteur du jour, pseudo enregistré (faux Redis)", async () => {
    await resetPokedex("test");
    const r = await actionCapturer("test", "u1", "Sacha", 1);
    assert.equal(r.statut, "ok");
    assert.equal(r.prises.length, 3);
    assert.equal((await actionCapturer("test", "u1", "Sacha", 1)).statut, "deja");
    assert.equal((await readJoueur("test", "u1")).n, "Sacha");
    assert.equal(await compteurJour("test", 1), 1);
    assert.equal((await actionCapturer("test", "u1", "Sacha", 2)).prises.length, 4);
    // Rien dans l'espace public
    assert.equal(await readJoueur("public", "u1"), null);
    await resetPokedex("test");
  });

  test("victoire : Mew au premier complet, un seul gagnant, événements du récap (faux Redis)", async () => {
    await resetPokedex("test");
    const { Redis: R } = await import("@upstash/redis");
    const redis = new R({ url: "x", token: "x" });
    // u1 : tout sauf Mewtwo, un double de légendaire ; u2 : pareil
    for (const id of ["u1", "u2"]) {
      const j = nouveauJoueur(id === "u1" ? "Sacha" : "Ondine");
      for (let n = 1; n <= 149; n++) j.c[n - 1] = 1;
      j.c[143] = 2; // Artikodin ×2
      await redis.set(`pokedex:test:joueur:${id}`, JSON.stringify(j));
      await redis.sadd("pokedex:test:inscrits", id);
    }
    const r1 = await actionEchanger("test", "u1", "Sacha", 3, [150], 150);
    assert.equal(r1.statut, "ok");
    assert.ok(r1.victoire);
    assert.ok(r1.apres.special, "Mew offert");
    assert.ok(r1.moments.lignes.some((l) => l.includes("Légendaire n°5/5 : Mewtwo")));
    const r2 = await actionEchanger("test", "u2", "Ondine", 3, [150], 150);
    assert.equal(r2.victoire, false, "un seul gagnant");
    assert.ok(!r2.apres.special);
    const evenements = await lireEvenements("test", 3);
    assert.equal(evenements.filter((e) => e.type === "legendaire").length, 2);
    assert.equal((await actionTransformer("test", "u1", "Sacha", 3, "legendaire")).statut, "interdit");
    await resetPokedex("test");
  });

  test("collection expirée : sortie des actifs, marquée perdue, puis nouveau départ (faux Redis)", async () => {
    await resetPokedex("test");
    await actionCapturer("test", "u1", "Sacha", 1);
    await actionCapturer("test", "u2", "Ondine", 1);
    const { Redis: R } = await import("@upstash/redis");
    await new R({ url: "x", token: "x" }).del("pokedex:test:joueur:u2"); // TTL écoulé
    const actifs = await lireJoueursActifs("test");
    assert.deepEqual(actifs.map((a) => a.discordId), ["u1"]);
    assert.ok(await estPerdu("test", "u2"));
    const r = await actionCapturer("test", "u2", "Ondine", 40);
    assert.ok(r.perdu);
    assert.equal(r.prises.length, 3, "nouveau départ sans bonus");
    assert.deepEqual((await lireJoueursActifs("test")).map((a) => a.discordId).sort(), ["u1", "u2"]);
    await resetPokedex("test");
  });

  test("salon de test : jamais de ping, Components V2, 5 PNJ, récap et top du lendemain, /pokemon (faux Redis)", async () => {
    await resetPokedex("test");
    await resetPokedex("public");
    await avecDiscord(async (appels) => {
      // noPing: false volontaire : le verrou interne doit suffire hors public
      await postPokedex("salon-test", { force: true, noPing: false, isPublic: false, pnj: true });
      await postPokedex("salon-test", { force: true, noPing: false, isPublic: false, pnj: true });
      const posts = appels.filter((a) => a.method === "POST");
      assert.equal(posts.length, 2);
      for (const p of posts) {
        assert.equal(p.body.content, undefined);
        assert.equal(p.body.allowed_mentions, undefined);
        assert.ok(!JSON.stringify(p.body).includes("<@"), "aucune mention");
        assert.equal(p.body.flags, 1 << 15, "Components V2");
      }
      assert.ok(appels.every((a) => !a.url.includes("/roles")), "aucune lecture des rôles");
      assert.equal((await lireJoueursActifs("test")).length, 5);
      const texte = JSON.stringify(posts[1].body);
      assert.ok(texte.includes("Pokédex : jour 2"));
      assert.ok(texte.includes("🏆 Top"));
      assert.ok(texte.includes("Marché du jour"));
      const state = await readState("test");
      assert.equal(state.jour, 2);
      assert.equal(state.marche.length, 5);
      const resume = JSON.stringify(await buildResume("test"));
      assert.ok(resume.includes("5 collectionneurs"));
      assert.ok(resume.includes("Top 10"));
      assert.equal(await readState("public"), null);

      // Salon public : jamais de PNJ, même demandés
      await postPokedex("salon-public", { force: true, noPing: true, isPublic: true, pnj: true });
      assert.equal((await lireJoueursActifs("public")).length, 0);
      // Partie terminée ou en pause : le cron ne publie plus
      const pub = await readState("public");
      await writeState("public", { ...pub, pause: true });
      assert.equal((await postPokedex("salon-public", { isPublic: true, requireActiveState: true })).reason, "pause");
      await writeState("public", { ...pub, termine: { username: "Sacha", jour: 1 } });
      assert.equal((await postPokedex("salon-public", { isPublic: true, force: true })).reason, "termine");
    });
    await resetPokedex("test");
    await resetPokedex("public");
  });
}
