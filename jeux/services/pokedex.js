// ============================================================
// pokedex.js — Pokédex (jeu quotidien de collection) : catalogue, stockage
// Redis, actions des joueurs (capture, Transformer, marché, skins), victoire,
// événements du récap, PNJ du salon de test.
// Règles pures : pokedexRules.js. Règles du jeu : jeux/docs/jeux-speciaux.md,
// section « Pokédex ».
//
// Deux espaces de clés indépendants : `pokedex:*` (salon public) et
// `pokedex:test:*` (salon de test).
// Une clé par joueur, expirée après `inactivite_jours` sans action : la
// collection est perdue. `inscrits` liste les joueurs ; une clé expirée y
// est repérée (MGET → null) et passe dans `perdus`.
// ⚠️ automaticDeserialization désactivée (IDs Discord > MAX_SAFE_INTEGER).
// ============================================================

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { Redis } from "@upstash/redis";
import {
  indexer,
  nouveauJoueur,
  bilan,
  momentsForts,
  ajouter,
  possede,
  capturer,
  recompenseSerie,
  tenterChance,
  tirerSkins,
  configSkinsDuJour,
  transformer,
  echanger,
  echangeables,
  echangerAvecJoueur,
  echangeSubiDisponible,
  doublePour,
  exemplaires,
  offresEchange,
  echangesActifs,
  doubles,
  ouvrirCadeau,
  cadeauDisponible,
  recompenseTirage,
  noterCadeauxSkin,
  cadeauSkinEnAttente,
  ouvrirCadeauSkin,
  champGalerie,
  lireChampGalerie,
  INFO_SKIN,
  ID_SPECIAL,
  TRANSFORMABLES,
  RARETES,
} from "./pokedexRules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOGUE_JSON_PATH = path.resolve(__dirname, "..", "data", "pokedex", "pokedex.json");

let _redis = null;
function getRedis() {
  if (!_redis) {
    _redis = new Redis({
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
      automaticDeserialization: false,
    });
  }
  return _redis;
}

