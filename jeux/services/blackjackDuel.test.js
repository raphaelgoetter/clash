import assert from "assert";
import { Redis } from "@upstash/redis";
import { applyJoin, gameIdFor, startGame, writeState, readState, joinAndDeal, drawOrStand, readHand, enregistrerMessagePublic, savePublicMessage, clearPublicMessage, takeAbandonedMessage, isMancheReady, isNewHighScore, computeMancheOutcome, buildRanking, resolvePvP } from "./blackjackDuel.js";

function baseState(overrides = {}) {
  return {
    maxPlayers: 2,
    totalManches: 5,
    manche: 1,
    players: [],
    rosterLocked: false,
    dealer: { score: 18 },
    ...overrides,
  };
}

async function main() {
  // ── applyJoin — un nouveau joueur peut prendre un siège libre ──
  {
    const state = baseState({ players: ["a"] });
    const decision = applyJoin(state, "b");
    assert.strictEqual(decision.allowed, true);
    assert.deepStrictEqual(decision.players, ["a", "b"]);
    // 2e siège sur 2 -> verrou immédiat (tous les sièges pris)
    assert.strictEqual(decision.rosterLocked, true);
  }

  // ── applyJoin — un joueur déjà inscrit rejoue simplement sa manche ──
  {
    const state = baseState({ players: ["a"] });
    const decision = applyJoin(state, "a");
    assert.strictEqual(decision.allowed, true);
    assert.strictEqual(decision.isSeated, true);
    assert.deepStrictEqual(decision.players, ["a"]);
    assert.strictEqual(decision.rosterLocked, false); // 1/2, pas encore plein
  }

  // ── applyJoin — refusé une fois le roster verrouillé ──
  {
    const state = baseState({ players: ["a"], rosterLocked: true });
    const decision = applyJoin(state, "b");
    assert.strictEqual(decision.allowed, false);
  }

  // ── applyJoin — refusé si les sièges sont déjà tous pris (garde-fou,
  // même si rosterLocked n'a pas encore été explicitement posé) ──
  {
    const state = baseState({ players: ["a", "b"] });
    const decision = applyJoin(state, "c");
    assert.strictEqual(decision.allowed, false);
  }

  // ── applyJoin — contre le Croupier, réservé au joueur qui a lancé ──
  {
    const state = baseState({ maxPlayers: 1, ownerId: "a" });
    assert.strictEqual(applyJoin(state, "b").notYours, true);
    assert.strictEqual(applyJoin(state, "a").allowed, true);
  }

  // ── gameIdFor — une partie par joueur en solo, une seule à 2 joueurs ──
  assert.strictEqual(gameIdFor(1, "a"), "a");
  assert.strictEqual(gameIdFor(2, "a"), "pvp");

  // ── isMancheReady — roster incomplet : jamais résolue, même si le seul
  // inscrit a fini (sinon la partie se verrouille en solo) ──
  {
    const state = baseState({ players: ["a"] });
    assert.strictEqual(isMancheReady(state, { a: { status: "stand" } }), false);
  }

  // ── isMancheReady — roster complet : résolue seulement quand tous ont fini ──
  {
    const state = baseState({ players: ["a", "b"] });
    assert.strictEqual(isMancheReady(state, { a: { status: "stand" } }), false);
    assert.strictEqual(isMancheReady(state, { a: { status: "stand" }, b: { status: "en_cours" } }), false);
    assert.strictEqual(isMancheReady(state, { a: { status: "stand" }, b: { status: "stand" } }), true);
  }

  // ── isMancheReady — solo (1 place) : résolue dès que le joueur a fini ──
  {
    const state = baseState({ maxPlayers: 1, players: ["a"] });
    assert.strictEqual(isMancheReady(state, { a: { status: "stand" } }), true);
  }

  // ── isNewHighScore — record strictement battu, jamais un score nul ──
  assert.strictEqual(isNewHighScore(null, 120), true);
  assert.strictEqual(isNewHighScore(null, 0), false);
  assert.strictEqual(isNewHighScore({ points: 185 }, 125), false);
  assert.strictEqual(isNewHighScore({ points: 185 }, 185), false); // égalité : le détenteur garde le record
  assert.strictEqual(isNewHighScore({ points: 185 }, 190), true);

  // ── computeMancheOutcome — solo (1 joueur), manche intermédiaire : pas de
  // classement final. Barème 2/1/0 (12/09) : une victoire rapporte 2 points,
  // une égalité 1 point (pas 0 comme une défaite), une défaite 0.
  {
    const state = baseState({ maxPlayers: 1, manche: 1, totalManches: 5 });
    const hands = {
      a: { cards: [], score: 20, status: "stand", username: "Alice" }, // gagne -> 2 pts
      b: { cards: [], score: 15, status: "stand", username: "Bob" }, // perd -> 0 pt
      c: { cards: [], score: 18, status: "stand", username: "Chris" }, // égalité (Croupier à 18) -> 1 pt
    };
    const outcome = computeMancheOutcome(state, hands, {});
    assert.strictEqual(outcome.estFinDePartie, false);
    assert.strictEqual(outcome.mancheSuivante, 2);
    assert.strictEqual(outcome.ranking, null);
    assert.strictEqual(outcome.pointsAfter.a, 2);
    assert.strictEqual(outcome.pointsAfter.b ?? 0, 0);
    assert.strictEqual(outcome.pointsAfter.c, 1);
  }

  // ── computeMancheOutcome — solo, dernière manche : classement final cumulé ──
  {
    const state = baseState({ maxPlayers: 1, manche: 5, totalManches: 5 });
    const hands = {
      a: { cards: [], score: 20, status: "stand", username: "Alice" }, // gagne encore -> +2
      b: { cards: [], score: 25, status: "bust", username: "Bob" }, // -> +0
    };
    const currentPoints = { a: 3, b: 1 };
    const outcome = computeMancheOutcome(state, hands, currentPoints);
    assert.strictEqual(outcome.estFinDePartie, true);
    assert.strictEqual(outcome.pointsAfter.a, 5);
    assert.strictEqual(outcome.pointsAfter.b, 1);
    assert.deepStrictEqual(outcome.ranking.map((r) => r.discordId), ["a", "b"]);
    // computeMancheOutcome ne mute jamais l'objet points fourni par l'appelant
    assert.deepStrictEqual(currentPoints, { a: 3, b: 1 });
  }

  // ── resolvePvP — 2-3 joueurs, pas de Croupier : la meilleure main non
  // bust l'emporte (2 pts), les autres perdent (0 pt) ──
  {
    const hands = {
      a: { cards: [], score: 20, status: "stand", username: "Alice" },
      b: { cards: [], score: 15, status: "stand", username: "Bob" },
      c: { cards: [], score: 25, status: "bust", username: "Chris" },
    };
    const results = resolvePvP(hands);
    const byId = Object.fromEntries(results.map((r) => [r.discordId, r]));
    assert.strictEqual(byId.a.result, "win");
    assert.strictEqual(byId.b.result, "lose");
    assert.strictEqual(byId.c.result, "lose");
  }

  // ── resolvePvP — égalité au sommet entre 2 joueurs : les 2 se partagent
  // 1 point chacun (push), le 3e perd ──
  {
    const hands = {
      a: { cards: [], score: 20, status: "stand", username: "Alice" },
      b: { cards: [], score: 20, status: "stand", username: "Bob" },
      c: { cards: [], score: 18, status: "stand", username: "Chris" },
    };
    const results = resolvePvP(hands);
    const byId = Object.fromEntries(results.map((r) => [r.discordId, r]));
    assert.strictEqual(byId.a.result, "push");
    assert.strictEqual(byId.b.result, "push");
    assert.strictEqual(byId.c.result, "lose");
  }

  // ── resolvePvP — tout le monde bust : personne ne gagne la manche ──
  {
    const hands = {
      a: { cards: [], score: 22, status: "bust", username: "Alice" },
      b: { cards: [], score: 24, status: "bust", username: "Bob" },
    };
    const results = resolvePvP(hands);
    assert.ok(results.every((r) => r.result === "lose"));
  }

  // ── computeMancheOutcome — 2-3 joueurs (maxPlayers > 1) : résolution PvP,
  // pas face au Croupier (state.dealer ignoré, même s'il vaut { score: 18 }
  // dans baseState) ──
  {
    const state = baseState({ maxPlayers: 3, manche: 1, totalManches: 5 });
    const hands = {
      a: { cards: [], score: 20, status: "stand", username: "Alice" }, // meilleure main -> 2 pts
      b: { cards: [], score: 18, status: "stand", username: "Bob" }, // perd contre Alice, PAS d'égalité avec un Croupier -> 0 pt
    };
    const outcome = computeMancheOutcome(state, hands, {});
    assert.strictEqual(outcome.pointsAfter.a, 2);
    assert.strictEqual(outcome.pointsAfter.b ?? 0, 0);
  }

  // ── resolvePvP — un Blackjack naturel bat un 21 en 3 cartes (3 pts) ;
  // une main doublée compte double ──
  {
    const C = (rank) => ({ rank, suit: "♠️", value: rank === "A" ? 11 : ["J", "Q", "K"].includes(rank) ? 10 : Number(rank) });
    const hands = {
      a: { cards: [C("A"), C("K")], score: 21, status: "stand", username: "Alice" },
      b: { cards: [C("7"), C("4"), C("K")], score: 21, status: "stand", username: "Bob" },
    };
    const byId = Object.fromEntries(resolvePvP(hands).map((r) => [r.discordId, r]));
    assert.strictEqual(byId.a.result, "blackjack");
    assert.strictEqual(byId.b.result, "lose");

    const state = baseState({ maxPlayers: 2 });
    const doubles = {
      a: { cards: [C("5"), C("6"), C("9")], score: 20, status: "stand", double: true, username: "Alice" },
      b: { cards: [C("10"), C("8")], score: 18, status: "stand", username: "Bob" },
    };
    const outcome = computeMancheOutcome(state, doubles, {});
    assert.strictEqual(outcome.pointsAfter.a, 4);
  }

  // ── takeAbandonedMessage — message d'une partie expirée, marqué une seule fois ──
  if (Redis.isFake) {
    const opts = { maxPlayers: 1, totalManches: 5 };
    const { state } = await startGame("salon", "u1", opts);
    await savePublicMessage(state.gid, "salon", "m1");
    // Partie en cours : rien à marquer
    assert.strictEqual(await takeAbandonedMessage(state.gid), null);
    // État expiré (TTL) : le message est rendu, puis plus jamais
    await new Redis({}).del(`blackjackduel:${state.gid}:state`);
    assert.strictEqual(await readState(state.gid), null);
    assert.deepStrictEqual(await takeAbandonedMessage(state.gid), { channelId: "salon", messageId: "m1" });
    assert.strictEqual(await takeAbandonedMessage(state.gid), null);
    // Fin normale : message oublié, jamais marqué abandonné
    await savePublicMessage(state.gid, "salon", "m2");
    await writeState(state.gid, { ...state, termine: true });
    await clearPublicMessage(state.gid);
    assert.strictEqual(await takeAbandonedMessage(state.gid), null);
  }

  // ── enregistrerMessagePublic — n'efface pas un joueur inscrit entre-temps ──
  if (Redis.isFake) {
    const { state } = await startGame("salon", "u2", { maxPlayers: 1, totalManches: 5 });
    // Clic Jouer avant que le lancement ait enregistré le message public
    await joinAndDeal(state.gid, "u2", "Raph");
    await enregistrerMessagePublic(state.gid, "m3");
    const apres = await readState(state.gid);
    assert.deepStrictEqual(apres.players, ["u2"]);
    assert.strictEqual(apres.messageId, "m3");
  }

  // ── drawOrStand — un bouton d'une manche passée ne joue rien ──
  if (Redis.isFake) {
    const { state } = await startGame("salon", "u3", { maxPlayers: 1, totalManches: 5 });
    await joinAndDeal(state.gid, "u3", "Raph");
    // La partie est passée en manche 2, la main y est déjà distribuée
    const enManche2 = { ...(await readState(state.gid)), manche: 2 };
    await writeState(state.gid, enManche2);
    await joinAndDeal(state.gid, "u3", "Raph");
    const avant = await readHand(state.gid, 2, "u3");
    // Piocher sur la vue de la manche 1 : aucune carte tirée en manche 2
    const perime = await drawOrStand(state.gid, "u3", { draw: true, manche: "1" });
    assert.strictEqual(perime.noHand, true);
    assert.deepStrictEqual(await readHand(state.gid, 2, "u3"), avant);
    // Le bouton de la manche en cours trouve la main (Blackjack d'emblée
    // possible : main déjà finie, d'où pas d'assertion sur son statut)
    const ok = await drawOrStand(state.gid, "u3", { draw: false, manche: "2" });
    assert.strictEqual(ok.noHand, undefined);
    assert.ok(ok.hand);
  }

  console.log("✓ blackjackDuel service tests passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
