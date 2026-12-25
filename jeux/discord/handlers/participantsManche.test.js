// Pied commun des mini-jeux (participantsManche.js) : « 👥 N participants ·
// 📆 Nouvelle manche : … », mis à jour à chaque nouveau joueur seulement,
// sans changer l'URL de l'image (pièce jointe gardée) ni les boutons.
// Couvre Pêle-mêle, le Pendu (participant au clic sur Jouer) et le moteur QCM (Trivia).
// Aucun appel Discord réel : fetch est remplacé.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { postPeleMele, handleModalSubmit as peleMeleSubmit } from "./pelemele.js";
import { postPendu, handleJouer as penduJouer, handleLettre as penduLettre } from "./pendu.js";
import { postTrivia, handleAnswerButton as triviaAnswer } from "./trivia.js";
import * as peleMeleSvc from "../../services/pelemele.js";
import * as penduSvc from "../../services/pendu.js";
import * as triviaSvc from "../../services/trivia.js";

if (!Redis.isFake) {
  throw new Error("participantsManche.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement");
}

const WEBHOOK = "https://discord.com/api/v10/webhooks/app/jeton/messages/@original";

async function avecFauxDiscord(fn) {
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

// Post de la manche puis modifications du pied (salon `salon`)
function postEtEditions(appels, salon) {
  const post = appels.find((a) => a.method === "POST" && a.url.endsWith(`/channels/${salon}/messages`));
  const editions = appels.filter((a) => a.method === "PATCH" && a.url.includes(`/channels/${salon}/messages/`));
  return { post, editions };
}

function verifierPieds({ post, editions }, jour, attendus) {
  const pied = `📆 Nouvelle manche : ${jour} prochain.`;
  assert.equal(post.body.embeds[0].footer.text, pied, "pas de compteur tant qu'aucun participant");
  assert.deepEqual(
    editions.map((e) => e.body.embeds[0].footer.text),
    attendus.map((n) => `👥 ${n} participant${n > 1 ? "s" : ""} · ${pied}`),
  );
  for (const edition of editions) {
    assert.equal(edition.body.embeds[0].image?.url, post.body.embeds[0].image?.url, "même URL d'image");
    assert.equal(edition.body.embeds[0].description, post.body.embeds[0].description);
    assert.equal(edition.body.components, undefined, "boutons inchangés");
  }
}

test("Pêle-mêle : participant au premier nom trouvé (faux Redis)", async () => {
  await avecFauxDiscord(async (appels) => {
    await postPeleMele("salon-pelemele", { force: true });
    const state = await peleMeleSvc.readState();
    const { pool } = await peleMeleSvc.loadRoundLists(state);
    const [premier, second] = peleMeleSvc.computeValidWordsForDraw(pool, state.letters).map((w) => w.fr);

    await peleMeleSubmit(WEBHOOK, state.gameId, "joueur-a", "A", premier);
    await peleMeleSubmit(WEBHOOK, state.gameId, "joueur-a", "A", second); // pas un nouveau participant
    await peleMeleSubmit(WEBHOOK, state.gameId, "joueur-b", "B", "Xyzzy"); // nom inconnu
    await peleMeleSubmit(WEBHOOK, state.gameId, "joueur-b", "B", second);

    verifierPieds(postEtEditions(appels, "salon-pelemele"), "samedi", [1, 2]);
  });
});

test("Pendu : participant au premier clic sur Jouer (faux Redis)", async () => {
  await avecFauxDiscord(async (appels) => {
    await postPendu("salon-pendu", { force: true });
    const { gameId } = await penduSvc.readState();
    const sansAttente = { attendre: false };

    await penduJouer(WEBHOOK, gameId, "joueur-a", "A", sansAttente);
    await penduLettre(WEBHOOK, gameId, "joueur-a", "E", sansAttente); // pas un nouveau participant
    await penduJouer(WEBHOOK, gameId, "joueur-a", "A", sansAttente); // reprise de sa partie
    await penduJouer(WEBHOOK, gameId, "joueur-b", "B", sansAttente);
    await penduJouer(WEBHOOK, "autre-manche", "joueur-c", "C", sansAttente); // manche terminée

    verifierPieds(postEtEditions(appels, "salon-pendu"), "samedi", [1, 2]);
  });
});

test("Trivia : participant à la réponse, une seule fois (faux Redis)", async () => {
  await avecFauxDiscord(async (appels) => {
    await postTrivia("salon-trivia", { force: true });
    const state = await triviaSvc.readState();

    await triviaAnswer(WEBHOOK, state.gameId, "A", "joueur-a", "A");
    await triviaAnswer(WEBHOOK, state.gameId, "B", "joueur-a", "A"); // déjà répondu

    const { post, editions } = postEtEditions(appels, "salon-trivia");
    assert.equal(editions.length, 1);
    assert.match(editions[0].body.embeds[0].footer.text, /^👥 1 participant · 📆 Nouvelle manche : \S+ prochain\.$/);
    assert.equal(editions[0].body.embeds[0].image?.url, post.body.embeds[0].image?.url);
  });
});
