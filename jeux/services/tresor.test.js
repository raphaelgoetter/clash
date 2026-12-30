import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import { genererPartie, partieStockable, solutionsApres, deduire, tailles, indicesVrais, verifierCarte } from "./tresorGenerateur.js";
import { PIRATES, K, ILES, indexDe, ligne, col, carteIle, ileSuivante } from "./tresorCarte.js";
import {
  MATIN,
  SOIR,
  lirePions,
  ecrirePions,
  piecesReleve,
  buildRanking,
  coutLonguevue,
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
  archiveManche,
  resetTresor,
} from "./tresor.js";
import { ROLE_TRESOR_ID } from "../serveur.js";
import { decodePions, calquePions, calqueCoffres } from "./tresorImage.js";
import { postTresor, composantsCarte, majBrouillon, lireBrouillon, footerIndice, handleIndices, handleLonguevue, boutonLonguevue, texteErreur } from "../discord/handlers/tresor.js";

// Instants fixes (heure de Paris en hiver = UTC+1)
const A = (heureParis, jour = 20) => Date.UTC(2026, 10, jour, heureParis - 1, 30);
const CONFIG = { duree_jours: 7, bonus_kevina: 3, indice_cible: 11 };

test("générateur, sur chaque île : 14 indices vrais, solution unique, Kévina trouvable pile à l'indice 11", () => {
  for (const ile of ILES)
    for (const graine of [1, 2]) {
      const partie = genererPartie(graine, { ile });
      const { solution, indices } = partie;
      assert.equal(partie.ile, ile);
      assert.equal(indices.length, 14);
      // Un coffre par ligne et par colonne, jamais sous un obstacle
      assert.equal(new Set(solution.map(ligne)).size, 6);
      assert.equal(new Set(solution.map(col)).size, 6);
      assert.ok(solution.every(carteIle(ile).estCreusable));
      // Tous les indices sont vrais pour la solution
      const vrais = new Set(indicesVrais(solution, ile).map((i) => i.texte));
      for (const ind of indices) assert.ok(vrais.has(ind.texte), ind.texte);
      // Solution unique à la fin
      assert.equal(solutionsApres(indices, ile).at(-1).length, 1);
      // Logicien : Kévina à l'indice 11, pas avant ; joueur moyen : au plus tard à l'indice 14
      assert.ok(tailles(deduire(indices.slice(0, 10), "logicien", ile))[K] > 1);
      assert.equal(tailles(deduire(indices.slice(0, 11), "logicien", ile))[K], 1);
      assert.equal(tailles(deduire(indices, "moyen", ile))[K], 1);
      // Stockable en JSON : île et textes, sans les tests
      const stockable = JSON.parse(JSON.stringify(partieStockable(partie)));
      assert.equal(stockable.ile, ile);
      assert.deepEqual(stockable.indices[0], { texte: indices[0].texte, type: indices[0].type, pirates: indices[0].pirates });
    }
});

test("lieux : rotation de l'un à l'autre, Knacksheim en premier, tropicale par défaut", () => {
  assert.equal(ileSuivante(null), "knacksheim");
  assert.equal(ileSuivante("tropicale"), "hantee");
  assert.equal(ileSuivante("hantee"), "knacksheim");
  assert.equal(ileSuivante("knacksheim"), "tropicale");
  assert.equal(carteIle("inconnue").id, "tropicale");
  for (const ile of ILES) {
    const carte = carteIle(ile);
    assert.equal(Object.keys(carte.zones).length, 6);
    assert.equal(Object.keys(carte.obstacles).length, 5);
    assert.equal(Object.keys(carte.reperes).length, 8);
    assert.equal(new Set(carte.zonesGrille.join("")).size, 6);
    // Chaque repère et chaque obstacle a ses tournures d'indice
    for (const r of Object.values(carte.reperes)) assert.ok(carte.sur[r] && carte.aCote[r], r);
    for (const o of Object.values(carte.obstacles)) assert.ok(carte.aCote[o] && carte.nomsObstacles[o], o);
    // Tournures du lieu (annonce, Règles, indice « au bord »)
    assert.ok(carte.ou && carte.lieu && carte.bord, ile);
  }
});

