// ============================================================
// friseDuel.js — Frise (`/frise`) : un joueur contre Kévina
// (plateau public + vue éphémère du joueur) ou contre un autre joueur
// (`/frise adversaire:1v1`, message public + vue éphémère par joueur). Règles pures
// dans friseRules.js.
//
// Stockage : Upstash Redis. Contre Kévina : une clé par joueur
// (`friseduel:<discordId>`), plusieurs parties en même temps possibles.
// 1v1 : une seule partie à la fois (`friseduel:pvp`).
// Chaque écriture relance l'expiration : sans action pendant
// `INACTIVITE_SECONDES`, la partie disparaît. Seules les séries de
// victoires (et leurs records) sont conservées, une par mode.
//
// ⚠️ Toute modification de règle doit suivre jeux/docs/duels.md (section
// Frise), source de vérité.
//
// ⚠️ automaticDeserialization désactivée volontairement (IDs Discord
// corrompus sinon, voir jeux/docs/mini-jeux.md) : JSON sérialisé/désérialisé nous-mêmes.
// ============================================================

import { noterDuelJoue, noterVictoireDuel } from "./passeport.js";
import { recordDuMois, seasonIdForDate, serieDuMois } from "./saison.js";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { Redis } from "@upstash/redis";
import { adversaire, creerDuel } from "./friseRules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_JSON_PATH = path.resolve(__dirname, "..", "data", "frise", "duel.json");
const CARTES_JSON_PATH = path.resolve(__dirname, "..", "data", "frise", "cartes.json");

export const INACTIVITE_SECONDES = 3600;

const cleDuel = (discordId) => `friseduel:${discordId}`;
const cleVerrou = (discordId) => `friseduel:lock:${discordId}`;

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

