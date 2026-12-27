// Table d'aiguillage de jeux/api/discord.js : chaque commande de Kévina et
// chaque famille de custom_id (acceptée par une route ou émise par un
// handler) mène à la bonne route ; une interaction inconnue prend le repli.
// Analyse statique des sources : aucun script n'est importé (registerCommands
// enregistre des commandes à l'import), aucune interaction n'est jouée.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  ORDRE_ROUTES,
  ROUTE_PAR_COMMANDE,
  ROUTE_PAR_FAMILLE,
  chargerRoute,
  estBoutonBoss,
  familleCustomId,
  refusAvantPremiere,
  routePour,
  routesAEssayer,
} from "./aiguillage.js";

const ici = dirname(fileURLToPath(import.meta.url));
const racine = join(ici, "../../..");
const lire = (chemin) => readFileSync(chemin, "utf8");
const sourceRoute = (nom) => lire(join(ici, `${nom}.js`));

// Familles de custom_id reconnues par le code d'une route.
function famillesAcceptees(source) {
  const familles = new Set();
  const motifs = [
    /(?<!typeof body\.data\?\.)custom_id(?:\.startsWith\(|\s*===\s*|\.split\(":"\)\[0\]\s*===\s*)"([a-z0-9]+)[_:"]/g,
    /\/\^([a-z0-9]+)_/g,
  ];
  for (const motif of motifs) for (const [, f] of source.matchAll(motif)) familles.add(f);
  return familles;
}

// Commandes slash reconnues par le code d'une route.
function commandesAcceptees(source) {
  const commandes = new Set();
  for (const [, c] of source.matchAll(/data\?\.name === "([a-z0-9-]+)"/g)) commandes.add(c);
  for (const [, liste] of source.matchAll(/\[([^\]]+)\]\.includes\(body\.data\?\.name\)/g)) {
    for (const [, c] of liste.matchAll(/"([a-z0-9-]+)"/g)) commandes.add(c);
  }
  return commandes;
}

// JEUX_COMMANDS lu dans le texte de scripts/registerCommands.js (jamais importé).
function jeuxCommands() {
  const source = lire(join(racine, "scripts/registerCommands.js"));
  const bloc = source.match(/const JEUX_COMMANDS = new Set\(\[([\s\S]*?)\]\)/);
  assert.ok(bloc, "JEUX_COMMANDS introuvable dans scripts/registerCommands.js");
  return [...bloc[1].matchAll(/"([a-z0-9-]+)"/g)].map(([, c]) => c);
}

