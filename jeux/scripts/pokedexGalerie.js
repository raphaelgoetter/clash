#!/usr/bin/env node
// pokedexGalerie.js
// Galerie des skins du Pokédex : affiche les premiers détenteurs, ou
// reprend (--reprendre) les skins déjà présents dans les collections actives
// qui n'y sont pas encore (mise en place de la galerie). Rien n'est posté sur
// Discord.
//
// Usage :
//   node jeux/scripts/pokedexGalerie.js                        — galerie publique
//   node jeux/scripts/pokedexGalerie.js --reprendre --dry-run  — ce qui serait repris
//   node jeux/scripts/pokedexGalerie.js --reprendre            — reprise réelle
//   … --test                                                    — salon de test (pokedex:test:*)

import "../env.js";

import { loadPokedex, lireGalerie, reprendreGalerie } from "../services/pokedex.js";
import { trierGalerie, INFO_SKIN } from "../services/pokedexRules.js";

const espace = process.argv.includes("--test") ? "test" : "public";
const reprendre = process.argv.includes("--reprendre");
const dryRun = process.argv.includes("--dry-run");

(async () => {
  try {
    const { index } = await loadPokedex();
    const nom = ({ id, skin }) => `${INFO_SKIN[skin].emoji} ${index.nom(id)} ${INFO_SKIN[skin].nom}`;
    if (reprendre) {
      const { ajoutes, conflits } = await reprendreGalerie(espace, { dryRun });
      console.log(`[${espace}]${dryRun ? " (dry-run)" : ""} ${ajoutes.length} skin(s) repris :`);
      for (const a of trierGalerie(ajoutes, index)) console.log(`  ${nom(a)} : ${a.username}`);
      for (const c of conflits) console.log(`  ⚠️ ${c.champ} détenu par ${c.detenteurs.join(", ")} : le premier lu l'emporte`);
    }
    const galerie = trierGalerie(await lireGalerie(espace), index);
    console.log(`\n[${espace}] Galerie : ${galerie.length} skin(s)`);
    for (const e of galerie) console.log(`  ${nom(e)} : ${e.username}${e.at ? ` (${e.at.slice(0, 10)})` : ""}`);
    process.exit(0);
  } catch (err) {
    console.error("[Pokédex] Échec de la galerie :", err.message);
    process.exit(1);
  }
})();
