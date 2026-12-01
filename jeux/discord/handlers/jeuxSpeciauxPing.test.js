// Verrou de ping des jeux spéciaux : hors salon public (`isPublic` faux),
// jamais de ping (ni rôle MINI-JEUX ni joueurs), même avec noPing: false.
// Blackjack, Gobelet, Meow, Goblin Hunters et Mario Clash, de l'annonce (ou
// des inscriptions) aux jours suivants ; Robinson, Pont du Troll, Le Coffre
// et le Pokédex ont leur propre test. Annulation faute d'inscrits au premier
// clic après la clôture (Meow, Goblin Hunters) : ping en public seulement,
// une seule annonce. Aucun appel Discord réel : fetch est remplacé.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { postBlackjack } from "./blackjack.js";
import { postGobelet } from "./gobelet.js";
import { postMeow, cloturerInscriptions as cloturerMeow } from "./meow.js";
import { postGoblinHunters, cloturerInscriptions as cloturerGoblinHunters } from "./goblinhunters.js";
import { postMarioClash } from "./marioclash.js";
import { resetBlackjack } from "../../services/blackjack.js";
import { resetGobelet } from "../../services/gobelet.js";
import { resetMeow, readState as readMeow, writeState as writeMeow } from "../../services/meow.js";
import {
  resetGoblinHunters,
  readState as readGoblinHunters,
  writeState as writeGoblinHunters,
} from "../../services/goblinhunters.js";
import { resetMarioClash } from "../../services/marioclash.js";

if (!Redis.isFake) {
  throw new Error("jeuxSpeciauxPing.test.js doit être lancé via `npm test` (Redis en mémoire), jamais directement");
}

const SALON = "salon-test";

