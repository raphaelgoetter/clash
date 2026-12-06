import assert from "assert";
import {
  MIN_JOUEURS,
  construireRecap,
  legendairesParJoueur,
  completsPeleMele,
  ligneCacheCache,
  listeNoms,
  nouveautesAAnnoncer,
  nouveautesMiniJeux,
  plusRapides,
  recordsDeLaSemaine,
} from "./recapSemaine.js";
import { construirePayload } from "../discord/handlers/recapSemaine.js";

// Semaine du lundi 30/11/2026 (minuit à Paris) au dimanche 06/12 au soir.
const semaine = { debut: new Date("2026-11-29T23:00:00Z"), fin: new Date("2026-12-06T18:14:00Z") };

// ── listeNoms : au plus 3 noms, puis « et X autres » ──
assert.strictEqual(listeNoms([]), "");
assert.strictEqual(listeNoms(["A"]), "A");
assert.strictEqual(listeNoms(["A", "B"]), "A et B");
assert.strictEqual(listeNoms(["A", "B", "C"]), "A, B et C");
assert.strictEqual(listeNoms(["A", "B", "C", "D"]), "A, B, C et 1 autre");
assert.strictEqual(listeNoms(["A", "B", "C", "D", "E"]), "A, B, C et 2 autres");

// ── plusRapides : premier à trouver chaque manche de la semaine, par joueur ──
const r = (jeu, gameId, postedAt, discordId, pseudo, solvedAt, score = 3) => ({ jeu, gameId, postedAt, discordId, pseudo, solvedAt, score });
const rapides = plusRapides(
  [
    r("platpays", "p1", "2026-12-04T18:08:00Z", "1", "Alice", "2026-12-04T18:20:00Z"),
    r("platpays", "p1", "2026-12-04T18:08:00Z", "2", "Bob", "2026-12-04T18:12:00Z"), // plus rapide
    r("concept", "c1", "2026-12-05T18:10:00Z", "1", "Alice", "2026-12-05T19:00:00Z"),
    r("triviageek", "t1", "2026-11-30T18:02:00Z", "3", "Chloé", "2026-11-30T18:03:00Z", 0), // mauvaise réponse
    r("triviageek", "t1", "2026-11-30T18:02:00Z", "1", "Alice", "2026-11-30T18:05:00Z"),
    r("pelemele", "m1", "2026-12-05T18:10:00Z", "3", "Chloé", "2026-12-05T18:40:00Z"), // tous les mots (filtré par completsPeleMele)
    r("frame", "f0", "2026-11-25T18:06:00Z", "3", "Chloé", "2026-11-30T09:00:00Z"), // manche de la semaine passée
  ],
  semaine,
);
assert.deepStrictEqual(rapides, [
  { pseudo: "Alice", jeux: ["Trivia Geek", "Concept"] },
  { pseudo: "Bob", jeux: ["Plat Pays"] },
  { pseudo: "Chloé", jeux: ["Pêle-mêle"] },
]);

// ── completsPeleMele : premier à trouver TOUS les mots de la manche en cours ──
const pm = (gameId, discordId, reponse) => ({ gameId, discordId, reponse, score: 5 });
assert.deepStrictEqual(
  completsPeleMele([pm("7", "1", "Paris, Lima"), pm("7", "2", "Paris, Lima, Oslo"), pm("6", "3", "Rome, Oslo, Lima")], { gameId: "7", totalValidWords: 3 }).map((x) => x.discordId),
  ["2"],
);
assert.deepStrictEqual(completsPeleMele([pm("7", "2", "Paris, Lima, Oslo")], null), []);
assert.deepStrictEqual(completsPeleMele([pm("7", "2", "Paris, Lima, Oslo")], { gameId: "7" }), [], "sans nombre de mots");

// ── recordsDeLaSemaine : établis dans la semaine, séries d'au moins 3 ──
const records = recordsDeLaSemaine(
  [
    { nom: "Quatre à la suite", record: { username: "Bob", serie: 7, at: "2026-12-02T20:00:00Z" } },
    { nom: "Punto", record: { username: "Alice", serie: 2, at: "2026-12-02T20:00:00Z" } }, // série trop courte
    { nom: "Gobelet", precision: "10 manches", record: { username: "Alice", points: 112, at: "2026-12-03T20:00:00Z" } },
    { nom: "Frise", record: { username: "Chloé", serie: 5, at: "2026-11-27T20:00:00Z" } }, // semaine passée
    { nom: "Potato", record: null },
  ],
  semaine,
);
// Semaine du 6/12 : mois commencé depuis 5 jours, records en points exclus
assert.deepStrictEqual(records, ["Bob (Quatre à la suite, 7 d'affilée)"]);
// Semaine suivante (mois commencé depuis 12 jours) : records en points cités
const semaine2 = { debut: new Date("2026-12-06T23:00:00Z"), fin: new Date("2026-12-13T18:14:00Z") };
assert.deepStrictEqual(
  recordsDeLaSemaine(
    [
      { nom: "Gobelet", precision: "10 manches", record: { username: "Alice", points: 112, at: "2026-12-10T20:00:00Z" } },
      { nom: "Quatre à la suite", record: { username: "Bob", serie: 7, at: "2026-12-08T20:00:00Z" } },
    ],
    semaine2,
  ),
  ["Alice (Gobelet 10 manches, 112 pts)", "Bob (Quatre à la suite, 7 d'affilée)"],
);
// 1er du mois un dimanche : récap du jour, première semaine ; dimanche suivant (7 jours) : cités
const record1er = [{ nom: "Blackjack", precision: "5 manches", record: { username: "Alice", points: 40, at: "2026-11-01T10:00:00Z" } }];
assert.deepStrictEqual(recordsDeLaSemaine(record1er, { debut: new Date("2026-10-25T23:00:00Z"), fin: new Date("2026-11-01T18:14:00Z") }), []);