test("Knacksheim : textes de village, jamais « l'île »", () => {
  const carte = carteIle("knacksheim");
  assert.equal(carte.ou, "dans le village de Knacksheim");
  assert.equal(carte.obstacleDe(indexDe("C4")), "fontaine");
  assert.equal(decodePions(`${indexDe("A5").toString(36)}-----`, "knacksheim"), null, "le lavoir est un obstacle");
  const { indices } = genererPartie(7, { ile: "knacksheim" });
  assert.ok(indices.every((ind) => !ind.texte.includes("île")), "aucun indice ne parle d'île");
});

test("pions : encodés sur 6 caractères, obstacles et cases inconnues refusés", () => {
  const pions = [indexDe("D1"), null, indexDe("C4"), indexDe("F6"), indexDe("A1"), indexDe("E3")];
  assert.equal(ecrirePions(pions).length, 6);
  assert.deepEqual(lirePions(ecrirePions(pions)), pions);
  assert.deepEqual(decodePions(ecrirePions(pions), "tropicale"), pions);
  assert.deepEqual(lirePions(null), [null, null, null, null, null, null]);
  assert.equal(decodePions(`${indexDe("D3").toString(36)}-----`, "tropicale"), null, "le puits est un obstacle");
  assert.ok(decodePions(`${indexDe("D3").toString(36)}-----`, "hantee"), "pas d'obstacle en D3 sur l'île hantée");
  assert.equal(decodePions(`${indexDe("D4").toString(36)}-----`, "hantee"), null, "sables mouvants");
  assert.equal(decodePions("----"), null);
  // Toute case se relit, D6 (33, « x » en base 36) comprise
  for (let c = 0; c < 36; c++) assert.equal(lirePions(ecrirePions([c, null, null, null, null, null]))[0], c);
  assert.equal(decodePions(ecrirePions([indexDe("D6"), null, null, null, null, null]), "tropicale")[0], indexDe("D6"));
  assert.equal(decodePions("zzzzz!"), null);
});

test("longue-vue : pions contraires aux indices publiés, même ligne ou colonne ; prix déduit au classement", () => {
  const partie = partieStockable(genererPartie(1));
  const { solution } = partie;
  // La solution respecte tout
  assert.deepEqual(verifierCarte(solution, partie, 14), []);
  // Indice « colonne » d'un pirate : pion déplacé dans une autre colonne de la même ligne
  const vrais = indicesVrais(solution);
  const ind = vrais.find((i) => i.type === "colonne" && i.pirates[0] === 0);
  const fausse = { ...partie, indices: [{ texte: ind.texte, type: ind.type, pirates: ind.pirates }] };
  const autre = carteIle().creusables.find((c) => ligne(c) === ligne(solution[0]) && col(c) !== col(solution[0]));
  const pions = [autre, null, null, null, null, null];
  assert.deepEqual(verifierCarte(pions, fausse, 1), [{ indice: 1, pirates: [0] }]);
  assert.deepEqual(verifierCarte(pions, fausse, 0), [], "indice pas encore publié");
  assert.equal(texteErreur({ indice: 1, pirates: [0] }), "Le pion de Barbe-à-Papa contredit l'indice 1.");
  // Deux pions sur la même colonne, puis sur la même case
  const c = indexDe("C2");
  assert.deepEqual(verifierCarte([c, indexDe("C5"), null, null, null, null], { ...partie, indices: [] }, 0), [{ meme: "colonne", pirates: [0, 1] }]);
  assert.deepEqual(verifierCarte([c, c, null, null, null, null], { ...partie, indices: [] }, 0), [{ meme: "case", pirates: [0, 1] }]);
  assert.equal(texteErreur({ meme: "colonne", pirates: [0, 4] }), "Barbe-à-Papa et Rhum-Arrangé sont sur la même colonne.");
  // Bouton : offert, puis payant, grisé une fois utilisé pour l'indice
  assert.equal(boutonLonguevue({ utilisations: 0, dernier: null }, 3, 2).label, "Vérifier (offert)");
  assert.equal(boutonLonguevue({ utilisations: 1, dernier: 2 }, 3, 2).label, "Vérifier (2 🪙)");
  assert.ok(boutonLonguevue({ utilisations: 2, dernier: 3 }, 3, 2).disabled);
  // Prix : la première offerte, jamais sous 0 au classement
  assert.equal(coutLonguevue(1, 2), 0);
  assert.equal(coutLonguevue(4, 2), 6);
  assert.equal(buildRanking({ a: 3 }, {}, null, {}, { a: 6 })[0].points, 0);
  // Le bouton est repris tel quel quand un menu change
  const avec = composantsCarte(lireBrouillon("xxx"), boutonLonguevue({ utilisations: 0, dernier: null }, 1, 2));
  assert.equal(majBrouillon({ components: avec }, "tresor_pirate", "0")[3].components[2].custom_id, "tresor_verifier");
});

