import assert from "assert";
import { Redis } from "@upstash/redis";
import {
  applyJoin,
  gameIdFor,
  isMancheReady,
  isNewHighScore,
  computeMancheOutcome,
  buildRanking,
  startGame,
  joinAndDeal,
  choisir,
  relance,
  enregistrerMessagePublic,
  readState,
  checkAndResolveManche,
} from "./gobeletDuel.js";

function baseState(overrides = {}) {
  return {
    maxPlayers: 2,
    totalManches: 5,
    manche: 1,
    players: [],
    rosterLocked: false,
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

  // ── isMancheReady — roster incomplet : jamais résolue, même si le seul
  // inscrit a fini (sinon la partie se verrouille en solo) ──
  {
    const state = baseState({ players: ["a"] });
    assert.strictEqual(isMancheReady(state, { a: { status: "termine" } }), false);
  }

  // ── isMancheReady — roster complet : résolue seulement quand tous ont fini ──
  {
    const state = baseState({ players: ["a", "b"] });
    assert.strictEqual(isMancheReady(state, { a: { status: "termine" } }), false);
    assert.strictEqual(isMancheReady(state, { a: { status: "termine" }, b: { status: "en_cours" } }), false);
    // Main en attente de choix de combinaison : pas encore finie.
    assert.strictEqual(isMancheReady(state, { a: { status: "termine" }, b: { status: "choix" } }), false);
    assert.strictEqual(isMancheReady(state, { a: { status: "termine" }, b: { status: "termine" } }), true);
  }

  // ── isMancheReady — solo (1 place) : résolue dès que le joueur a fini ──
  {
    const state = baseState({ maxPlayers: 1, players: ["a"] });
    assert.strictEqual(isMancheReady(state, { a: { status: "termine" } }), true);
  }

  // ── isNewHighScore — record strictement battu, jamais un score nul ──
  assert.strictEqual(isNewHighScore(null, 120), true);
  assert.strictEqual(isNewHighScore(null, 0), false);
  assert.strictEqual(isNewHighScore({ points: 185 }, 125), false);
  assert.strictEqual(isNewHighScore({ points: 185 }, 185), false); // égalité : le détenteur garde le record
  assert.strictEqual(isNewHighScore({ points: 185 }, 190), true);

  // ── computeMancheOutcome — manche intermédiaire : pas de classement final ──
  // Le score gagné est directement les points de la catégorie retenue (pas
  // de barème win/push/lose comme Blackjack).
  {
    const state = baseState({ manche: 1, totalManches: 5 });
    const hands = {
      a: { dice: [1, 2, 3, 4, 5], status: "termine", category: "Grande Suite", points: 40, username: "Alice" },
      b: { dice: [1, 1, 2, 3, 4], status: "termine", category: "Aucune combinaison", points: 0, username: "Bob" },
    };
    const outcome = computeMancheOutcome(state, hands, {});
    assert.strictEqual(outcome.estFinDePartie, false);
    assert.strictEqual(outcome.mancheSuivante, 2);
    assert.strictEqual(outcome.ranking, null);
    assert.strictEqual(outcome.pointsAfter.a, 40);
    assert.strictEqual(outcome.pointsAfter.b, 0);
  }

  // ── computeMancheOutcome — dernière manche : classement final cumulé ──
  {
    const state = baseState({ manche: 5, totalManches: 5 });
    const hands = {
      a: { dice: [6, 6, 6, 6, 6], status: "termine", category: "Gobelet", points: 60, username: "Alice" },
      b: { dice: [1, 2, 3, 5, 6], status: "termine", category: "Aucune combinaison", points: 0, username: "Bob" },
    };
    const currentPoints = { a: 20, b: 30 };
    const outcome = computeMancheOutcome(state, hands, currentPoints);
    assert.strictEqual(outcome.estFinDePartie, true);
    assert.strictEqual(outcome.pointsAfter.a, 80);
    assert.strictEqual(outcome.pointsAfter.b, 30);
    assert.deepStrictEqual(outcome.ranking.map((r) => r.discordId), ["a", "b"]);
    // computeMancheOutcome ne mute jamais l'objet points fourni par l'appelant
    assert.deepStrictEqual(currentPoints, { a: 20, b: 30 });
  }

  // ── computeMancheOutcome — une main encore "en_cours" est figée, jamais ignorée ──
  {
    const state = baseState({ manche: 1, totalManches: 5 });
    const hands = {
      a: { dice: [6, 6, 6, 6, 6], status: "en_cours", category: null, points: null, username: "Alice" },
    };
    const outcome = computeMancheOutcome(state, hands, {});
    assert.strictEqual(outcome.results[0].category, "Gobelet");
    assert.strictEqual(outcome.pointsAfter.a, 60);
  }

  // ── computeMancheOutcome — historique des manches (image de fin) ──
  {
    const state = baseState({
      manche: 2,
      totalManches: 5,
      history: [{ manche: 1, results: [{ discordId: "a", username: "Alice", dice: [1, 1, 2, 3, 4], category: "Double quelconque", points: 10 }] }],
    });
    const outcome = computeMancheOutcome(state, {
      a: { dice: [6, 6, 6, 6, 6], status: "termine", category: "Gobelet", points: 60, username: "Alice" },
    }, { a: 10 });
    assert.strictEqual(outcome.history.length, 2);
    assert.deepStrictEqual(outcome.history[1], {
      manche: 2,
      results: [{ discordId: "a", username: "Alice", dice: [6, 6, 6, 6, 6], category: "Gobelet", points: 60 }],
    });
    assert.strictEqual(state.history.length, 1); // jamais muté
  }

  // ── applyJoin — en solo, réservé au joueur qui a lancé ──
  {
    const state = baseState({ maxPlayers: 1, ownerId: "a" });
    assert.strictEqual(applyJoin(state, "b").notYours, true);
    assert.strictEqual(applyJoin(state, "a").allowed, true);
  }

  // ── gameIdFor — une partie par joueur en solo, une seule à 2 joueurs ──
  assert.strictEqual(gameIdFor(1, "a"), "a");
  assert.strictEqual(gameIdFor(2, "a"), "pvp");

  // ── enregistrerMessagePublic — un clic Jouer arrivé avant l'enregistrement
  // du message public garde son inscription, et la manche solo se résout ──
  if (Redis.isFake) {
    const { state } = await startGame("salon", "u1", { maxPlayers: 1, totalManches: 5 });
    const { hand } = await joinAndDeal(state.gid, "u1", "Raph");
    await enregistrerMessagePublic(state.gid, "m1");
    const apres = await readState(state.gid);
    assert.deepStrictEqual(apres.players, ["u1"]);
    assert.strictEqual(apres.messageId, "m1");

    // Fin de main : deux relances (3ᵉ tirage), puis le Joker si un choix est demandé
    let r = await relance(state.gid, "u1");
    r = await relance(state.gid, "u1");
    if (r.hand.status === "choix") r = await choisir(state.gid, "u1", "Joker");
    assert.strictEqual(r.hand.status, "termine", `main non terminée (${hand.dice})`);
    const outcome = await checkAndResolveManche(state.gid);
    assert.strictEqual(outcome.resolved, true);
    assert.strictEqual((await readState(state.gid)).manche, 2);
  }

  console.log("✓ gobeletDuel service tests passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