// ── legendairesParJoueur : regroupés par joueur, sans doublon ──
const noms = { 144: "Artikodin", 145: "Électhor", 150: "Mewtwo" };
const legendaires = legendairesParJoueur(
  [
    { type: "legendaire", discordId: "1", username: "Alice", id: 144 },
    { type: "legendaire", discordId: "3", username: "Chloé", id: 150 },
    { type: "legendaire", discordId: "3", username: "Chloé", id: 145 },
    { type: "palier", discordId: "1", username: "Alice", valeur: 50 },
  ],
  (id) => noms[id],
);
assert.deepStrictEqual(legendaires, ["Chloé (Mewtwo, Électhor)", "Alice (Artikodin)"]);

// ── ligneCacheCache ──
assert.strictEqual(ligneCacheCache(null, semaine), null);
assert.strictEqual(ligneCacheCache({ startedAt: "2026-11-26T18:12:00Z", trouve: null }, semaine), null, "manche de la semaine passée");
assert.strictEqual(ligneCacheCache({ startedAt: "2026-12-03T18:12:00Z", trouve: null }, semaine), "🫣 Cache-cache : Kévina n'a pas encore été trouvée");
assert.strictEqual(
  ligneCacheCache({ startedAt: "2026-12-03T18:12:00Z", trouve: { essais: 23, at: "2026-12-03T21:30:00Z" } }, semaine),
  "🫣 Cache-cache : Kévina trouvée jeudi en 23 essais",
);

// ── Nouveautés : annoncées une fois, dans les 30 jours ──
const liste = [
  { cle: "pokedex", date: "2026-12-01T07:00:00Z", texte: "Pokédex" },
  { cle: "vieux", date: "2026-10-01T07:00:00Z", texte: "Vieux" },
  { cle: "futur", date: "2027-01-01T07:00:00Z", texte: "Futur" },
];
const now = new Date("2026-12-13T18:14:00Z");
assert.deepStrictEqual(nouveautesAAnnoncer(liste, new Set(), now).map((n) => n.cle), ["pokedex"]);
assert.deepStrictEqual(nouveautesAAnnoncer(liste, new Set(["pokedex"]), now), []);
// Sékoidon (janvier 2027) : nouveau mini-jeu des Curiosités
const sekoidon = nouveautesMiniJeux().find((n) => n.cle === "minijeu:sekoidon");
assert.strictEqual(sekoidon.date, "2026-12-31T23:00:00.000Z");
assert.match(sekoidon.texte, /Curiosités.*Sékoidon/);

// ── construireRecap ──
assert.strictEqual(construireRecap({ joueurs: MIN_JOUEURS - 1, manches: 5, victoires: 1 }), null, "semaine trop calme");
const texte = construireRecap({
  joueurs: 14,
  manches: 38,
  victoires: 21,
  nouveautes: [{ texte: "📕 Le **Pokédex** est arrivé !" }],
  rapides,
  cachecache: "🫣 Cache-cache : Kévina trouvée jeudi en 23 essais",
  records,
  legendaires,
  passeports: ["Alice", "Bob", "Chloé", "Dan"],
  salonJeux: "123",
});
assert.strictEqual(
  texte,
  [
    "# 🎲 La semaine des jeux\n**14 joueurs** cette semaine : 38 manches de mini-jeux et 21 victoires en duel.",
    "## 🆕 Nouveauté\n- 📕 Le **Pokédex** est arrivé !",
    [
      "## ✨ Faits marquants",
      "- ⚡ Les plus rapides : Alice (Trivia Geek, Concept), Bob (Plat Pays) et Chloé (Pêle-mêle)",
      "- 🫣 Cache-cache : Kévina trouvée jeudi en 23 essais",
      "- 🔥 Records du mois : Bob (Quatre à la suite, 7 d'affilée)",
      "- 🐉 Légendaires : Chloé (Mewtwo, Électhor) et Alice (Artikodin)",
      "- 🛂 Passeports complets : Alice, Bob, Chloé et 1 autre",
    ].join("\n"),
    "Viens jouer dans <#123> (rôle MINI-JEUX dans le salon « Rôles-et-notifs »).",
  ].join("\n\n"),
);
// Semaine sans fait marquant ni duel : ni section vide ni chiffre à zéro
assert.strictEqual(
  construireRecap({ joueurs: 4, manches: 6, victoires: 0, salonJeux: "123" }),
  "# 🎲 La semaine des jeux\n**4 joueurs** cette semaine : 6 manches de mini-jeux.\n\nViens jouer dans <#123> (rôle MINI-JEUX dans le salon « Rôles-et-notifs »).",
);

// ── Payload : jamais de ping, illustration de /mini-jeux ──
const payload = construirePayload("texte");
assert.deepStrictEqual(payload.allowed_mentions, { parse: [] });
assert.strictEqual(payload.content, undefined);
assert.match(payload.embeds[0].image.url, /blackjack-start\.webp/);

console.log("recapSemaine.test.js OK");
