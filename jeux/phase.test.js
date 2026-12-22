// Phase d'ouverture de Kévina : blocs ouverts par phase, bloc de chaque
// interaction, garde de chaque cron des jeux. Analyse statique pour les
// crons : aucun script n'est lancé.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { OUVERTURE, PHASE, blocOuvert } from "./phase.js";
import {
  ROUTE_PAR_COMMANDE,
  ROUTE_PAR_FAMILLE,
  blocDeCommande,
  blocDeFamille,
  blocPour,
} from "./discord/routes/aiguillage.js";
import { buildAideMessage } from "./discord/handlers/aide.js";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const lire = (chemin) => readFileSync(join(racine, chemin), "utf8");

test("phase en cours valide", () => {
  assert.ok([1, 2, 3].includes(PHASE));
});

test("blocs ouverts par phase : duels, puis Pokédex, puis le reste", () => {
  const ouverts = (phase) =>
    Object.keys(OUVERTURE).filter((b) => blocOuvert(b, phase));
  assert.deepEqual(ouverts(1), ["duels"]);
  assert.deepEqual(ouverts(2), ["duels", "pokedex"]);
  assert.deepEqual(ouverts(3), ["duels", "pokedex", "minijeux", "speciaux"]);
  assert.throws(() => blocOuvert("inconnu", 3));
});

test("chaque commande de Kévina a un bloc, sauf /aide", () => {
  for (const nom of Object.keys(ROUTE_PAR_COMMANDE)) {
    if (nom === "aide") assert.equal(blocDeCommande(nom), null);
    else
      assert.ok(
        Object.hasOwn(OUVERTURE, blocDeCommande(nom)),
        `/${nom} sans bloc`,
      );
  }
  assert.equal(blocDeCommande("pokemon"), "pokedex");
  assert.equal(blocDeCommande("mini-jeux"), "minijeux");
  assert.equal(blocDeCommande("mini-jeux-champions"), "minijeux");
  assert.equal(blocDeCommande("quatre"), "duels");
});

test("chaque famille de custom_id a un bloc", () => {
  for (const famille of Object.keys(ROUTE_PAR_FAMILLE)) {
    assert.ok(
      Object.hasOwn(OUVERTURE, blocDeFamille(famille)),
      `${famille}_ sans bloc`,
    );
  }
  assert.equal(blocDeFamille("boss"), "minijeux");
  assert.equal(blocDeFamille("cachecache"), "minijeux");
  assert.equal(blocDeFamille("pokedex"), "pokedex");
  assert.equal(blocDeFamille("coffre"), "speciaux");
  assert.equal(blocDeFamille("puntoduel"), "duels");
});

test("blocPour : commandes, autocomplétion, boutons et modales ; inconnu ou /aide → null", () => {
  assert.equal(blocPour({ type: 2, data: { name: "pokemon" } }), "pokedex");
  assert.equal(blocPour({ type: 4, data: { name: "bac" } }), "duels");
  assert.equal(blocPour({ type: 2, data: { name: "aide" } }), null);
  assert.equal(
    blocPour({ type: 3, data: { custom_id: "meow_jouer" } }),
    "speciaux",
  );
  assert.equal(
    blocPour({ type: 5, data: { custom_id: "zoom2_answer_modal:1" } }),
    "minijeux",
  );
  assert.equal(blocPour({ type: 3, data: { custom_id: "inconnu_x" } }), null);
});

test("/aide : phase 1 = duels seuls, phase 2 = + Pokédex", () => {
  const phase1 = buildAideMessage(1).content;
  assert.ok(phase1.includes("`/quatre`"));
  assert.ok(!phase1.includes("/pokemon") && !phase1.includes("/mini-jeux"));
  const phase2 = buildAideMessage(2).content;
  assert.ok(phase2.includes("/pokemon") && !phase2.includes("/mini-jeux"));
});

test("chaque cron des jeux passe par la garde de phase", () => {
  const scripts = JSON.parse(lire("package.json")).scripts;
  const workflows = readdirSync(join(racine, ".github/workflows")).filter((f) =>
    f.endsWith(".yml"),
  );
  let gardes = 0;
  for (const workflow of workflows) {
    for (const [, nom] of lire(`.github/workflows/${workflow}`).matchAll(
      /npm run ([a-z0-9:-]+)/g,
    )) {
      const fichier = scripts[nom]?.match(/node (jeux\/scripts\/\S+\.js)/)?.[1];
      if (!fichier) continue;
      assert.match(
        lire(fichier),
        /arreterSiFerme\("(duels|pokedex|minijeux|speciaux)"/,
        `${fichier} (${workflow}) sans garde de phase`,
      );
      gardes++;
    }
  }
  assert.ok(gardes >= 15, `${gardes} crons des jeux trouvés`);
});
