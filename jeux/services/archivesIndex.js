// ============================================================
// archivesIndex.js — Index des saisons archivées d'un jeu hebdomadaire
// (SET `<préfixe>:archived_seasons`), pour relire `<préfixe>:archived:<id>`
// sans SCAN sur toute la base Upstash (partagée avec TrustRoyale).
//
// Alimenté par l'archivage de chaque jeu (indexerSaisonArchivee() quand
// HSETNX a réellement écrit). Amorçage automatique : tant que le SET ne
// contient pas la sentinelle `_amorce` (archives antérieures à l'index), la
// lecture fait un SCAN une seule fois puis enregistre les saisons trouvées
// et la sentinelle. Un reset du jeu efface aussi l'index
// (cleIndexArchives()).
// ============================================================

const SENTINELLE = "_amorce";

export const cleIndexArchives = (prefixe) => `${prefixe}:archived_seasons`;

/** Enregistre la saison d'une archive écrite. */
export async function indexerSaisonArchivee(redis, prefixe, seasonId) {
  if (seasonId == null) return;
  await redis.sadd(cleIndexArchives(prefixe), String(seasonId));
}

async function scanKeys(redis, pattern) {
  const keys = [];
  let cursor = "0";
  do {
    const [next, batch] = await redis.scan(cursor, { match: pattern, count: 200 });
    cursor = String(next);
    keys.push(...batch);
  } while (cursor !== "0");
  return keys;
}

/** Clés `<préfixe>:archived:<seasonId>` existantes, par saison croissante
 * (une commande, SCAN unique à l'amorçage). */
export async function clesArchives(redis, prefixe) {
  const debut = `${prefixe}:archived:`;
  const membres = (await redis.smembers(cleIndexArchives(prefixe))) ?? [];
  let ids;
  if (membres.includes(SENTINELLE)) {
    ids = membres.filter((m) => m !== SENTINELLE);
  } else {
    const scannees = (await scanKeys(redis, `${debut}*`)).map((k) => k.slice(debut.length));
    ids = [...new Set([...membres, ...scannees])];
    await redis.sadd(cleIndexArchives(prefixe), SENTINELLE, ...ids);
  }
  return ids
    .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))
    .map((id) => `${debut}${id}`);
}
