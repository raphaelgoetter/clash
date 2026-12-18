// ============================================================
// tresor.js — Carte au trésor (jeu spécial de 7 jours, déduction façon
// Murdoku) : Kévina et 5 pirates ont enterré chacun un coffre sur une île de
// 6 × 6 cases, un par ligne et par colonne. Un indice chaque matin et chaque
// soir, les mêmes pour tous. Chaque joueur place 6 pions (un par coffre) et
// les déplace quand il veut ; à chaque nouvel indice et à la révélation,
// chaque pion bien placé rapporte 1 pièce (bonus_kevina pour Kévina).
// Scores secrets jusqu'à la révélation.
// Règles : jeux/docs/jeux-speciaux.md, section « Carte au trésor ».
//
// Stockage : Upstash Redis, espace de clés `tresor:*`.
// ⚠️ automaticDeserialization désactivée (IDs Discord > MAX_SAFE_INTEGER).
// ============================================================

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { Redis } from "@upstash/redis";
import { noterJeuSpecial } from "./passeport.js";
import { heureCron, heureRondeCron, jourDeJeu } from "./horairesCrons.js";
import { parisParts } from "./meowRules.js";
import { PIRATES, K, NB_PIRATES, estCase, carteIle, ileSuivante } from "./tresorCarte.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_JSON_PATH = path.resolve(__dirname, "..", "data", "tresor", "tresor.json");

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

// HGETALL sans désérialisation : tableau plat [champ1, valeur1, …]
function pairsToObject(flat) {
  const obj = {};
  for (let i = 0; i < flat.length; i += 2) obj[flat[i]] = flat[i + 1];
  return obj;
}
const hgetallRaw = async (key) => pairsToObject((await getRedis().hgetall(key)) || []);
async function hgetallJson(key) {
  const raw = await hgetallRaw(key);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, fromJson(v)]));
}
async function hgetallNombres(key) {
  const raw = await hgetallRaw(key);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v) || 0]));
}

const STATE_KEY = "tresor:state";
const PARTIE_KEY = "tresor:partie";
const PIONS_KEY = "tresor:pions";
const POINTS_KEY = "tresor:points";
const USERNAMES_KEY = "tresor:usernames";
const MAJ_COMPTEUR_KEY = "tresor:maj_compteur";
const DERNIERE_ILE_KEY = "tresor:derniere_ile";
// Longue-vue : `<discordId>` → utilisations, `<discordId>:dernier` → numéro
// du dernier indice vérifié ; réservation atomique par indice (SET NX)
const LONGUEVUE_KEY = "tresor:longuevue";
const longuevueIndiceKey = (partieId, numero, discordId) => `tresor:longuevue:${partieId}:${numero}:${discordId}`;
const MANCHES_KEY = "tresor:manches";
const MANCHE_SEQ_KEY = "tresor:manche_seq";
export const MAJ_COMPTEUR_SECONDES = 30;
// Clés de partie par joueur : expiration de sécurité (une partie dure 8 jours)
const TTL_PARTIE_SECONDES = 30 * 24 * 3600;

// Deux publications par jour : l'indice du matin, puis celui du soir
export const MATIN = "matin";
export const SOIR = "soir";

// ── Config (statique) ─────────────────────────────────────────────

let configCache = null;
export async function loadTresorConfig() {
  if (configCache) return configCache;
  configCache = JSON.parse(await fs.readFile(CONFIG_JSON_PATH, "utf-8"));
  return configCache;
}

export const nombreIndices = (config) => config.duree_jours * 2;

// Numéro de l'indice publié par une phase (1 le Jour 1 au matin, 2 le soir…)
export const numeroIndice = (phase, jour) => (jour - 1) * 2 + (phase === SOIR ? 2 : 1);

// ── État de la partie (muté uniquement au cron) ───────────────────

export async function readState() {
  return fromJson(await getRedis().get(STATE_KEY));
}

export async function writeState(state) {
  await getRedis().set(STATE_KEY, toJson(state));
}