// Remplace fetch le temps du test : rôles du serveur (MINI-JEUX = 42), puis
// réponse générique pour tout le reste.
async function avecFauxDiscord(fn) {
  const vraiFetch = globalThis.fetch;
  const envAvant = { token: process.env.DISCORD_TOKEN, guild: process.env.DISCORD_GUILD_ID };
  process.env.DISCORD_TOKEN = "test";
  process.env.DISCORD_GUILD_ID = "guild-test";
  const appels = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    // Corps JSON, ou multipart (image jointe) : charge utile dans payload_json
    let body = null;
    try {
      if (typeof opts.body === "string") body = JSON.parse(opts.body);
      else if (opts.body instanceof FormData) body = JSON.parse(opts.body.get("payload_json"));
    } catch {
      body = null;
    }
    appels.push({ url: u, method: opts.method ?? "GET", body });
    if (u.includes("/roles")) return new Response(JSON.stringify([{ id: "42", name: "MINI-JEUX" }]), { status: 200 });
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

// Messages publiés ou édités dans le salon du jeu
const messagesDuSalon = (appels) =>
  appels.filter((a) => ["POST", "PATCH"].includes(a.method) && a.url.includes(`/channels/${SALON}/messages`) && a.body);

const JEUX = [
  { nom: "Blackjack", post: postBlackjack, reset: resetBlackjack },
  { nom: "Gobelet", post: postGobelet, reset: resetGobelet },
  { nom: "Meow", post: postMeow, reset: resetMeow },
  { nom: "Goblin Hunters", post: postGoblinHunters, reset: resetGoblinHunters },
  { nom: "Mario Clash", post: postMarioClash, reset: resetMarioClash },
];

for (const jeu of JEUX) {
  test(`${jeu.nom} : jamais de ping hors salon public (faux Redis)`, async () => {
    await jeu.reset({ clearManches: true });
    try {
      await avecFauxDiscord(async (appels) => {
        // noPing: false volontaire : le verrou interne doit suffire hors public.
        // Annonce (ou inscriptions), puis deux passages du cron.
        for (let i = 0; i < 3; i++) {
          await jeu.post(SALON, { force: true, forceClose: true, noPing: false, isPublic: false });
        }
        const messages = messagesDuSalon(appels);
        assert.ok(messages.length >= 2, `${messages.length} message(s)`);
        for (const m of messages) {
          assert.equal(m.body.content, undefined);
          assert.equal(m.body.allowed_mentions, undefined);
          assert.ok(!JSON.stringify(m.body).includes("<@&"), "aucune mention de rôle");
        }
        assert.ok(appels.every((a) => !a.url.includes("/roles")), "aucune lecture des rôles");
      });
    } finally {
      await jeu.reset({ clearManches: true });
    }
  });
}

// ── Annulation faute d'inscrits au premier clic après la clôture ──────
// Même publication qu'au passage du cron : nouveau message, ping du rôle
// MINI-JEUX en public seulement, une seule fois même si cron et clic se
// croisent.
const ANNULATIONS = [
  { nom: "Meow", post: postMeow, reset: resetMeow, cloturer: cloturerMeow, readState: readMeow, writeState: writeMeow },
  {
    nom: "Goblin Hunters",
    post: postGoblinHunters,
    reset: resetGoblinHunters,
    cloturer: cloturerGoblinHunters,
    readState: readGoblinHunters,
    writeState: writeGoblinHunters,
  },
];

// Inscriptions ouvertes (aucun inscrit), heure de clôture passée
async function ouvrirPuisClore(jeu, isPublic) {
  await jeu.post(SALON, { noPing: false, isPublic });
  const state = await jeu.readState();
  await jeu.writeState({ ...state, closingAt: new Date(Date.now() - 60_000).toISOString() });
}

const annoncesAnnulation = (appels) =>
  messagesDuSalon(appels).filter((m) => m.method === "POST" && /partie annulée/.test(JSON.stringify(m.body.embeds)));

for (const jeu of ANNULATIONS) {
  test(`${jeu.nom} : annulation au clic, nouveau message avec ping du rôle en public (faux Redis)`, async () => {
    await jeu.reset({ clearManches: true });
    try {
      await avecFauxDiscord(async (appels) => {
        await ouvrirPuisClore(jeu, true);
        appels.length = 0;
        const r = await jeu.cloturer();
        assert.equal(r.annulation, true);
        const annonces = annoncesAnnulation(appels);
        assert.equal(annonces.length, 1);
        assert.equal(annonces[0].body.content, "<@&42>");
        assert.deepEqual(annonces[0].body.allowed_mentions, { parse: [], roles: ["42"] });
        assert.equal((await jeu.readState()).termine, true);
        // Clic suivant et cron : plus rien
        assert.equal((await jeu.cloturer()).skipped, true);
        await jeu.post(SALON, { noPing: false, isPublic: true, requireActiveState: true });
        assert.equal(annoncesAnnulation(appels).length, 1);
      });
    } finally {
      await jeu.reset({ clearManches: true });
    }
  });

  test(`${jeu.nom} : cron et clic croisés, une seule annonce d'annulation (faux Redis)`, async () => {
    await jeu.reset({ clearManches: true });
    try {
      await avecFauxDiscord(async (appels) => {
        await ouvrirPuisClore(jeu, true);
        appels.length = 0;
        await Promise.all([
          jeu.cloturer(),
          jeu.post(SALON, { noPing: false, isPublic: true, requireActiveState: true, force: true }),
        ]);
        assert.equal(annoncesAnnulation(appels).length, 1);
      });
    } finally {
      await jeu.reset({ clearManches: true });
    }
  });

  test(`${jeu.nom} : clôture au clic hors public, jamais de ping (faux Redis)`, async () => {
    await jeu.reset({ clearManches: true });
    try {
      await avecFauxDiscord(async (appels) => {
        await ouvrirPuisClore(jeu, false);
        appels.length = 0;
        await jeu.cloturer();
        const messages = messagesDuSalon(appels);
        assert.ok(messages.length >= 1, `${messages.length} message(s)`);
        for (const m of messages) {
          assert.equal(m.body.content, undefined);
          assert.equal(m.body.allowed_mentions, undefined);
        }
        assert.ok(appels.every((a) => !a.url.includes("/roles")), "aucune lecture des rôles");
      });
    } finally {
      await jeu.reset({ clearManches: true });
    }
  });
}