// Familles de custom_id émises par les handlers (lignes `custom_id:` à
// littéral, préfixes construits par variable : triviaEngine).
function famillesEmises() {
  const familles = new Set();
  const parcourir = (dossier) => {
    for (const entree of readdirSync(dossier, { withFileTypes: true })) {
      const chemin = join(dossier, entree.name);
      if (entree.isDirectory()) parcourir(chemin);
      else if (entree.name.endsWith(".js") && !entree.name.endsWith(".test.js")) {
        const source = lire(chemin);
        const motifs = [
          /custom_id:\s*[`"']([a-z0-9]+)[_:`"']/g,
          /(?:CUSTOM_ID|answerPrefix|customId)\s*[=:]\s*[`"']([a-z0-9]+)_/g,
          /=>\s*`([a-z0-9]+)_\$\{/g,
        ];
        for (const motif of motifs) for (const [, f] of source.matchAll(motif)) familles.add(f);
      }
    }
  };
  parcourir(join(racine, "jeux/discord/handlers"));
  return familles;
}

test("chaque commande de JEUX_COMMANDS est aiguillée vers la route qui la traite", () => {
  const commandes = jeuxCommands();
  assert.ok(commandes.length >= 10);
  for (const commande of commandes) {
    const route = routePour({ type: 2, data: { name: commande } });
    assert.ok(route, `commande /${commande} absente de ROUTE_PAR_COMMANDE`);
    assert.ok(commandesAcceptees(sourceRoute(route)).has(commande), `/${commande} non traitée par ${route}.js`);
  }
});

test("chaque commande reconnue par une route figure dans la table, vers cette route", () => {
  for (const route of ORDRE_ROUTES) {
    for (const commande of commandesAcceptees(sourceRoute(route))) {
      assert.equal(ROUTE_PAR_COMMANDE[commande], route, `/${commande} (${route}.js)`);
    }
  }
  for (const [commande, route] of Object.entries(ROUTE_PAR_COMMANDE)) {
    assert.ok(commandesAcceptees(sourceRoute(route)).has(commande), `/${commande} n'est pas traitée par ${route}.js`);
  }
});

test("chaque famille de custom_id reconnue par une route est aiguillée vers elle", () => {
  for (const route of ORDRE_ROUTES) {
    const familles = famillesAcceptees(sourceRoute(route));
    assert.ok(familles.size > 0, `aucune famille trouvée dans ${route}.js`);
    for (const famille of familles) {
      assert.equal(ROUTE_PAR_FAMILLE[famille], route, `famille ${famille}_ (${route}.js)`);
    }
  }
  for (const [famille, route] of Object.entries(ROUTE_PAR_FAMILLE)) {
    assert.ok(famillesAcceptees(sourceRoute(route)).has(famille), `${famille}_ n'est pas traitée par ${route}.js`);
  }
});

test("chaque famille de custom_id émise par un handler est dans la table", () => {
  const emises = famillesEmises();
  // Garde-fou de l'extraction : quelques familles connues
  for (const f of ["boss", "pokedex", "coffre", "meow", "blackjackduel", "trivia", "zoom2"]) {
    assert.ok(emises.has(f), `extraction : ${f} non trouvée`);
  }
  for (const famille of emises) {
    assert.ok(Object.hasOwn(ROUTE_PAR_FAMILLE, famille), `famille ${famille}_ émise mais absente de ROUTE_PAR_FAMILLE`);
  }
});

test("routePour : boutons, selects et modales par famille, familles proches distinctes", () => {
  const bouton = (custom_id, type = 3) => routePour({ type, data: { custom_id } });
  assert.equal(bouton("boss_lancer:3"), "boss");
  assert.equal(bouton("minijeux_stats"), "miniJeux");
  assert.equal(bouton("zoom_answer:1"), "miniJeux");
  assert.equal(bouton("zoom2_answer_modal:1", 5), "miniJeux");
  assert.equal(bouton("meow_jouer"), "jeuxSpeciaux");
  assert.equal(bouton("blackjackduel_jouer:abc"), "duels");
  assert.equal(bouton("pont_regles"), "jeuxSpeciaux");
  assert.equal(bouton("gobeletduel_regles"), "duels");
  assert.equal(bouton("pokedex_echange:p:4"), "jeuxSpeciaux");
  assert.equal(bouton("pokedex_ball:p:2"), "jeuxSpeciaux");
  assert.equal(bouton("pokedex_cadeau:p"), "jeuxSpeciaux");
  assert.equal(routePour({ type: 2, data: { name: "pokemon" } }), "jeuxSpeciaux");
  assert.equal(bouton("penduduel_mot:1:solo", 5), "duels");
  assert.equal(familleCustomId("pelemele_rules"), "pelemele");
  assert.equal(familleCustomId("boss:1"), "boss");
});

test("interaction inconnue : repli sur toutes les routes dans l'ordre historique", () => {
  assert.deepEqual(ORDRE_ROUTES, ["boss", "miniJeux", "jeuxSpeciaux", "duels", "bredele"]);
  for (const body of [
    { type: 3, data: { custom_id: "inconnu_bouton:1" } },
    { type: 2, data: { name: "commande-inconnue" } },
    { type: 2, data: { name: "constructor" } },
    { type: 3, data: { custom_id: "toString" } },
    { type: 4, data: { name: "commande-inconnue" } },
    { type: 3, data: {} },
    {},
  ]) {
    assert.equal(routePour(body), null);
    assert.deepEqual(routesAEssayer(body), ORDRE_ROUTES);
  }
  // Interaction connue : sa route d'abord, les autres ensuite (même repli)
  assert.deepEqual(routesAEssayer({ type: 2, data: { name: "bang" } }), ["duels", "boss", "miniJeux", "jeuxSpeciaux", "bredele"]);
  // Autocomplétion d'une option : route de la commande
  assert.equal(routePour({ type: 4, data: { name: "pokemon" } }), "jeuxSpeciaux");
});

test("estBoutonBoss : seuls les boutons boss_* (exception hors serveur)", () => {
  assert.equal(estBoutonBoss({ type: 3, data: { custom_id: "boss_jouer:1" } }), true);
  assert.equal(estBoutonBoss({ type: 5, data: { custom_id: "boss_jouer:1" } }), false);
  assert.equal(estBoutonBoss({ type: 3, data: { custom_id: "minijeux_stats" } }), false);
});

test("chargerRoute : chaque route se charge une fois et rend sa fonction", async () => {
  for (const nom of ORDRE_ROUTES) {
    const route = await chargerRoute(nom);
    assert.equal(typeof route, "function", nom);
    assert.equal(chargerRoute(nom), chargerRoute(nom));
  }
});

test("refusAvantPremiere : seul /bredele sur son serveur, refusée ailleurs hors salon de test", () => {
  const ap = "serveur-ap";
  const test_ = "salon-test";
  const cmd = (name, guild_id, channel_id = "c") => ({ type: 2, guild_id, channel_id, data: { name } });
  const bouton = (custom_id, guild_id, channel_id = "c") => ({ type: 3, guild_id, channel_id, data: { custom_id } });
  // Serveur de l'avant-première : Bredele seule
  assert.equal(refusAvantPremiere(cmd("bredele", ap), ap, test_), null);
  assert.equal(refusAvantPremiere(bouton("bredele_choix:1:0", ap), ap, test_), null);
  for (const corps of [cmd("bang", ap), cmd("aide", ap), cmd("pokemon", ap), bouton("pokedex_capture", ap), cmd("inconnue", ap)]) {
    assert.match(refusAvantPremiere(corps, ap, test_), /pas encore ouvert/);
  }
  // Autre serveur : tout sauf Bredele, Bredele permise dans le salon de test
  assert.equal(refusAvantPremiere(cmd("bang", "autre"), ap, test_), null);
  assert.equal(refusAvantPremiere(bouton("boss_x", undefined), ap, test_), null);
  assert.match(refusAvantPremiere(cmd("bredele", "autre"), ap, test_), /pas disponible sur ce serveur/);
  assert.equal(refusAvantPremiere(cmd("bredele", "autre", test_), ap, test_), null);
  assert.equal(refusAvantPremiere(bouton("bredele_choix:1:0", "autre", test_), ap, test_), null);
  // Sans avant-première : rien n'est refusé
  assert.equal(refusAvantPremiere(cmd("bredele", "autre"), null, test_), null);
  assert.equal(refusAvantPremiere(cmd("bang", ap), null, test_), null);
});
