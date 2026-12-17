import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { genererPartie, partieStockable, solutionsApres, deduire, tailles, indicesVrais } from "./tresorGenerateur.js";
import { PIRATES, K, CREUSABLES, indexDe, estCreusable, ligne, col } from "./tresorCarte.js";
import {
  MATIN,
  SOIR,
  lirePions,
  ecrirePions,
  piecesReleve,
  buildRanking,
  transitionPrete,
  pionsBloques,
  horaires,
  numeroIndice,
  placerPion,
  readPoints,
  readState,
  readPartie,
  listPions,
  listManches,
  resetTresor,
} from "./tresor.js";
import { decodePions, calquePions, calqueCoffres } from "./tresorImage.js";
import { postTresor, composantsCarte, majBrouillon, lireBrouillon, footerIndice } from "../discord/handlers/tresor.js";

// Instants fixes (heure de Paris en hiver = UTC+1)
const A = (heureParis, jour = 20) => Date.UTC(2026, 10, jour, heureParis - 1, 30);
const CONFIG = { duree_jours: 7, bonus_kevina: 3, indice_cible: 11 };

test("générateur : 14 indices vrais, solution unique, Kévina trouvable pile à l'indice 11", () => {
  for (const graine of [1, 2]) {
    const partie = genererPartie(graine);
    const { solution, indices } = partie;
    assert.equal(indices.length, 14);
    // Un coffre par ligne et par colonne, jamais sous un obstacle
    assert.equal(new Set(solution.map(ligne)).size, 6);
    assert.equal(new Set(solution.map(col)).size, 6);
    assert.ok(solution.every(estCreusable));
    // Tous les indices sont vrais pour la solution
    const vrais = new Set(indicesVrais(solution).map((i) => i.texte));
    for (const ind of indices) assert.ok(vrais.has(ind.texte), ind.texte);
    // Solution unique à la fin
    assert.equal(solutionsApres(indices).at(-1).length, 1);
    // Logicien : Kévina à l'indice 11, pas avant ; joueur moyen : au plus tard à l'indice 14
    assert.ok(tailles(deduire(indices.slice(0, 10)))[K] > 1);
    assert.equal(tailles(deduire(indices.slice(0, 11)))[K], 1);
    assert.equal(tailles(deduire(indices, "moyen"))[K], 1);
    // Stockable en JSON : textes, sans les tests
    const stockable = partieStockable(partie);
    assert.deepEqual(JSON.parse(JSON.stringify(stockable)).indices[0], { texte: indices[0].texte, type: indices[0].type, pirates: indices[0].pirates });
  }
  // La case de Kévina de la partie précédente est évitée
  const avant = genererPartie(3).solution[K];
  assert.notEqual(genererPartie(3, { eviterKevina: avant }).solution[K], avant);
});

test("pions : encodés sur 6 caractères, obstacles et cases inconnues refusés", () => {
  const pions = [indexDe("D1"), null, indexDe("C4"), indexDe("F6"), indexDe("A1"), indexDe("E3")];
  assert.equal(ecrirePions(pions).length, 6);
  assert.deepEqual(lirePions(ecrirePions(pions)), pions);
  assert.deepEqual(decodePions(ecrirePions(pions)), pions);
  assert.deepEqual(lirePions(null), [null, null, null, null, null, null]);
  assert.equal(decodePions(`${indexDe("D3").toString(36)}xxxxx`), null, "le puits est un obstacle");
  assert.equal(decodePions("xxxx"), null);
  assert.equal(decodePions("zzzzz!"), null);
});

test("relevé : 1 pièce par pion bien placé, bonus pour Kévina ; classement pièces puis coffres", () => {
  const solution = [0, 7, 14, 21, 28, 35].map((c) => (estCreusable(c) ? c : CREUSABLES[0]));
  assert.equal(piecesReleve(solution, solution, 3), 5 + 3);
  const sansKevina = [...solution];
  sansKevina[K] = null;
  assert.equal(piecesReleve(sansKevina, solution, 3), 5);
  const ranking = buildRanking({ a: 10, b: 10, c: 12 }, { a: ecrirePions(solution), b: ecrirePions(sansKevina) }, solution);
  assert.deepEqual(ranking.map((r) => r.discordId), ["c", "a", "b"]);
  assert.equal(ranking[1].coffres, 6);
});

test("horaires : matin 8h14, soir 18h04 l'hiver ; transitions et pions bloqués le dernier soir après minuit", () => {
  assert.deepEqual(horaires(A(12)), { matin: "8h14", soir: "18h04" });
  assert.equal(numeroIndice(MATIN, 1), 1);
  assert.equal(numeroIndice(SOIR, 7), 14);
  const annonce = { phase: "annonce", publishedAt: new Date(A(10)).toISOString() };
  assert.ok(!transitionPrete(annonce, A(15)));
  assert.ok(transitionPrete(annonce, A(9, 21)));
  const matin = { phase: MATIN, jour: 2, publishedAt: new Date(A(8)).toISOString() };
  assert.ok(!transitionPrete(matin, A(17)));
  assert.ok(transitionPrete(matin, A(18)));
  assert.ok(transitionPrete(matin, A(9, 21)), "passage du soir manqué");
  const soir = { phase: SOIR, jour: 2, publishedAt: new Date(A(18)).toISOString() };
  assert.ok(!transitionPrete(soir, A(23)));
  assert.ok(transitionPrete(soir, A(9, 21)));
  // Pions : ouverts toute la partie, bloqués le dernier soir après minuit
  assert.ok(!pionsBloques({ ...soir, publishedAt: soir.publishedAt }, CONFIG, A(2, 21)));
  const dernier = { phase: SOIR, jour: 7, publishedAt: new Date(A(18)).toISOString() };
  assert.ok(!pionsBloques(dernier, CONFIG, A(23)));
  assert.ok(pionsBloques(dernier, CONFIG, A(1, 21)));
  assert.ok(pionsBloques(annonce, CONFIG, A(12)));
  assert.ok(footerIndice(SOIR, 7, CONFIG, 3, A(18)).text.includes("Pions bloqués à minuit"));
});

