import assert from "assert";
import {
  MIN_JOUEURS,
  construireRecap,
  duelsExtremes,
  ecart,
  skinsParJoueur,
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
assert.deepStrictEqual(records, ["Bob (1 record)", "Alice (1 record)"]);
// Plusieurs records d'un même joueur : une seule entrée
assert.deepStrictEqual(
  recordsDeLaSemaine(
    [
      { nom: "Blackjack", precision: "5 manches", record: { discordId: "9", username: "libertade", points: 13, at: "2026-12-06T17:23:00Z" } },
      { nom: "Blackjack", precision: "10 manches", record: { discordId: "9", username: "libertade", points: 7, at: "2026-12-04T17:23:00Z" } },
      { nom: "Gobelet", precision: "5 manches", record: { discordId: "8", username: "displaynone", points: 163, at: "2026-12-03T17:23:00Z" } },
    ],
    semaine,
  ),
  ["libertade (2 records)", "displaynone (1 record)"],
);

// ── skinsParJoueur : regroupés par joueur, sans doublon ──
const noms = { 25: "Pikachu", 144: "Artikodin", 150: "Mewtwo" };
const skins = skinsParJoueur(
  [
    { type: "skin", discordId: "1", username: "Alice", id: 144, skin: "dore" },
    { type: "skin", discordId: "3", username: "Chloé", id: 150, skin: "shiny" },
    { type: "skin", discordId: "3", username: "Chloé", id: 25, skin: "dore" },
    { type: "skin", discordId: "3", username: "Chloé", id: 25, skin: "dore" }, // doublon
    { type: "legendaire", discordId: "1", username: "Alice", id: 150 },
  ],
  (id) => noms[id],
);
assert.deepStrictEqual(skins, ["Chloé (🌈 Mewtwo, 👑 Pikachu)", "Alice (👑 Artikodin)"]);

// ── duelsExtremes : parmi les duels joués, égalité dans l'ordre de NOMS_DUELS ──
assert.strictEqual(duelsExtremes({}), null);
assert.deepStrictEqual(duelsExtremes({ punto: 4 }), { plus: { nom: "Punto", parties: 4 }, moins: null });
assert.deepStrictEqual(duelsExtremes({ punto: 23, pendu: 2, grille: 23, frise: 0 }), {
  plus: { nom: "Bang!", parties: 23 },
  moins: { nom: "Pendu", parties: 2 },
});

// ── ecart : avec la semaine précédente ──
assert.strictEqual(ecart(22, null), "");
assert.strictEqual(ecart(22, 19), " (+3)");
assert.strictEqual(ecart(77, 82), " (-5)");
assert.strictEqual(ecart(5, 5), " (=)");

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
// Dans les yeux (février 2027) : nouveau mini-jeu de Culture geek
const yeux = nouveautesMiniJeux().find((n) => n.cle === "minijeu:yeux");
assert.strictEqual(yeux.date, "2027-01-31T23:00:00.000Z");
assert.match(yeux.texte, /Culture geek.*Dans les yeux/);

// ── construireRecap ──
assert.strictEqual(construireRecap({ joueurs: MIN_JOUEURS - 1, manches: 5, duels: 1 }), null, "semaine trop calme");
const texte = construireRecap({
  joueurs: 14,
  manches: 38,
  duels: 21,
  precedente: { joueurs: 11, manches: 40, duels: 21 },
  duelsParJeu: { punto: 12, pendu: 1, bac: 8 },
  nouveautes: [{ texte: "📕 Le **Pokédex** est arrivé !" }],
  rapides,
  cachecache: "🫣 Cache-cache : Kévina trouvée jeudi en 23 essais",
  records: ["libertade (4 records)", "displaynone (1 record)", "Noalety (1 record)", "Bob (1 record)"],
  skins,
  passeports: ["Alice", "Bob", "Chloé", "Dan"],
  salonJeux: "123",
});
assert.strictEqual(
  texte,
  [
    "# 🎲 La semaine des jeux\n**14 joueurs** cette semaine (+3) : 38 participations aux mini-jeux (-2) et 21 duels joués (=).",
    "## 🆕 Nouveauté\n- 📕 Le **Pokédex** est arrivé !",
    [
      "## ✨ Faits marquants",
      "- ⚔️ Duel le plus joué : Punto (12 parties), le moins joué : Pendu (1 partie)",
      "- ⚡ Les plus rapides : Alice (Trivia Geek, Concept), Bob (Plat Pays) et Chloé (Pêle-mêle)",
      "- 🫣 Cache-cache : Kévina trouvée jeudi en 23 essais",
      "- 🔥 Records du mois : libertade (4 records), displaynone (1 record), Noalety (1 record) et Bob (1 record)",
      "- 🎨 Skins : Chloé (🌈 Mewtwo, 👑 Pikachu) et Alice (👑 Artikodin)",
      "- 🛂 Passeports complets : Alice, Bob, Chloé et 1 autre",
    ].join("\n"),
    "Viens jouer dans <#123> (rôle MINI-JEUX dans le salon « Rôles-et-notifs »).",
  ].join("\n\n"),
);
// Semaine sans fait marquant ni duel : ni section vide ni chiffre à zéro
assert.strictEqual(
  construireRecap({ joueurs: 4, manches: 6, duels: 0, salonJeux: "123" }),
  "# 🎲 La semaine des jeux\n**4 joueurs** cette semaine : 6 participations aux mini-jeux.\n\nViens jouer dans <#123> (rôle MINI-JEUX dans le salon « Rôles-et-notifs »).",
);

// ── Payload : jamais de ping, illustration de /mini-jeux ──
const payload = construirePayload("texte");
assert.deepStrictEqual(payload.allowed_mentions, { parse: [] });
assert.strictEqual(payload.content, undefined);
assert.match(payload.embeds[0].image.url, /recap\/taverne\.webp/);

console.log("recapSemaine.test.js OK");