// Garde-fou anti-double-avancée : une annonce publiée depuis moins de 8 h
// n'est pas clôturée (cron en retard après une relance manuelle)
export const MIN_HOURS_BETWEEN_CLOSURES = 8;
export function isTooSoonSinceLastClosure(publishedAt, now = Date.now()) {
  if (!publishedAt) return false;
  return (now - new Date(publishedAt).getTime()) / 3_600_000 < MIN_HOURS_BETWEEN_CLOSURES;
}

// Heures des deux indices en texte, heure de Paris du jour de `now` (crons
// à heure UTC fixe, horairesCrons.js : 8h14 et 18h04 en hiver, une heure de
// plus en été). Pure.
export const horaires = (now = Date.now()) => ({ matin: heureCron("tresor", now, 0), soir: heureCron("tresor", now, 1) });

// Le cron passe deux fois par jour et fait la transition prête : annonce ->
// Jour 1 matin (8 h après l'annonce au moins) ; matin -> soir (à l'heure du
// soir, ou le lendemain si ce passage a manqué) ; soir -> matin suivant ou
// révélation (nouveau jour de jeu, après 8h). Pure.
export function transitionPrete(state, now = Date.now()) {
  if (!state?.publishedAt) return true;
  const nouveauJour = jourDeJeu(state.publishedAt) !== jourDeJeu(now);
  if (state.phase === "annonce") return !isTooSoonSinceLastClosure(state.publishedAt, now);
  if (state.phase === MATIN) return nouveauJour || parisParts(now).h >= heureRondeCron("tresor", now, 1);
  return nouveauJour;
}

// Pions déplaçables à tout moment pendant la partie, sauf après minuit
// (heure de Paris) le dernier soir : de minuit à la révélation, plus rien
// ne bouge. Pure.
export function pionsBloques(state, config, now = Date.now()) {
  if (!state || state.termine || state.phase === "annonce") return true;
  if (state.phase !== SOIR || state.jour < config.duree_jours) return false;
  return !(jourDeJeu(state.publishedAt) === jourDeJeu(now) && parisParts(now).h >= 8);
}

// ── Règles — fonctions pures (testées) ────────────────────────────

const pionsVides = () => Array(NB_PIRATES).fill(null);

// Pions stockés : 6 caractères, case en base 36 ou « - » sans pion (jamais
// une lettre : « x » est la case 33, D6 ; même format que
// l'URL de l'image, encodePions de tresorImage.js). Les obstacles sont
// refusés au placement (placerPion), selon l'île.
export function lirePions(texte) {
  const s = String(texte ?? "");
  if (s.length !== NB_PIRATES) return pionsVides();
  return [...s].map((ch) => {
    const c = ch === "-" ? null : parseInt(ch, 36);
    return estCase(c) ? c : null;
  });
}
export const ecrirePions = (pions) => pions.map((c) => (estCase(c) ? c.toString(36) : "-")).join("");

export const nbPionsPoses = (pions) => pions.filter((c) => c !== null).length;
export const coffresTrouves = (pions, solution) => solution.filter((c, p) => pions[p] === c).length;

// Pièces d'un relevé : 1 par pion bien placé, `bonusKevina` pour Kévina
export function piecesReleve(pions, solution, bonusKevina) {
  return solution.reduce((s, c, p) => s + (pions[p] === c ? (p === K ? bonusKevina : 1) : 0), 0);
}

// Prix de la longue-vue : la première de la partie est offerte
export const coutLonguevue = (utilisations, prix) => prix * Math.max(0, utilisations - 1);

// Classement : pièces décroissantes (prix de la longue-vue déduit, jamais
// sous 0), puis coffres trouvés à la fin
export function buildRanking(points, pionsParJoueur, solution, usernames = {}, couts = {}) {
  const ids = new Set([...Object.keys(points), ...Object.keys(pionsParJoueur)]);
  return [...ids]
    .map((discordId) => ({
      discordId,
      username: usernames[discordId] || null,
      points: Math.max(0, (points[discordId] ?? 0) - (couts[discordId] ?? 0)),
      coffres: solution ? coffresTrouves(lirePions(pionsParJoueur[discordId]), solution) : 0,
    }))
    .sort((a, b) => b.points - a.points || b.coffres - a.coffres);
}