test("relevé : 1 pièce par pion bien placé, bonus pour Kévina ; classement pièces puis coffres", () => {
  const { estCreusable, creusables } = carteIle();
  const solution = [0, 7, 14, 21, 28, 35].map((c) => (estCreusable(c) ? c : creusables[0]));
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
  assert.equal(complet[3].components[0].custom_id, "tresor_placer:532:tropicale");
  assert.ok(!complet[3].components[0].disabled);
  assert.equal(complet[3].components[0].label, "Placer Kévina en C4");
  assert.ok(complet[0].components[0].options.find((o) => o.value === "5").default);
  // Pirates dans l'ordre alphabétique, valeur = index stocké
  assert.deepEqual(vide[0].components[0].options.map((o) => o.label), ["Barbe-à-Papa", "Gueule-de-Bois", "Kévina", "Mal-de-Mer", "Rhum-Arrangé", "Tête-de-Pioche"]);
  assert.equal(vide[0].components[0].options[2].value, "5");
  // Valeur hors limites : brouillon inchangé
  assert.equal(majBrouillon({ components: complet }, "tresor_ligne", "9")[3].components[0].custom_id, "tresor_placer:532:tropicale");
  for (const row of vide.slice(0, 3)) for (const o of row.components[0].options) assert.ok(o.label.length <= 100);
});

