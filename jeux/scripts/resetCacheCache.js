#!/usr/bin/env node
// resetCacheCache.js
// Remet à zéro Cache-cache : plus de manche active (la prochaine
// publication ne poste aucun bilan), record collectif effacé. Destructif.
//
// Usage : node jeux/scripts/resetCacheCache.js

import "../env.js";

import { resetCacheCache } from "../services/cachecache.js";

(async () => {
  try {
    await resetCacheCache();
    console.log("Cache-cache remis à zéro : plus de manche active, record effacé.");
  } catch (err) {
    console.error("Échec de la remise à zéro :", err.message);
    process.exit(1);
  }
})();