export const memeRang = (a, b) => a.points === b.points && a.coffres === b.coffres;

// ── Partie (solution et indices, secrète jusqu'à la révélation) ───

export async function writePartie(partie) {
  await getRedis().set(PARTIE_KEY, toJson(partie));
}

export async function readPartie() {
  return fromJson(await getRedis().get(PARTIE_KEY));
}

// Île de la partie précédente (jamais remise à zéro) : les îles tournent
// d'une partie à l'autre (ileSuivante, tresorCarte.js)
export async function readDerniereIle() {
  return getRedis().get(DERNIERE_ILE_KEY);
}

export async function writeDerniereIle(ile) {
  await getRedis().set(DERNIERE_ILE_KEY, ile);
}

export const prochaineIle = async () => ileSuivante(await readDerniereIle());

// ── Pions des joueurs ─────────────────────────────────────────────

export async function readPions(discordId) {
  return lirePions(await getRedis().hget(PIONS_KEY, discordId));
}

// Pions de tous les joueurs (cron et statut uniquement, jamais sur un clic)
export const listPions = () => hgetallRaw(PIONS_KEY);

export async function compterChasseurs() {
  return Number(await getRedis().hlen(PIONS_KEY)) || 0;
}

// Place (ou retire, `cell` null) le pion d'un pirate sur l'île `ile`.
// Renvoie { statut, pions, premier } ; statut : "ok", "obstacle" (case où
// l'on ne creuse pas) ou "invalide". `premier` : premier pion du joueur dans
// la partie (compteur public).
export async function placerPion(discordId, pirate, cell, { ile = null, username = null, pnj = false } = {}) {
  if (!Number.isInteger(pirate) || pirate < 0 || pirate >= NB_PIRATES) return { statut: "invalide", pions: await readPions(discordId) };
  if (cell !== null && !carteIle(ile).estCreusable(cell)) {
    return { statut: estCase(cell) ? "obstacle" : "invalide", pions: await readPions(discordId) };
  }
  const brut = await getRedis().hget(PIONS_KEY, discordId);
  const pions = lirePions(brut);
  pions[pirate] = cell;
  const tx = getRedis().pipeline().hset(PIONS_KEY, { [discordId]: ecrirePions(pions) });
  if (username) tx.hset(USERNAMES_KEY, { [discordId]: username });
  await tx.exec();
  if (!pnj) await noterJeuSpecial(discordId, "tresor");
  return { statut: "ok", pions, premier: brut == null };
}

// ── Longue-vue ────────────────────────────────────────────────────

// Utilisations du joueur et numéro du dernier indice vérifié (un seul HMGET)
export async function lireLonguevue(discordId) {
  // Upstash renvoie un objet { champ: valeur } (ou null si la clé n'existe pas)
  const r = (await getRedis().hmget(LONGUEVUE_KEY, discordId, `${discordId}:dernier`)) ?? {};
  const dernier = r[`${discordId}:dernier`];
  return { utilisations: Number(r[discordId]) || 0, dernier: dernier == null ? null : Number(dernier) };
}

// Utilisations de tous les joueurs (cron et statut uniquement)
export async function readLonguevues() {
  const tout = await hgetallNombres(LONGUEVUE_KEY);
  return Object.fromEntries(Object.entries(tout).filter(([k]) => !k.includes(":")));
}

// Coût de la longue-vue de chaque joueur (à déduire au classement)
export async function readCoutsLonguevue(prix) {
  const u = await readLonguevues();
  return Object.fromEntries(Object.entries(u).map(([id, n]) => [id, coutLonguevue(n, prix)]));
}

// Une utilisation par indice : réservation atomique, puis compteur. Renvoie
// le nombre d'utilisations, ou null si déjà utilisée pour cet indice.
export async function utiliserLonguevue(discordId, partieId, numero) {
  const ok = await getRedis().set(longuevueIndiceKey(partieId, numero, discordId), "1", { nx: true, ex: 2 * 86400 });
  if (!ok) return null;
  const [n] = await getRedis()
    .pipeline()
    .hincrby(LONGUEVUE_KEY, discordId, 1)
    .hset(LONGUEVUE_KEY, { [`${discordId}:dernier`]: String(numero) })
    .expire(LONGUEVUE_KEY, TTL_PARTIE_SECONDES)
    .exec();
  return Number(n);
}

