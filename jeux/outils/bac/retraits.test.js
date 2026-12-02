// Retraits des mots de Kévina (retraits/<thème>.txt) appliqués aux listes :
// aucun mot retiré ne reste chez Kévina (correspondance exacte).
import test from "node:test";
import assert from "node:assert";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOSSIER = path.join(__dirname, "retraits");
const LISTES = path.resolve(__dirname, "..", "..", "data", "bac");

test("retraits des mots de Kévina", () => {
  for (const fichier of fs.readdirSync(DOSSIER).filter((f) => f.endsWith(".txt"))) {
    const id = fichier.replace(/\.txt$/, "");
    const liste = JSON.parse(fs.readFileSync(path.join(LISTES, `${id}.json`), "utf8"));
    const retraits = fs
      .readFileSync(path.join(DOSSIER, fichier), "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    const kevina = new Set(liste.kevina);
    for (const mot of retraits) {
      assert.ok(!kevina.has(mot), `${id} : « ${mot} » encore chez Kévina (lancer genererListes.mjs --retraits)`);
    }
  }
});