const toJson = (value) => JSON.stringify(value);
function fromJson(raw) {
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function scanDelete(pattern) {
  const keys = [];
  let cursor = "0";
  do {
    const [next, batch] = await getRedis().scan(cursor, { match: pattern, count: 200 });
    cursor = next;
    keys.push(...batch);
  } while (String(cursor) !== "0");
  if (keys.length) await getRedis().del(...keys);
}

// ── Espaces de clés ───────────────────────────────────────────────

// `espace` : "public" ou "test" (code court « p » / « t » dans les custom_id)
export const codeEspace = (espace) => (espace === "test" ? "t" : "p");
export const espaceDuCode = (code) => (code === "t" ? "test" : "public");
const prefixe = (espace) => (espace === "test" ? "pokedex:test" : "pokedex");

const cle = {
  state: (e) => `${prefixe(e)}:state`,
  joueur: (e, id) => `${prefixe(e)}:joueur:${id}`,
  inscrits: (e) => `${prefixe(e)}:inscrits`,
  perdus: (e) => `${prefixe(e)}:perdus`,
  // Joueurs ayant capturé ce jour-là (compteur du message public)
  joueursDuJour: (e, jour) => `${prefixe(e)}:joueurs:${jour}`,
  evenements: (e, jour) => `${prefixe(e)}:evenements:${jour}`,
  // Classement complet d'un jour clos, figé à la publication du lendemain
  classement: (e, jour) => `${prefixe(e)}:classement:${jour}`,
  verrou: (e, id) => `${prefixe(e)}:verrou:${id}`,
  majCompteur: (e, jour) => `${prefixe(e)}:maj_compteur:${jour}`,
  // Dernier nombre de joueurs affiché dans le pied du message public
  compteurAffiche: (e, jour) => `${prefixe(e)}:compteur_affiche:${jour}`,
  gagnant: (e) => `${prefixe(e)}:gagnant`,
  // Galerie des skins : permanente, jamais effacée par resetPokedex()
  galerie: (e) => `${prefixe(e)}:galerie`,
};

const TTL_JOUR_SECONDES = 40 * 24 * 3600;
export const MAJ_COMPTEUR_SECONDES = 30;

// ── Catalogue et config (statiques) ───────────────────────────────

let catalogueCache = null;
// { config, pokemons, index }
export async function loadPokedex() {
  if (catalogueCache) return catalogueCache;
  const { config, pokemons } = JSON.parse(await fs.readFile(CATALOGUE_JSON_PATH, "utf-8"));
  catalogueCache = { config, pokemons, index: indexer(pokemons) };
  return catalogueCache;
}

// ── État (muté par la publication quotidienne et la victoire) ─────

// { jour, channelId, messageId, publishedAt, pause, marche, termine, embeds, components }
export async function readState(espace) {
  return fromJson(await getRedis().get(cle.state(espace)));
}

export async function writeState(espace, state) {
  await getRedis().set(cle.state(espace), toJson(state));
}

// ── Joueurs ───────────────────────────────────────────────────────

export async function readJoueur(espace, discordId) {
  const joueur = fromJson(await getRedis().get(cle.joueur(espace, discordId)));
  if (joueur && joueur.sr === undefined && joueur.j > 0) await reconstituerSerie(espace, discordId, joueur);
  return joueur;
}

// Série d'un joueur d'avant le suivi de la série (`sr` absent, mute
// `joueur`) : jours de capture d'affilée jusqu'à sa dernière capture, lus
// dans les joueurs du jour (40 jours de rétention). Écrite à sa prochaine action.
async function reconstituerSerie(espace, discordId, joueur) {
  let serie = 1;
  for (let d = joueur.j - 1; d >= 1; d--) {
    if (!Number(await getRedis().sismember(cle.joueursDuJour(espace, d), String(discordId)))) break;
    serie++;
  }
  joueur.sr = serie;
  joueur.sm = Math.max(joueur.sm ?? 0, serie);
}

// Collection perdue (expirée faute de jouer) : à appeler seulement quand la
// clé du joueur est absente ; il était inscrit, ou déjà repéré comme perdu
export async function estPerdu(espace, discordId) {
  const [inscrit, perdu] = await Promise.all([
    getRedis().sismember(cle.inscrits(espace), discordId),
    getRedis().sismember(cle.perdus(espace), discordId),
  ]);
  return Boolean(Number(inscrit)) || Boolean(Number(perdu));
}

// `garderExpiration` : écriture qui n'est pas une action du joueur (échange
// subi, notification lue) : l'inactivité court toujours
async function ecrireJoueur(espace, discordId, joueur, config, { garderExpiration = false } = {}) {
  const options = garderExpiration ? { keepTtl: true } : { ex: config.inactivite_jours * 24 * 3600 };
  await getRedis().set(cle.joueur(espace, discordId), toJson(joueur), options);
  await getRedis().sadd(cle.inscrits(espace), discordId);
  await getRedis().srem(cle.perdus(espace), discordId);
}

// Tous les joueurs actifs : [{ discordId, joueur }]. Les clés expirées
// (collection perdue) sortent des inscrits et passent dans les perdus.
export async function lireJoueursActifs(espace) {
  const ids = await getRedis().smembers(cle.inscrits(espace));
  if (!ids.length) return [];
  const bruts = await getRedis().mget(...ids.map((id) => cle.joueur(espace, id)));
  const actifs = [];
  const expires = [];
  ids.forEach((id, i) => {
    const joueur = fromJson(bruts[i]);
    if (joueur) actifs.push({ discordId: id, joueur });
    else expires.push(id);
  });
  if (expires.length) {
    await getRedis().srem(cle.inscrits(espace), ...expires);
    await getRedis().sadd(cle.perdus(espace), ...expires);
  }
  return actifs;
}

// Inactivité de chaque joueur d'après le TTL de sa clé : { depuis, reste }
// en jours (dernière action, perte de la collection) ; null sans TTL lisible
export async function lireInactivites(espace, ids, config) {
  const ttls = await Promise.all(ids.map((id) => getRedis().ttl(cle.joueur(espace, id))));
  return ttls.map((ttl) => {
    const reste = Number(ttl);
    if (!(reste >= 0)) return null;
    return { depuis: config.inactivite_jours - reste / 86400, reste: reste / 86400 };
  });
}

// ── Galerie des skins ─────────────────────────────────────────────

// Inscrit les skins gagnés dont personne n'est encore le détenteur (HSETNX :
// le premier garde son nom pour toujours). Renvoie ceux qui entrent dans la
// galerie : [{ id, skin }]. `at` : null pour un skin repris d'une collection
// (date d'obtention inconnue).
export async function noterGalerie(espace, discordId, username, skins, at = new Date().toISOString()) {
  const entres = [];
  for (const { id, skin } of skins ?? []) {
    const valeur = toJson({ discordId: String(discordId), username: username || "Collectionneur", at });
    if (Number(await getRedis().hsetnx(cle.galerie(espace), champGalerie(skin, id), valeur))) entres.push({ id, skin });
  }
  return entres;
}

// Efface la galerie (tests, `pokedex:reset -- --galerie`) : jamais fait par
// resetPokedex(), elle survit aux manches
export async function effacerGalerie(espace) {
  await getRedis().del(cle.galerie(espace));
}

// Galerie : [{ skin, id, discordId, username, at }], sans ordre
export async function lireGalerie(espace) {
  const brut = (await getRedis().hgetall(cle.galerie(espace))) ?? [];
  const paires = Array.isArray(brut) ? Array.from({ length: brut.length / 2 }, (_, i) => [brut[2 * i], brut[2 * i + 1]]) : Object.entries(brut);
  return paires
    .map(([champ, valeur]) => {
      const cleSkin = lireChampGalerie(champ);
      const detenteur = typeof valeur === "string" ? fromJson(valeur) : valeur;
      return cleSkin && detenteur ? { ...cleSkin, ...detenteur } : null;
    })
    .filter(Boolean);
}

// Reprise des skins déjà présents dans les collections actives (mise en
// place de la galerie) : chaque skin libre va à un de ses détenteurs, sans
// date. `conflits` : skins détenus par plusieurs joueurs (ordre d'obtention
// inconnu, le premier lu l'emporte) ; `dryRun` n'écrit rien.
export async function reprendreGalerie(espace, { dryRun = false } = {}) {
  const existants = new Set((await lireGalerie(espace)).map((e) => champGalerie(e.skin, e.id)));
  const parChamp = new Map();
  for (const { discordId, joueur } of await lireJoueursActifs(espace)) {
    for (const [id, skin] of Object.entries(joueur.s ?? {})) {
      if (!INFO_SKIN[skin]) continue;
      const champ = champGalerie(skin, Number(id));
      if (existants.has(champ)) continue;
      if (!parChamp.has(champ)) parChamp.set(champ, []);
      parChamp.get(champ).push({ discordId, username: joueur.n, id: Number(id), skin });
    }
  }
  const ajoutes = [];
  const conflits = [];
  for (const [champ, detenteurs] of parChamp) {
    const [premier] = detenteurs;
    if (detenteurs.length > 1) conflits.push({ champ, detenteurs: detenteurs.map((d) => d.username) });
    if (!dryRun) await noterGalerie(espace, premier.discordId, premier.username, [premier], null);
    ajoutes.push({ ...premier });
  }
  return { ajoutes, conflits };
}

// ── Compteur du message public ────────────────────────────────────

export async function compteurJour(espace, jour) {
  return Number(await getRedis().scard(cle.joueursDuJour(espace, jour))) || 0;
}

// Joueurs ayant capturé ce jour-là (récap hebdomadaire du salon général)
export async function lireJoueursDuJour(espace, jour) {
  return ((await getRedis().smembers(cle.joueursDuJour(espace, jour))) ?? []).map(String);
}

// Nouveaux légendaires et skins gagnés du jour (événements du récap, toutes sources)
export async function trouvaillesDuJour(espace, jour) {
  const evenements = await lireEvenements(espace, jour);
  const compter = (type) => evenements.filter((e) => e.type === type).length;
  return { legendaires: compter("legendaire"), skins: compter("skin") };
}

// Texte affiché dans le pied (null si jamais noté)
export async function lireCompteurAffiche(espace, jour) {
  const v = await getRedis().get(cle.compteurAffiche(espace, jour));
  return v === null || v === undefined ? null : String(v);
}

export async function noterCompteurAffiche(espace, jour, texte) {
  await getRedis().set(cle.compteurAffiche(espace, jour), texte, { ex: TTL_JOUR_SECONDES });
}

// true au plus une fois toutes les MAJ_COMPTEUR_SECONDES par jour (SET NX EX)
export async function reserverMajCompteur(espace, jour) {
  return Boolean(await getRedis().set(cle.majCompteur(espace, jour), "1", { nx: true, ex: MAJ_COMPTEUR_SECONDES }));
}

// ── Classement des jours clos ─────────────────────────────────────

// Classement complet à la clôture du jour `jour` (publication du jour
// suivant, avant toute capture) : { jour, at, classement: [{ discordId,
// username, total, legendaires, titre: { emoji, nom }, favori }] }
export async function enregistrerClassement(espace, jour, ranking, now = new Date()) {
  const classement = ranking.map(({ discordId, username, total, legendaires, titre, favori }) => ({
    discordId: String(discordId),
    username,
    total,
    legendaires,
    titre: titre ? { emoji: titre.emoji, nom: titre.nom } : null,
    favori: favori ?? null,
  }));
  await getRedis().set(cle.classement(espace, jour), toJson({ jour, at: now.toISOString(), classement }), { ex: TTL_JOUR_SECONDES });
}

// Classement figé d'un jour clos, null s'il n'a pas été enregistré (ou a expiré)
export async function lireClassement(espace, jour) {
  return fromJson(await getRedis().get(cle.classement(espace, jour)));
}

// ── Événements du récap public ────────────────────────────────────

// [{ type: "legendaire" | "palier" | "presque", discordId, username, id?, valeur? }]
export async function lireEvenements(espace, jour) {
  return (await getRedis().smembers(cle.evenements(espace, jour))).map(fromJson).filter(Boolean);
}

async function ajouterEvenements(espace, jour, evenements) {
  if (!evenements.length) return;
  await getRedis().sadd(cle.evenements(espace, jour), ...evenements.map(toJson));
  await getRedis().expire(cle.evenements(espace, jour), TTL_JOUR_SECONDES);
}

// ── Actions ───────────────────────────────────────────────────────

// Applique `faire(joueur)` sous verrou (SET NX, 10 s) : `faire` mute le
// joueur et renvoie { statut, nouveaux?, skins?, … } ; seul le statut "ok" écrit.
// Ajoute Mew et réserve la victoire (SET NX, un seul gagnant) quand la
// collection est complète. Renvoie { statut, joueur, avant, apres,
// moments, victoire, perdu, … } ; statut "occupe" si une action est en cours.
async function agir(espace, discordId, username, jour, faire) {
  const { config, index } = await loadPokedex();
  const verrou = await getRedis().set(cle.verrou(espace, discordId), "1", { nx: true, ex: 10 });
  if (!verrou) return { statut: "occupe" };
  try {
    const existant = await readJoueur(espace, discordId);
    const perdu = !existant && (await estPerdu(espace, discordId));
    const joueur = existant ?? nouveauJoueur(username);
    const avant = bilan(joueur, index);
    const res = await faire(joueur, { config, index });
    if (res.statut !== "ok") return { ...res, joueur, avant, apres: avant, perdu };
    // Chaque skin gagné met de côté un cadeau (`cadeau_skin`), ouvert au panneau
    noterCadeauxSkin(joueur, res.skins ?? [], config);
    const apres = bilan(joueur, index);
    const moments = momentsForts(avant, apres, res.nouveaux ?? [], joueur, index, res.skins ?? []);
    let victoire = false;
    if (apres.complet && !possede(joueur, ID_SPECIAL) && (await getRedis().set(cle.gagnant(espace), discordId, { nx: true }))) {
      ajouter(joueur, ID_SPECIAL);
      victoire = true;
    }
    if (username) joueur.n = username;
    await ecrireJoueur(espace, discordId, joueur, config);
    // Galerie : le skin y entre si personne ne l'a encore eu (sans annonce)
    await noterGalerie(espace, discordId, joueur.n, res.skins ?? []);
    await ajouterEvenements(
      espace,
      jour,
      moments.evenements.map((e) => ({ ...e, discordId, username: joueur.n })),
    );
    return { ...res, joueur, avant, apres: bilan(joueur, index), moments, victoire, perdu };
  } finally {
    await getRedis().del(cle.verrou(espace, discordId));
  }
}

// Capture du jour : { statut: "ok" | "deja", prises: [{ id, nouveau, skin? }], skins, serie }.
// `collectif` : captures en plus du jour pour tous (`capturesEnPlus(state)` :
// bonus collectif et début de partie).
// Un tirage de skin par carte capturée (`skin` : skin gagné par cette carte).
// `serie` : { id, skin? } du Pokémon offert au palier de série (`recompenseSerie()`),
// avec son tirage de skin comme à la Chance ; null hors palier.
export async function actionCapturer(espace, discordId, username, jour, rng = Math.random, collectif = 0) {
  const r = await agir(espace, discordId, username, jour, (joueur, { config, index }) => {
    const prises = capturer(joueur, jour, index, config, rng, collectif);
    if (!prises) return { statut: "deja" };
    const idSerie = recompenseSerie(joueur, jour, index, config, rng);
    const serie = idSerie === null ? null : { id: idSerie };
    const skins = [];
    const configSkins = configSkinsDuJour(jour, config);
    for (const p of serie ? [...prises, serie] : prises) {
      const [gagne] = tirerSkins(joueur, [p.id], configSkins, rng);
      if (gagne) {
        p.skin = gagne.skin;
        skins.push(gagne);
      }
    }
    const nouveaux = prises.filter((p) => p.nouveau).map((p) => p.id);
    return { statut: "ok", prises, nouveaux: serie ? [...nouveaux, serie.id] : nouveaux, skins, serie };
  });
  if (r.statut === "ok") {
    await getRedis().sadd(cle.joueursDuJour(espace, jour), discordId);
    await getRedis().expire(cle.joueursDuJour(espace, jour), TTL_JOUR_SECONDES);
  }
  return r;
}

// Chance du jour : { statut: "ok" | "deja", gagne, id, skins } (tirage de
// skin sur le Pokémon gagné)
export function actionChance(espace, discordId, username, jour, rng = Math.random) {
  return agir(espace, discordId, username, jour, (joueur, { config, index }) => {
    const res = tenterChance(joueur, jour, index, config, rng);
    if (res.statut !== "ok") return res;
    const skins = res.gagne ? tirerSkins(joueur, [res.id], configSkinsDuJour(jour, config), rng) : [];
    return { ...res, nouveaux: res.gagne ? [res.id] : [], skins };
  });
}

// Cadeau de Noël (`date` : date du jour de partie, `dateDuJour()`) :
// { statut: "ok" | "indisponible" | "deja", ids } (pas de tirage de skin)
export function actionCadeau(espace, discordId, username, jour, date, rng = Math.random) {
  return agir(espace, discordId, username, jour, (joueur, { config, index }) => {
    const res = ouvrirCadeau(joueur, date, index, config, rng);
    return res.statut === "ok" ? { ...res, nouveaux: res.ids } : res;
  });
}

// Bonus du tirage au sort, reçu par l'élu du jour à l'ouverture de son
// panneau : { statut: "ok" | "deja", id, nouveau, skins } (tirage de skin
// comme à la Chance). L'élu est vérifié par l'appelant (`tirageDisponible()`).
export function actionTirage(espace, discordId, username, jour, rng = Math.random) {
  return agir(espace, discordId, username, jour, (joueur, { config, index }) => {
    if (joueur.tb === jour) return { statut: "deja" };
    const res = recompenseTirage(joueur, jour, index, config, rng);
    const skins = tirerSkins(joueur, [res.id], configSkinsDuJour(jour, config), rng);
    return { statut: "ok", ...res, nouveaux: res.nouveau ? [res.id] : [], skins };
  });
}

// Cadeau de skin (le premier en attente) : { statut: "ok" | "aucun", id, skin,
// prises: [{ id, nouveau }] } (pas de tirage de skin)
export function actionCadeauSkin(espace, discordId, username, jour, rng = Math.random) {
  return agir(espace, discordId, username, jour, (joueur, { config, index }) => {
    const res = ouvrirCadeauSkin(joueur, jour, index, config, rng);
    return res.statut === "ok" ? { ...res, nouveaux: res.prises.filter((p) => p.nouveau).map((p) => p.id) } : res;
  });
}

// Favori (`/pokemon vitrine favori:`) : { statut: "ok" | "absent", id } ; "absent"
// si le joueur ne possède pas ce Pokémon
export function actionFavori(espace, discordId, username, jour, id) {
  return agir(espace, discordId, username, jour, (joueur) => {
    if (!possede(joueur, id)) return { statut: "absent", id };
    joueur.f = id;
    return { statut: "ok", id };
  });
}

// Transformer : { statut: "ok" | "interdit" | "pas_assez", donnes, id, nouveau }
export function actionTransformer(espace, discordId, username, jour, rarete, rng = Math.random) {
  return agir(espace, discordId, username, jour, (joueur, { config, index }) => {
    const res = transformer(joueur, index, rarete, config, rng);
    return res.statut === "ok" ? { ...res, nouveaux: res.nouveau ? [res.id] : [] } : res;
  });
}

// Échange au marché du jour : { statut: "ok" | "deja" | "absent" | "possede" | "pas_de_double", donne, id }
export function actionEchanger(espace, discordId, username, jour, marche, id) {
  return agir(espace, discordId, username, jour, (joueur, { index }) => {
    const res = echanger(joueur, jour, index, marche, id);
    return res.statut === "ok" ? { ...res, nouveaux: [id] } : res;
  });
}

// Offres d'échange du jour pour un joueur (Marché à partir du jour
// `echanges.premier`) : [{ id, de }] (`offresEchange()`)
export async function lireOffresEchange(espace, discordId, joueur, state) {
  const { config, index } = await loadPokedex();
  const autres = (await lireJoueursActifs(espace)).filter((a) => a.discordId !== String(discordId));
  return offresEchange(joueur, autres, index, state.marche ?? [], config, state.jour);
}

// Échange avec un autre joueur : `id` est pris à `prefere` (joueur choisi au
// menu) s'il le propose encore, sinon à un autre joueur qui le propose.
// L'autre reçoit un double qui lui manque, une notification affichée sur son
// panneau jusqu'à la fin du jour et garde son expiration (un échange subi
// n'est pas une action).
// { statut: "ok" | "deja" | "possede" | "indisponible" | "occupe", donne, id,
//   partenaire: { discordId, username }, victoirePartenaire: joueur | null }
export function actionEchangerJoueur(espace, discordId, username, jour, id, prefere = null) {
  return agir(espace, discordId, username, jour, async (joueur, { config, index }) => {
    if (!echangesActifs(jour, config)) return { statut: "indisponible" };
    if (joueur.m === jour) return { statut: "deja" };
    if (possede(joueur, id)) return { statut: "possede" };
    const candidats = (await lireJoueursActifs(espace))
      .filter((a) => a.discordId !== String(discordId) && echangeSubiDisponible(a.joueur, jour) && exemplaires(a.joueur, id) > 1)
      .filter((a) => doublePour(joueur, a.joueur, index, index.rarete(id)) !== null)
      .sort((a, b) => Number(b.discordId === String(prefere)) - Number(a.discordId === String(prefere)));
    for (const { discordId: autreId } of candidats) {
      const res = await echangerSousVerrou(espace, joueur, username, autreId, jour, id, { config, index });
      if (res) return res;
    }
    return { statut: "indisponible" };
  });
}

// Échange avec `autreId` sous son verrou (null si verrouillé ou plus
// possible). Mute `joueur` ; écrit l'autre joueur, ses moments forts (récap)
// et sa victoire éventuelle.
async function echangerSousVerrou(espace, joueur, username, autreId, jour, id, { config, index }) {
  const verrou = await getRedis().set(cle.verrou(espace, autreId), "1", { nx: true, ex: 10 });
  if (!verrou) return null;
  try {
    const autre = await readJoueur(espace, autreId);
    if (!autre) return null;
    const avantAutre = bilan(autre, index);
    const res = echangerAvecJoueur(joueur, autre, jour, index, id);
    if (res.statut !== "ok") return null;
    const apresAutre = bilan(autre, index);
    const moments = momentsForts(avantAutre, apresAutre, [res.donne], autre, index);
    let victoirePartenaire = null;
    if (apresAutre.complet && !possede(autre, ID_SPECIAL) && (await getRedis().set(cle.gagnant(espace), autreId, { nx: true }))) {
      ajouter(autre, ID_SPECIAL);
      victoirePartenaire = autre;
    }
    autre.e = [...(autre.e ?? []), { n: username || joueur.n, d: id, r: res.donne, j: jour }].slice(-5);
    await ecrireJoueur(espace, autreId, autre, config, { garderExpiration: true });
    await ajouterEvenements(espace, jour, [
      ...moments.evenements.map((e) => ({ ...e, discordId: autreId, username: autre.n })),
      { type: "echange", discordId: "", username: username || joueur.n, avec: autre.n, id, donne: res.donne },
    ]);
    return { ...res, nouveaux: [id], partenaire: { discordId: autreId, username: autre.n }, victoirePartenaire };
  } finally {
    await getRedis().del(cle.verrou(espace, autreId));
  }
}

// Échanges subis d'un jour passé (ceux du jour restent affichés jusqu'à la
// fin du jour)
export const echangesPasses = (joueur, jour) => (joueur?.e ?? []).filter((e) => e.j !== jour);

// Efface les échanges subis des jours passés (sans toucher à l'expiration) ;
// sans effet si une action est en cours (ils seront réaffichés)
export async function effacerEchangesVus(espace, discordId, jour) {
  const { config } = await loadPokedex();
  const verrou = await getRedis().set(cle.verrou(espace, discordId), "1", { nx: true, ex: 10 });
  if (!verrou) return false;
  try {
    const joueur = await readJoueur(espace, discordId);
    if (!echangesPasses(joueur, jour).length) return false;
    const restants = joueur.e.filter((e) => e.j === jour);
    if (restants.length) joueur.e = restants;
    else delete joueur.e;
    await ecrireJoueur(espace, discordId, joueur, config, { garderExpiration: true });
    return true;
  } finally {
    await getRedis().del(cle.verrou(espace, discordId));
  }
}

// ── PNJ (salon de test uniquement) ────────────────────────────────

export const PNJ = ["Josette", "Gérard", "Ginette", "Jean-Mi", "Bernadette"];
export const estPnj = (discordId) => String(discordId).startsWith("pnj-");

// Chaque PNJ capture, tente sa Chance, ouvre le cadeau de Noël (`date` : date
// du jour de partie) et ses cadeaux de skin, transforme tant qu'il garde un double par rareté,
// puis prend au marché le Pokémon le plus rare qui lui manque (à partir du
// jour `echanges.premier` : la première offre d'échange). Jamais sur
// le salon public. Renvoie les résultats qui ont fini la partie.
// `elu` : élu du tirage au sort du jour ; s'il s'agit d'un PNJ, il reçoit
// son bonus.
export async function jouerPnj(espace, jour, marche, rng = Math.random, collectif = 0, date = null, elu = null) {
  if (espace !== "test") return [];
  const { config, index } = await loadPokedex();
  const victoires = [];
  for (const [i, nom] of PNJ.entries()) {
    const id = `pnj-${i + 1}`;
    const resultats = [await actionCapturer(espace, id, nom, jour, rng, collectif), await actionChance(espace, id, nom, jour, rng)];
    if (elu === id) resultats.push(await actionTirage(espace, id, nom, jour, rng));
    const avantCadeau = await readJoueur(espace, id);
    if (avantCadeau && cadeauDisponible(avantCadeau, date, config)) resultats.push(await actionCadeau(espace, id, nom, jour, date, rng));
    for (let garde = 0; garde < 10 && cadeauSkinEnAttente(await readJoueur(espace, id)); garde++) resultats.push(await actionCadeauSkin(espace, id, nom, jour, rng));
    for (const rarete of TRANSFORMABLES) {
      for (let garde = 0; garde < 50; garde++) {
        const joueur = await readJoueur(espace, id);
        if (!joueur || doubles(joueur, index, rarete) < config.transformer_cout + 1) break;
        resultats.push(await actionTransformer(espace, id, nom, jour, rarete, rng));
      }
    }
    const joueur = await readJoueur(espace, id);
    if (joueur && echangesActifs(jour, config)) {
      // Échanges : la première offre (la plus rare, joueurs d'abord)
      const [offre] = await lireOffresEchange(espace, id, joueur, { jour, marche });
      if (offre?.de) resultats.push(await actionEchangerJoueur(espace, id, nom, jour, offre.id, offre.de));
      else if (offre) resultats.push(await actionEchanger(espace, id, nom, jour, marche, offre.id));
    } else {
      const choix = joueur ? echangeables(joueur, index, marche).sort((a, b) => RARETES.indexOf(index.rarete(b)) - RARETES.indexOf(index.rarete(a)))[0] : null;
      if (choix) resultats.push(await actionEchanger(espace, id, nom, jour, marche, choix));
    }
    victoires.push(...resultats.filter((r) => r.victoire).map((r) => ({ ...r, discordId: id })));
    victoires.push(...resultats.filter((r) => r.victoirePartenaire).map((r) => ({ joueur: r.victoirePartenaire, discordId: r.partenaire.discordId })));
  }
  return victoires;
}

// ── Remise à zéro ─────────────────────────────────────────────────

export async function resetPokedex(espace) {
  const p = prefixe(espace);
  await getRedis().del(cle.state(espace), cle.inscrits(espace), cle.perdus(espace), cle.gagnant(espace));
  await scanDelete(`${p}:joueur:*`);
  await scanDelete(`${p}:joueurs:*`);
  await scanDelete(`${p}:evenements:*`);
  await scanDelete(`${p}:classement:*`);
  await scanDelete(`${p}:verrou:*`);
  await scanDelete(`${p}:maj_compteur:*`);
}