// true au plus une fois toutes les MAJ_COMPTEUR_SECONDES (SET NX EX)
export async function reserverMajCompteur() {
  return Boolean(await getRedis().set(MAJ_COMPTEUR_KEY, "1", { nx: true, ex: MAJ_COMPTEUR_SECONDES }));
}

// ── Relevé des points (au passage du cron) ────────────────────────

// Avant chaque nouvel indice et à la révélation : chaque pion bien placé
// rapporte ses pièces. Un seul HGETALL et un pipeline pour tous les joueurs.
export async function releverPoints(solution, bonusKevina) {
  const tous = await listPions();
  const tx = getRedis().pipeline();
  let n = 0;
  for (const [discordId, texte] of Object.entries(tous)) {
    const pieces = piecesReleve(lirePions(texte), solution, bonusKevina);
    // Tout chasseur entre au classement, même à 0 pièce
    tx.hincrby(POINTS_KEY, discordId, pieces);
    n += 1;
  }
  if (n) {
    tx.expire(POINTS_KEY, TTL_PARTIE_SECONDES).expire(PIONS_KEY, TTL_PARTIE_SECONDES).expire(USERNAMES_KEY, TTL_PARTIE_SECONDES).expire(LONGUEVUE_KEY, TTL_PARTIE_SECONDES);
    await tx.exec();
  }
  return n;
}

export const readPoints = () => hgetallNombres(POINTS_KEY);
export const readUsernames = () => hgetallRaw(USERNAMES_KEY);

// ── PNJ (salon de test uniquement) ────────────────────────────────

export const PNJ = ["Josette", "Gérard", "Ginette", "Jean-Mi", "Bernadette"];
export const estPnj = (discordId) => String(discordId).startsWith("pnj-");

// Après chaque indice, chaque PNJ replace ses pions : juste avec une
// probabilité qui grandit au fil des indices (selon son niveau), sinon au
// hasard. Jamais sur le salon public.
export async function jouerPnj(numero, total, solution, ile, rng = Math.random) {
  const { creusables } = carteIle(ile);
  for (const [i, nom] of PNJ.entries()) {
    const niveau = 0.6 + 0.2 * (i % 3);
    const pions = solution.map((c) => (rng() < (numero / total) * niveau * 1.2 ? c : creusables[Math.floor(rng() * creusables.length)]));
    await getRedis()
      .pipeline()
      .hset(PIONS_KEY, { [`pnj-${i + 1}`]: ecrirePions(pions) })
      .hset(USERNAMES_KEY, { [`pnj-${i + 1}`]: nom })
      .exec();
  }
}

// ── Manches (bilans de fin de partie, jamais nettoyées sauf --manches) ──

export async function archiveManche(record) {
  const manche = Number(await getRedis().incr(MANCHE_SEQ_KEY));
  await getRedis().hset(MANCHES_KEY, { [manche]: toJson({ manche, ...record }) });
  return manche;
}

export async function listManches({ limit = 10 } = {}) {
  const all = await hgetallJson(MANCHES_KEY);
  return Object.values(all)
    .sort((a, b) => b.manche - a.manche)
    .slice(0, limit);
}

// ── Remise à zéro ─────────────────────────────────────────────────

// Données d'une partie (au passage au Jour 1 et par resetTresor)
export async function resetPartie() {
  await getRedis().del(PARTIE_KEY, PIONS_KEY, POINTS_KEY, USERNAMES_KEY, MAJ_COMPTEUR_KEY, LONGUEVUE_KEY);
}

export async function resetTresor({ clearManches = false } = {}) {
  await getRedis().del(STATE_KEY);
  await resetPartie();
  // Remise à zéro complète : archive des manches et rotation des îles
  if (clearManches) await getRedis().del(MANCHES_KEY, MANCHE_SEQ_KEY, DERNIERE_ILE_KEY);
}

export { PIRATES };