test("Knacksheim : équipage alsacien dans les menus, les indices, les erreurs et les pions", () => {
  const vide = composantsCarte(lireBrouillon("xxx"), null, "knacksheim");
  assert.deepEqual(vide[0].components[0].options.map((o) => o.label), ["Chean-Luc", "Fritz", "Hans", "Kévina", "Liesel", "Seppele"]);
  // Le lieu suit le brouillon d'un menu à l'autre (majBrouillon ne lit pas Redis)
  const apres = majBrouillon({ components: majBrouillon({ components: vide }, "tresor_pirate", "0") }, "tresor_ligne", "3");
  const complet = majBrouillon({ components: apres }, "tresor_colonne", "2");
  assert.equal(complet[3].components[0].custom_id, "tresor_placer:032:knacksheim");
  assert.equal(complet[3].components[0].label, "Placer Hans en C4");
  assert.equal(texteErreur({ meme: "ligne", pirates: [0, 4] }, "knacksheim"), "Hans et Liesel sont sur la même ligne.");
  // Couleurs inchangées, Kévina toujours dernière, clés distinctes
  const { pirates } = carteIle("knacksheim");
  assert.deepEqual(pirates.map((p) => p.couleur), PIRATES.map((p) => p.couleur));
  assert.equal(pirates[K].nom, "Kévina");
  assert.equal(new Set(pirates.map((p) => p.cle)).size, PIRATES.length);
  const { solution, indices } = genererPartie(4, { ile: "knacksheim" });
  assert.ok(indices.every((i) => !/Barbe-à-Papa|Gueule-de-Bois|Tête-de-Pioche|Mal-de-Mer|Rhum-Arrangé/.test(i.texte)));
  assert.ok(indices.some((i) => /Hans|Seppele|Fritz|Chean-Luc|Liesel/.test(i.texte)));
  assert.match(calquePions([solution[0], null, null, null, null, null], "knacksheim"), />H<\/text>/);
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
      assert.equal(partie.ile, "knacksheim", "première partie au village (PREMIER_LIEU)");
      assert.equal((await readState()).ile, "knacksheim");
      assert.equal(Object.keys(await listPions()).filter((id) => id.startsWith("pnj-")).length, 5);
      // Un chasseur place ses 6 pions juste après l'indice 1
      for (const [p, c] of partie.solution.entries()) assert.equal((await placerPion("pnj-test", p, c, { ile: partie.ile, username: "Testeur", pnj: true })).statut, "ok");
      assert.equal((await placerPion("pnj-test", 0, indexDe("C4"), { ile: partie.ile, pnj: true })).statut, "obstacle");
      // Longue-vue : offerte à l'indice 1, refusée une 2e fois au même indice, payante à l'indice 2
      const hook = "https://discord.test/webhook";
      await handleLonguevue(hook, "pnj-test");
      assert.ok(JSON.stringify(appels.at(-1).body).includes("Longue-vue (offerte) : tes pions respectent tous les indices publiés."));
      await handleLonguevue(hook, "pnj-test");
      assert.ok(JSON.stringify(appels.at(-1).body).includes("Déjà utilisée pour cet indice"));
      await publier(); // indice 2
      await handleLonguevue(hook, "pnj-test");
      assert.ok(JSON.stringify(appels.at(-1).body).includes("Longue-vue (−2 🪙)"));
      // Indices 3 à 14, puis révélation
      for (let i = 0; i < 13; i++) await publier();
      const state = await readState();
      assert.ok(state.termine);
      // 13 relevés d'indices + la révélation, 5 pièces + 3 pour Kévina à chaque fois
      assert.equal((await readPoints())["pnj-test"], 14 * (5 + 3));

      const posts = appels.filter((a) => a.method === "POST");
      assert.equal(posts.length, 16, "annonce, 14 indices, révélation");
      for (const p of posts) {
        assert.equal(p.body.content, undefined);
        assert.deepEqual(p.body.allowed_mentions, { parse: [] }, "aucune notification");
        assert.ok(!JSON.stringify(p.body).replaceAll(`<@&${ROLE_TRESOR_ID}>`, "").includes("<@"), "aucune autre mention");
        assert.equal(p.body.flags, 1 << 15, "Components V2");
      }
      assert.ok(appels.every((a) => !a.url.includes("/roles")), "aucune lecture des rôles");
      const fin = JSON.stringify(posts.at(-1).body);
      assert.ok(fin.includes("fin de partie") && fin.includes("Testeur"));
      assert.ok(fin.includes("Testeur (110 pièces"), "une longue-vue payante déduite (112 − 2)");
      assert.ok(JSON.stringify(posts[2].body).includes("Indice 2/14") && JSON.stringify(posts[2].body).includes(partie.indices[0].texte));
      assert.ok(JSON.stringify(posts[2].body).includes("ile=knacksheim"), "carte du lieu de la partie");
      // Fin : boutons Indices (de cette partie) et Règles ; rappel des 14 indices
      const boutonsFin = JSON.stringify(posts.at(-1).body.components);
      assert.ok(boutonsFin.includes(`tresor_indices:${partie.graine}`) && boutonsFin.includes("tresor_regles"));
      await handleIndices("https://discord.test/webhook", partie.graine);
      const rappel = JSON.stringify(appels.at(-1).body);
      assert.ok(rappel.includes("14\\\\. ") && rappel.includes(partie.indices[13].texte.replace(/'/g, "'")), "les 14 indices");
      await handleIndices("https://discord.test/webhook", partie.graine + 1);
      assert.ok(JSON.stringify(appels.at(-1).body).includes("plus disponibles"), "ancienne partie");
      assert.equal((await listManches()).length, 0, "pas d'archive hors salon public");
      assert.deepEqual(await postTresor("salon-test", { force: true }), { termine: true });

      // Partie suivante sur le lieu suivant ; salon public : jamais de PNJ, même demandés
      await resetTresor();
      await postTresor("salon-public", { force: true, noPing: true, isPublic: true, pnj: true });
      assert.equal((await readState()).ile, "tropicale", "rotation dès l'annonce");
      assert.ok(JSON.stringify(appels.at(-1).body).includes("sur l'île tropicale"));
      await postTresor("salon-public", { force: true, noPing: true, isPublic: true, pnj: true });
      assert.equal((await readPartie()).ile, "tropicale");
      assert.equal(Object.keys(await listPions()).length, 0);
    } finally {
      globalThis.fetch = vraiFetch;
      if (tokenAvant === undefined) delete process.env.DISCORD_TOKEN;
      else process.env.DISCORD_TOKEN = tokenAvant;
      await resetTresor({ clearManches: true });
    }
  });
}

if (Redis.isFake) {
  test("révélation publique : rôle retiré aux vainqueurs précédents, donné aux vainqueurs ex aequo (faux Redis)", async () => {
    if (!ROLE_TRESOR_ID) return;
    await resetTresor({ clearManches: true });
    const vraiFetch = globalThis.fetch;
    const envAvant = { DISCORD_TOKEN: process.env.DISCORD_TOKEN, DISCORD_GUILD_ID: process.env.DISCORD_GUILD_ID };
    process.env.DISCORD_TOKEN = "test";
    process.env.DISCORD_GUILD_ID = "guild-test";
    const appels = [];
    globalThis.fetch = async (url, opts = {}) => {
      appels.push({ url: String(url), method: opts.method ?? "GET", body: opts.body ? JSON.parse(opts.body) : null });
      return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
    };
    const ANCIEN = "100000000000000001";
    const GARDE = "100000000000000002";
    const NOUVEAU = "100000000000000003";
    const role = (id) => `https://discord.com/api/v10/guilds/guild-test/members/${id}/roles/${ROLE_TRESOR_ID}`;
    try {
      // Partie précédente : deux vainqueurs, dont un qui gagne de nouveau
      await archiveManche({ winners: ["Ancien", "Garde"], winnerIds: [ANCIEN, GARDE], maxPoints: 40, ranking: [] });
      const publier = () => postTresor("salon-public", { force: true, noPing: true, isPublic: true });
      await publier(); // annonce
      await publier(); // indice 1
      const partie = await readPartie();
      for (const id of [GARDE, NOUVEAU]) {
        for (const [p, c] of partie.solution.entries()) await placerPion(id, p, c, { ile: partie.ile, username: id, pnj: true });
      }
      for (let i = 0; i < 14; i++) await publier(); // indices 2 à 14, révélation
      assert.ok((await readState()).termine);
      const roles = appels.filter((a) => a.url.includes("/roles/")).map((a) => [a.method, a.url]);
      assert.deepEqual(
        [...roles].sort(),
        [
          ["DELETE", role(ANCIEN)],
          ["PUT", role(GARDE)],
          ["PUT", role(NOUVEAU)],
        ].sort(),
      );
      assert.ok(roles.findIndex(([m]) => m === "DELETE") < roles.findIndex(([m]) => m === "PUT"), "retrait avant l'ajout");
      assert.deepEqual([...(await listManches())[0].winnerIds].sort(), [GARDE, NOUVEAU]);
      const fin = appels.filter((a) => a.method === "POST").at(-1).body;
      assert.ok(JSON.stringify(fin).includes(`rôle <@&${ROLE_TRESOR_ID}>`));
      assert.deepEqual(fin.allowed_mentions, { parse: [] }, "rôle cité sans notification");
    } finally {
      globalThis.fetch = vraiFetch;
      for (const [cle, valeur] of Object.entries(envAvant)) {
        if (valeur === undefined) delete process.env[cle];
        else process.env[cle] = valeur;
      }
      await resetTresor({ clearManches: true });
    }
  });
}