test("carte privée : menus, Placer actif avec pirate, ligne et colonne", () => {
  const vide = composantsCarte(lireBrouillon("xxx"));
  assert.equal(vide.length, 4, "3 menus + 1 rangée de boutons");
  assert.ok(vide[3].components[0].disabled);
  assert.ok(vide[3].components[1].disabled);
  let message = { components: vide };
  message = { components: majBrouillon(message, "tresor_pirate", "5") };
  assert.ok(!message.components[3].components[1].disabled, "Retirer actif avec un pirate");
  message = { components: majBrouillon(message, "tresor_ligne", "3") };
  const complet = majBrouillon(message, "tresor_colonne", "2");
  assert.equal(complet[3].components[0].custom_id, "tresor_placer:532");
  assert.ok(!complet[3].components[0].disabled);
  assert.equal(complet[3].components[0].label, "Placer Kévina en C4");
  assert.ok(complet[0].components[0].options.find((o) => o.value === "5").default);
  // Valeur hors limites : brouillon inchangé
  assert.equal(majBrouillon({ components: complet }, "tresor_ligne", "9")[3].components[0].custom_id, "tresor_placer:532");
  for (const row of vide.slice(0, 3)) for (const o of row.components[0].options) assert.ok(o.label.length <= 100);
});

test("images : un pion par pirate posé, six coffres à la révélation", () => {
  const pions = [indexDe("D1"), indexDe("D1"), null, null, null, indexDe("C4")];
  const svg = calquePions(pions);
  assert.equal((svg.match(/<circle[^>]*stroke-width="6"/g) ?? []).length, 3);
  const solution = genererPartie(4).solution;
  assert.equal((calqueCoffres(solution).match(/<g transform/g) ?? []).length, PIRATES.length);
});

if (Redis.isFake) {
  test("partie complète sur le salon de test : jamais de ping, PNJ, relevés, révélation (faux Redis)", async () => {
    await resetTresor({ clearManches: true });
    const vraiFetch = globalThis.fetch;
    const tokenAvant = process.env.DISCORD_TOKEN;
    process.env.DISCORD_TOKEN = "test";
    const appels = [];
    globalThis.fetch = async (url, opts = {}) => {
      appels.push({ url: String(url), method: opts.method ?? "GET", body: opts.body ? JSON.parse(opts.body) : null });
      return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
    };
    try {
      // noPing: false volontaire : le verrou interne doit suffire hors public
      const publier = () => postTresor("salon-test", { force: true, noPing: false, isPublic: false, pnj: true });
      await publier(); // annonce
      await publier(); // Jour 1 matin, indice 1
      const partie = await readPartie();
      assert.equal(partie.indices.length, 14);
      assert.equal(Object.keys(await listPions()).filter((id) => id.startsWith("pnj-")).length, 5);
      // Un chasseur place ses 6 pions juste après l'indice 1
      for (const [p, c] of partie.solution.entries()) assert.equal((await placerPion("pnj-test", p, c, { username: "Testeur", pnj: true })).statut, "ok");
      assert.equal((await placerPion("pnj-test", 0, indexDe("D3"), { pnj: true })).statut, "obstacle");
      // Indices 2 à 14, puis révélation
      for (let i = 0; i < 14; i++) await publier();
      const state = await readState();
      assert.ok(state.termine);
      // 13 relevés d'indices + la révélation, 5 pièces + 3 pour Kévina à chaque fois
      assert.equal((await readPoints())["pnj-test"], 14 * (5 + 3));

      const posts = appels.filter((a) => a.method === "POST");
      assert.equal(posts.length, 16, "annonce, 14 indices, révélation");
      for (const p of posts) {
        assert.equal(p.body.content, undefined);
        assert.equal(p.body.allowed_mentions, undefined);
        assert.ok(!JSON.stringify(p.body).includes("<@"), "aucune mention");
        assert.equal(p.body.flags, 1 << 15, "Components V2");
      }
      assert.ok(appels.every((a) => !a.url.includes("/roles")), "aucune lecture des rôles");
      const fin = JSON.stringify(posts.at(-1).body);
      assert.ok(fin.includes("fin de partie") && fin.includes("Testeur"));
      assert.ok(JSON.stringify(posts[2].body).includes("Indice 2/14") && JSON.stringify(posts[2].body).includes(partie.indices[0].texte));
      assert.equal((await listManches()).length, 0, "pas d'archive hors salon public");
      assert.deepEqual(await postTresor("salon-test", { force: true }), { termine: true });

      // Salon public : jamais de PNJ, même demandés
      await resetTresor({ clearManches: true });
      await postTresor("salon-public", { force: true, noPing: true, isPublic: true, pnj: true });
      await postTresor("salon-public", { force: true, noPing: true, isPublic: true, pnj: true });
      assert.equal(Object.keys(await listPions()).length, 0);
    } finally {
      globalThis.fetch = vraiFetch;
      if (tokenAvant === undefined) delete process.env.DISCORD_TOKEN;
      else process.env.DISCORD_TOKEN = tokenAvant;
      await resetTresor({ clearManches: true });
    }
  });
}