function fromJson(raw) {
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

let _configCache = null;

// Options de creerDuel() tirées de la config.
const optionsPartie = (config, commence, rng = Math.random) => ({
  commence,
  tailleMain: config.taille_main,
  ecartMin: config.ecart_min_annees,
  rng,
});

export async function loadDuelConfig() {
  if (_configCache) return _configCache;
  // Config et cartes (`config.cartes`) lues ensemble
  const [config, cartes] = await Promise.all([CONFIG_JSON_PATH, CARTES_JSON_PATH].map(async (f) => JSON.parse(await fs.readFile(f, "utf8"))));
  _configCache = { ...config, cartes };
  return _configCache;
}

export async function readDuel(discordId) {
  return fromJson(await getRedis().get(cleDuel(discordId)));
}

async function writeDuel(discordId, duel) {
  await getRedis().set(cleDuel(discordId), JSON.stringify(duel), { ex: INACTIVITE_SECONDES });
}

export async function supprimerDuel(discordId) {
  await getRedis().del(cleDuel(discordId));
}

// Verrou par joueur (double clic, clics rapprochés).
async function withLock(discordId, fn) {
  for (let essai = 0; essai < 40; essai++) {
    if (await getRedis().set(cleVerrou(discordId), "1", { nx: true, px: 10_000 })) {
      try {
        return await fn();
      } finally {
        await getRedis().del(cleVerrou(discordId));
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Verrou de Frise indisponible");
}

// Nouvelle partie contre Kévina (remplace une éventuelle partie en cours) :
// le joueur commence toujours. `ancien` : partie remplacée (ou null), pour
// retirer son plateau public du salon.
export async function nouveauDuel(discordId) {
  const config = await loadDuelConfig();
  return withLock(discordId, async () => {
    const ancien = await readDuel(discordId);
    const s = await lireSerie("bot", discordId);
    // Partie précédente abandonnée ou remplacée : comptée comme une défaite
    await ecrireSerie("bot", discordId, { ...s, serie: s.enCours ? 0 : s.serie, enCours: true });
    const duel = creerDuel(config.cartes, optionsPartie(config, "joueur"));
    duel.tourDepuis = Date.now();
    await writeDuel(discordId, duel);
    return { duel, ancien };
  });
}

// Délai d'un coup contre Kévina dépassé (`delai_tour_minutes` depuis
// `tourDepuis`, début du tour du joueur) : il perd (`duel.delai`).
export function verifierDelaiSolo(duel, config, now = Date.now()) {
  if (duel.termine || !duel.tourDepuis || now - duel.tourDepuis <= config.delai_tour_minutes * 60_000) return false;
  Object.assign(duel, { termine: true, gagnant: "bot", delai: true });
  return true;
}

// Action du joueur sous verrou : `fn(duel)` modifie le duel (fonctions de
// friseRules.js) et renvoie un résultat. En fin de partie, la série est
// mise à jour et jointe au duel (`duel.series`). `nom` : pseudo du record.
// Le délai est vérifié avant (`resultat` vaut alors { delai: true } sans
// appeler fn) ; un coup joué (`resultat.coup`) relance le chrono, décalé de
// `resultat.decalageMs` (réflexion de Kévina affichée).
// Renvoie { duel, resultat } ou { duel: null } sans partie en cours.
export async function agirDuel(discordId, fn, { nom = null, now = new Date() } = {}) {
  const config = await loadDuelConfig();
  return withLock(discordId, async () => {
    const duel = await readDuel(discordId);
    if (!duel) return { duel: null };
    const finiAvant = duel.termine;
    let resultat;
    if (verifierDelaiSolo(duel, config)) resultat = { delai: true };
    else {
      resultat = (await fn(duel)) || {};
      if (resultat.coup) duel.tourDepuis = Date.now() + (resultat.decalageMs ?? 0);
    }
    if (!finiAvant && duel.termine) duel.series = await finSerieSolo(discordId, nom, duel.gagnant, now);
    await writeDuel(discordId, duel);
    return { duel, resultat };
  });
}

// ── Séries de victoires ───────────────────────────────────────────────────
// Une série par joueur et par mode (contre Kévina, 1v1) : +1 par victoire,
// remise à 0 par une défaite, intacte sur un match nul. Contre Kévina, une
// partie abandonnée ou remplacée compte comme une défaite (`enCours` encore
// vrai au lancement suivant). Record de chaque mode : plus longue série,
// remis à zéro chaque mois (`recordDuMois()`).

const CLE_SERIES = { bot: "friseduel:series:bot", pvp: "friseduel:series:pvp" };
const CLE_RECORDS = "friseduel:records";

// Pure : série après une partie (issue "victoire" | "defaite" | "nul").
export function serieApres(serie, issue) {
  if (issue === "victoire") return serie + 1;
  return issue === "defaite" ? 0 : serie;
}

// Pure : strictement plus longue que le record (une égalité ne détrône pas
// le détenteur), jamais une série nulle.
export function isNewRecord(actuel, serie) {
  return serie > 0 && (!actuel || serie > actuel.serie);
}

const issueDe = (gagnant, siege) => (gagnant === "nul" ? "nul" : gagnant === siege ? "victoire" : "defaite");

// Avec `now` (fin de partie) : série remise à zéro si elle date d'un mois
// passé. Sans `now` (lancement) : série brute, `mois` conservé.
async function lireSerie(mode, discordId, now = null) {
  const s = fromJson(await getRedis().hget(CLE_SERIES[mode], discordId)) ?? { serie: 0 };
  return now ? serieDuMois(s, now) : s;
}

async function ecrireSerie(mode, discordId, serie) {
  await getRedis().hset(CLE_SERIES[mode], { [discordId]: JSON.stringify(serie) });
}

// Record du mois en cours (null s'il date d'un mois passé).
export async function lireRecord(mode, now = new Date()) {
  return recordDuMois(fromJson(await getRedis().hget(CLE_RECORDS, mode)), now);
}

// Renvoie le record du mode à jour (nouveau ou inchangé), null sans record.
async function majRecord(mode, discordId, username, serie, now) {
  return withLock(`record:${mode}`, async () => {
    const actuel = await lireRecord(mode, now);
    if (!isNewRecord(actuel, serie)) return actuel;
    const record = { discordId, username: username || null, serie, at: now.toISOString() };
    await getRedis().hset(CLE_RECORDS, { [mode]: JSON.stringify(record) });
    return record;
  });
}

// Fin d'une partie contre Kévina : { avant, serie, record }.
async function finSerieSolo(discordId, nom, gagnant, now) {
  if (gagnant === "joueur") await noterVictoireDuel(discordId, "frise", "bot", now);
  await noterDuelJoue([discordId], now, "frise");
  const { serie: avant } = await lireSerie("bot", discordId, now);
  const serie = serieApres(avant, issueDe(gagnant, "joueur"));
  await ecrireSerie("bot", discordId, { serie, enCours: false, mois: seasonIdForDate(now) });
  return { avant, serie, record: await majRecord("bot", discordId, nom, serie, now) };
}

// Fin d'une partie 1v1 : { joueur: { avant, serie }, bot: { … }, record }
// (sièges du moteur).
async function finSeriesPvp(partie, now) {
  const vainqueur = partie.duel.gagnant;
  if (vainqueur !== "nul") await noterVictoireDuel(partie.sieges[vainqueur], "frise", "pvp", now);
  await noterDuelJoue(Object.values(partie.sieges), now, "frise");
  const series = {};
  for (const [siege, id] of Object.entries(partie.sieges)) {
    const { serie: avant } = await lireSerie("pvp", id, now);
    const serie = serieApres(avant, issueDe(partie.duel.gagnant, siege));
    await ecrireSerie("pvp", id, { serie, mois: seasonIdForDate(now) });
    series[siege] = { avant, serie };
  }
  const g = partie.duel.gagnant;
  series.record =
    g === "nul"
      ? await lireRecord("pvp", now)
      : await majRecord("pvp", partie.sieges[g], partie.noms[partie.sieges[g]], series[g].serie, now);
  return series;
}

// ── 1v1 (`/frise adversaire:1v1`) ─────────────────────────────────────────
// Partie : { statut: "lobby" | "enCours" | "fini", channelId, messageId,
// lanceur, noms: { discordId: pseudo }, sieges: { joueur, bot } (siège du
// moteur → discordId ; "joueur" commence), duel, webhooks: { discordId:
// { url, at } } (vue éphémère de chaque joueur, rééditée après chaque coup
// adverse), dernierCoupAt, raisonFin: "jeu" (main vidée) | "delai" | "abandon",
// series (en fin de partie, voir finSeriesPvp()) }.

const CLE_PVP = "friseduel:pvp";
const VERROU_PVP = "pvp";

export async function readPvp() {
  return fromJson(await getRedis().get(CLE_PVP));
}

async function writePvp(partie) {
  await getRedis().set(CLE_PVP, JSON.stringify(partie), { ex: INACTIVITE_SECONDES });
}

// Siège d'un joueur dans la partie (null s'il n'y joue pas).
export function siegeDe(partie, discordId) {
  if (!partie?.sieges) return null;
  return Object.keys(partie.sieges).find((s) => partie.sieges[s] === discordId) ?? null;
}

// Délai dépassé par le joueur actif : il perd. Vérifié paresseusement à
// chaque interaction (pas de cron).
export function verifierDelai(partie, config, now = Date.now()) {
  if (partie.statut !== "enCours" || partie.duel.termine) return false;
  if (now - partie.dernierCoupAt <= config.delai_tour_minutes * 60_000) return false;
  partie.duel.termine = true;
  partie.duel.gagnant = adversaire(partie.duel.actif);
  partie.raisonFin = "delai";
  return true;
}

// Ouvre une partie (lobby) ; refusée si une autre est en cours. Un lobby
// sans adversaire depuis `delai_tour_minutes` (ou relancé par son lanceur)
// et une partie au délai dépassé sont remplacés : `ancienne` est renvoyée
// pour supprimer son message public.
export async function ouvrirPvp({ channelId, lanceur, nom }) {
  const config = await loadDuelConfig();
  return withLock(VERROU_PVP, async () => {
    const enCours = await readPvp();
    const lobbyLibre =
      enCours?.statut === "lobby" &&
      (enCours.lanceur === lanceur || Date.now() - enCours.dernierCoupAt > config.delai_tour_minutes * 60_000);
    if (enCours && enCours.statut !== "fini" && !lobbyLibre && !verifierDelai(enCours, config)) {
      return { dejaEnCours: enCours };
    }
    const ancienne = enCours && enCours.statut !== "fini" ? enCours : null;
    // Partie remplacée au délai dépassé : séries mises à jour (sans message)
    if (ancienne?.statut === "enCours" && ancienne.duel?.termine) await finSeriesPvp(ancienne, new Date());
    const partie = {
      statut: "lobby",
      channelId,
      messageId: null,
      lanceur,
      noms: { [lanceur]: nom },
      sieges: null,
      duel: null,
      webhooks: {},
      dernierCoupAt: Date.now(),
      raisonFin: null,
    };
    await writePvp(partie);
    return { partie, ancienne };
  });
}

export async function enregistrerMessagePvp(messageId) {
  return withLock(VERROU_PVP, async () => {
    const partie = await readPvp();
    if (!partie) return;
    partie.messageId = messageId;
    await writePvp(partie);
  });
}

// Action sous verrou : `fn(partie, config)` modifie la partie et renvoie un
// résultat. Le délai du tour est vérifié avant (`resultat` vaut alors
// { delai: true } sans appeler fn). Un coup joué (`resultat.coup`) remet le
// chrono à zéro.
// Renvoie { partie, config, resultat } ou { partie: null }.
export async function agirPvp(fn) {
  const config = await loadDuelConfig();
  return withLock(VERROU_PVP, async () => {
    const partie = await readPvp();
    if (!partie) return { partie: null, config };
    const finiAvant = partie.statut === "fini";
    let resultat;
    if (verifierDelai(partie, config)) resultat = { delai: true };
    else {
      resultat = (await fn(partie, config)) || {};
      if (resultat.coup) partie.dernierCoupAt = Date.now();
    }
    if (partie.statut === "enCours" && partie.duel?.termine) {
      partie.statut = "fini";
      partie.raisonFin ??= "jeu";
    }
    resultat.vientDeFinir = !finiAvant && partie.statut === "fini";
    if (resultat.vientDeFinir) partie.series = await finSeriesPvp(partie, new Date());
    await writePvp(partie);
    return { partie, config, resultat };
  });
}

// Le second joueur prend place : sièges tirés au sort, la partie commence.
export function rejoindrePvp(partie, discordId, nom, config, { rng = Math.random } = {}) {
  partie.noms[discordId] = nom;
  const [premier, second] = rng() < 0.5 ? [partie.lanceur, discordId] : [discordId, partie.lanceur];
  partie.sieges = { joueur: premier, bot: second };
  partie.duel = creerDuel(config.cartes, optionsPartie(config, "joueur", rng));
  partie.statut = "enCours";
  partie.dernierCoupAt = Date.now();
}
