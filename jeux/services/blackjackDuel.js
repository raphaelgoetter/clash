// ============================================================
// blackjackDuel.js — Blackjack duel autonome (1 ou 2 joueurs, N manches),
// lancé à la demande via la commande /blackjack (rôle MINI-JEUX requis).
//
// Développé EN PARALLÈLE du jeu spécial (jeux/services/blackjack.js),
// sans aucun couplage d'état : espace de clés Redis dédié
// `blackjackduel:*`, entièrement séparé de `blackjack:*`. Seules les
// fonctions PURES de logique de cartes (dealHand, applyHandAction,
// dealerPlay, resolveDay, buildRanking, pointsForResult, isNatural)
// sont réutilisées par import direct — elles n'ont aucun état, les
// réutiliser ne crée donc aucun risque d'impact sur le jeu spécial.
//
// Différences structurelles avec le jeu spécial :
// - Lobby FERMÉ (1 ou 2 joueurs inscrits au lancement via le bouton Jouer,
//   pas un lobby ouvert à tous) ;
// - avancement piloté par les ACTIONS des joueurs (une manche se termine
//   dès que tous les sièges sont occupés et que chacun a joué), pas par un
//   cron quotidien ;
// - pas d'historique persistant (aucun équivalent à archiveManche /
//   writeHistoriqueEntry) ;
// - comme les autres duels : une partie par joueur contre le Croupier,
//   une seule à 2 joueurs, chacune expirée 2 min après la dernière action
//   (TTL Redis, ni cron ni nettoyage manuel) ; `npm run blackjackduel:status`
//   liste les parties, `npm run blackjackduel:reset` les efface toutes.
// ============================================================

import { noterDuelJoue, noterVictoireDuel } from "./passeport.js";
import { recordDuMois } from "./saison.js";
import { Redis } from "@upstash/redis";
import {
  dealHand,
  applyHandAction,
  canDouble,
  isNatural,
  dealerHasNatural,
  compareToDealer,
  dealerPlay,
  resolveDay,
  buildRanking,
  pointsForResult,
} from "./blackjack.js";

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

function toJson(value) {
  return JSON.stringify(value);
}

function fromJson(raw) {
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function pairsToObject(flat) {
  const obj = {};
  for (let i = 0; i < flat.length; i += 2) {
    obj[flat[i]] = flat[i + 1];
  }
  return obj;
}

async function hgetallRaw(key) {
  return pairsToObject((await getRedis().hgetall(key)) || []);
}

function mainsDepuis(flat) {
  const result = {};
  for (const [field, value] of Object.entries(pairsToObject(flat || []))) {
    result[field] = fromJson(value);
  }
  return result;
}

async function hgetallJson(key) {
  return mainsDepuis((await getRedis().hgetall(key)) || []);
}

async function scanKeys(pattern) {
  const keys = [];
  let cursor = "0";
  do {
    const [next, batch] = await getRedis().scan(cursor, { match: pattern, count: 200 });
    cursor = next;
    keys.push(...batch);
  } while (cursor !== "0");
  return keys;
}

async function scanDelete(pattern) {
  const keys = await scanKeys(pattern);
  if (keys.length) await getRedis().del(...keys);
}

// ── Clés Redis : une partie par joueur contre le Croupier (`<discordId>`),
// une seule à 2 joueurs (`pvp`), comme les autres duels. Chaque écriture
// relance l'expiration : sans action pendant INACTIVITE_SECONDES, la partie
// disparaît d'elle-même (pas de cron).
export const INACTIVITE_SECONDES = 120;

// Identifiant de la partie lancée par `discordId` avec `maxPlayers` places.
export function gameIdFor(maxPlayers, discordId) {
  return maxPlayers === 1 ? discordId : "pvp";
}

const stateKey = (gid) => `blackjackduel:${gid}:state`;
// Identifiant du message public, à part de l'état : l'enregistrer en
// réécrivant l'état (copie lue au lancement) effaçait l'inscription d'un
// joueur ayant cliqué Jouer entre-temps, et la manche ne se résolvait plus.
const messageKey = (gid) => `blackjackduel:${gid}:messageid`;
const pointsKey = (gid) => `blackjackduel:${gid}:points`;
const usernamesKey = (gid) => `blackjackduel:${gid}:usernames`;
const resolvingKey = (gid) => `blackjackduel:${gid}:resolving`;
const handKey = (gid, manche) => `blackjackduel:${gid}:hand:${manche}`;
const webhookKey = (gid, manche) => `blackjackduel:${gid}:webhook:${manche}`;
// Message public de la dernière partie lancée, gardé au-delà de l'état (non
// effacé par resetGame) : une partie expirée n'exécute rien, son message est
// marqué « abandonnée » au prochain clic ou au prochain /blackjack.
const publicMessageKey = (gid) => `blackjackduel:${gid}:message`;
const PUBLIC_MESSAGE_TTL_SECONDS = 7 * 24 * 3600;
// Meilleur score final du mois, un record par format (5 ou 10 manches : des
// totaux non comparables). Remis à zéro chaque mois (`recordDuMois()` : un
// record d'un mois passé est ignoré), jamais par la remise à zéro d'une partie.
const HIGHSCORE_KEY = "blackjackduel:highscore";

// Webhook de la main éphémère de chaque joueur ayant fini sa manche : à la
// résolution, le bouton « Manche suivante » y est activé (jeton valable
// 15 min, au-delà le bouton Jouer du message public reste le recours).
const WEBHOOK_TTL_SECONDS = 15 * 60;

export async function saveHandWebhook(gid, manche, discordId, webhookUrl) {
  if (!webhookUrl) return;
  await getRedis()
    .pipeline()
    .hset(webhookKey(gid, manche), { [discordId]: webhookUrl })
    .expire(webhookKey(gid, manche), WEBHOOK_TTL_SECONDS)
    .exec();
}

export async function readHandWebhooks(gid, manche) {
  return hgetallRaw(webhookKey(gid, manche));
}

// ── État de la partie ──────────────────────────────────────────────

// gid absent : bouton d'un ancien message (avant les parties par joueur).
function etatDepuis(brut, messageId) {
  const state = fromJson(brut);
  if (!state) return null;
  return messageId ? { ...state, messageId: String(messageId) } : state;
}

export async function readState(gid) {
  if (!gid) return null;
  const [brut, messageId] = await getRedis().pipeline().get(stateKey(gid)).get(messageKey(gid)).exec();
  return etatDepuis(brut, messageId);
}

// Message public posté au lancement : seule sa clé est écrite, jamais l'état.
export async function enregistrerMessagePublic(gid, messageId) {
  await getRedis().set(messageKey(gid), String(messageId), { ex: INACTIVITE_SECONDES });
}

// Relance aussi l'expiration des clés de la partie écrites plus rarement
// (points, pseudos, verrous de résolution), pour qu'elles vivent autant que l'état.
// Commandes ajoutées à un pipeline : un seul aller-retour Upstash par clic.
function pipelineEtat(pipeline, gid, state) {
  pipeline.set(stateKey(gid), toJson(state), { ex: INACTIVITE_SECONDES });
  for (const key of [messageKey(gid), pointsKey(gid), usernamesKey(gid), resolvingKey(gid)]) {
    pipeline.expire(key, INACTIVITE_SECONDES);
  }
  return pipeline;
}

export async function writeState(gid, state) {
  await pipelineEtat(getRedis().pipeline(), gid, state).exec();
}

// ── Message public (repérage des parties abandonnées) ──────────────

export async function savePublicMessage(gid, channelId, messageId) {
  await getRedis().set(publicMessageKey(gid), toJson({ channelId, messageId }), { ex: PUBLIC_MESSAGE_TTL_SECONDS });
}

export async function clearPublicMessage(gid) {
  await getRedis().del(publicMessageKey(gid));
}

// Message public d'une partie expirée sans fin normale (null si la partie
// est encore en cours ou déjà traitée). Retiré au passage : un seul marquage.
export async function takeAbandonedMessage(gid) {
  const state = await readState(gid);
  if (state && !state.termine) return null;
  const ref = fromJson(await getRedis().get(publicMessageKey(gid)));
  if (!ref) return null;
  await clearPublicMessage(gid);
  return ref;
}

// ── Mains des joueurs (une par manche, hash `blackjackduel:<gid>:hand:<manche>`) ──

export async function readHand(gid, manche, discordId) {
  return fromJson(await getRedis().hget(handKey(gid, manche), discordId));
}

function pipelineMain(pipeline, gid, manche, discordId, hand) {
  pipeline.hset(handKey(gid, manche), { [discordId]: toJson(hand) });
  pipeline.expire(handKey(gid, manche), INACTIVITE_SECONDES);
  if (hand.username) pipeline.hset(usernamesKey(gid), { [discordId]: hand.username });
  return pipeline;
}

// Main puis état de la partie, dans cet ordre, en un seul aller-retour.
async function writeHandAndState(gid, manche, discordId, hand, state) {
  await pipelineEtat(pipelineMain(getRedis().pipeline(), gid, manche, discordId, hand), gid, state).exec();
}

export async function listHands(gid, manche) {
  return hgetallJson(handKey(gid, manche));
}

// ── Points cumulés sur la partie en cours ──────────────────────────

async function addPoints(gid, discordId, amount) {
  if (amount <= 0) return;
  await getRedis().hincrby(pointsKey(gid), discordId, amount);
}

export async function readPoints(gid) {
  const raw = await hgetallRaw(pointsKey(gid));
  const result = {};
  for (const [discordId, value] of Object.entries(raw)) {
    result[discordId] = Number(value) || 0;
  }
  return result;
}

// Score cumulé de chaque joueur inscrit (manches résolues), pour la vue de
// la main : il oriente les choix en cours de partie.
function scoresDepuis(state, pointsBruts, pseudosBruts) {
  const points = pairsToObject(pointsBruts || []);
  const usernames = pairsToObject(pseudosBruts || []);
  return state.players.map((id) => ({ discordId: id, username: usernames[id] || null, points: Number(points[id]) || 0 }));
}

export async function readScores(state) {
  const [points, usernames] = await getRedis().pipeline().hgetall(pointsKey(state.gid)).hgetall(usernamesKey(state.gid)).exec();
  return scoresDepuis(state, points, usernames);
}

// Manches dont « Jouer » lit d'avance la main du joueur (la manche en cours
// n'est connue qu'avec l'état) : le plus long format de partie.
const MANCHES_LUES_A_JOUER = 10;

// État, main du joueur pour chacune des `manches` candidates, points et
// pseudos, en un seul aller-retour Upstash. `hand` : celle de la manche en
// cours, `undefined` si elle ne faisait pas partie des candidates.
async function lireEtatMainScores(gid, manches, discordId) {
  if (!gid) return { state: null };
  const pipeline = getRedis().pipeline().get(stateKey(gid)).get(messageKey(gid));
  for (const m of manches) pipeline.hget(handKey(gid, m), discordId);
  pipeline.hgetall(pointsKey(gid)).hgetall(usernamesKey(gid));
  const [brut, messageId, ...reste] = await pipeline.exec();
  const usernames = reste.pop();
  const points = reste.pop();
  const state = etatDepuis(brut, messageId);
  if (!state) return { state: null };
  const i = manches.indexOf(state.manche);
  return {
    state,
    hand: i >= 0 ? fromJson(reste[i]) : undefined,
    scores: scoresDepuis(state, points, usernames),
    brutsScores: [points, usernames],
  };
}

export { buildRanking, canDouble, compareToDealer, dealerHasNatural, pointsForResult };

// ── Remise à zéro ───────────────────────────────────────────────────

async function resetGame(gid) {
  await getRedis().del(stateKey(gid), messageKey(gid), pointsKey(gid), usernamesKey(gid), resolvingKey(gid));
  await scanDelete(`blackjackduel:${gid}:hand:*`);
  await scanDelete(`blackjackduel:${gid}:webhook:*`);
}

// Toutes les parties en cours (script de statut).
export async function listGames() {
  const keys = await scanKeys("blackjackduel:*:state");
  const games = [];
  for (const key of keys) {
    const state = fromJson(await getRedis().get(key));
    if (state) games.push({ gid: key.split(":")[1], state });
  }
  return games;
}

// Efface toutes les parties (y compris les clés de l'ancien format à
// partie unique), jamais le high score.
export async function resetBlackjackDuel() {
  const keys = (await scanKeys("blackjackduel:*")).filter((k) => k !== HIGHSCORE_KEY);
  if (keys.length) await getRedis().del(...keys);
}

// ── Lancement d'une partie ──────────────────────────────────────────
// Contre le Croupier : relancer remplace toujours sa propre partie
// (`replaced`, dont l'appelant supprime le message public). À 2 joueurs :
// refusé tant qu'une partie non terminée existe (elle expire seule après
// INACTIVITE_SECONDES sans action).

export async function startGame(channelId, discordId, { maxPlayers, totalManches }) {
  const gid = gameIdFor(maxPlayers, discordId);
  const existing = await readState(gid);
  if (existing && !existing.termine && maxPlayers > 1) {
    return { alreadyActive: true, state: existing };
  }
  const replaced = existing && !existing.termine ? existing : null;

  // Nettoie les résidus de la partie précédente (points/mains/verrous de
  // résolution) avant de repartir à zéro.
  await resetGame(gid);

  // Croupier uniquement en solo (1 joueur) — à 2 joueurs, pas de
  // Croupier : les joueurs s'affrontent directement (voir resolvePvP), le
  // jeu redevient un vrai "duel" plutôt qu'un multi-solo côte à côte.
  const dealer = maxPlayers === 1 ? dealerPlay() : null;
  const state = {
    gid,
    ownerId: discordId,
    channelId,
    messageId: null,
    maxPlayers,
    totalManches,
    manche: 1,
    dealer,
    players: [],
    rosterLocked: false,
    // Historique des manches résolues (mains, scores, points) — affiché en
    // intégralité dans le récapitulatif final (voir buildFinalEmbed).
    history: [],
    lastActivityAt: new Date().toISOString(),
    termine: false,
  };
  await writeState(gid, state);
  return { state, replaced };
}

// ── Bouton [Jouer] — inscription (si nouveau siège libre) + distribution ──
// Idempotent comme le jeu spécial : un clic sur une main déjà distribuée
// pour la manche en cours la renvoie telle quelle sans rien muter.

// Pure : décide si un joueur peut occuper un siège (déjà inscrit, ou
// inscription libre) et calcule le roster/verrou résultant. Appelée
// uniquement quand l'appelant a déjà vérifié (I/O) qu'aucune main n'existe
// encore pour ce joueur sur la manche en cours.
export function applyJoin(state, discordId) {
  // Contre le Croupier, la partie est réservée à celui qui l'a lancée.
  if (state.maxPlayers === 1 && state.ownerId && discordId !== state.ownerId) {
    return { allowed: false, notYours: true };
  }
  const isSeated = state.players.includes(discordId);
  // Nouveau joueur : refusé si les inscriptions sont verrouillées (tous les
  // sièges pris). Aucune manche n'est résolue tant que le roster est
  // incomplet (voir isMancheReady), le verrou ne tombe donc qu'une fois
  // toutes les places occupées.
  if (!isSeated && (state.rosterLocked || state.players.length >= state.maxPlayers)) {
    return { allowed: false };
  }
  const players = isSeated ? state.players : [...state.players, discordId];
  const rosterLocked = state.rosterLocked || players.length >= state.maxPlayers;
  return { allowed: true, isSeated, players, rosterLocked };
}

// `scores` rendus avec la main (points inchangés par une donne), pour la vue.
export async function joinAndDeal(gid, discordId, username) {
  const manches = Array.from({ length: MANCHES_LUES_A_JOUER }, (_, i) => i + 1);
  const lu = await lireEtatMainScores(gid, manches, discordId);
  const { state } = lu;
  if (!state || state.termine) return { inactive: true };

  const manche = state.manche;
  const existingHand = lu.hand !== undefined ? lu.hand : await readHand(gid, manche, discordId);
  if (existingHand) {
    return { state, hand: existingHand, isNew: false, scores: lu.scores };
  }

  const decision = applyJoin(state, discordId);
  if (decision.notYours) return { notYours: true, state };
  if (!decision.allowed) return { rosterLocked: true, state };

  // Contre le Croupier, un Blackjack de sa part arrête la main d'emblée
  const hand = dealHand(username, state.maxPlayers === 1 ? state.dealer : null);
  const newState = {
    ...state,
    players: decision.players,
    rosterLocked: decision.rosterLocked,
    lastActivityAt: new Date().toISOString(),
  };
  await writeHandAndState(gid, manche, discordId, hand, newState);

  // Joueur qui vient de s'asseoir : scores recalculés avec son siège
  return { state: newState, hand, isNew: true, scores: scoresDepuis(newState, ...lu.brutsScores) };
}

// ── Boutons [Piocher] / [Arrêter] / [Doubler] ────────────────────────

// `manche` : celle du bouton cliqué. Un bouton d'une vue périmée (autre
// manche, ou vue en double après « Reprendre ma partie ») ne joue rien : il
// renvoie `noHand`, et l'appelant affiche la main de la manche en cours.
// `scores` rendus avec la main : inchangés par l'action (les points ne
// bougent qu'à la résolution), la vue d'une main en cours les réutilise.
export async function drawOrStand(gid, discordId, { draw, double = false, manche: mancheBouton = null }) {
  const lu =
    mancheBouton != null && Number.isInteger(Number(mancheBouton))
      ? await lireEtatMainScores(gid, [Number(mancheBouton)], discordId)
      : { state: await readState(gid) };
  const { state } = lu;
  if (!state || state.termine) return { inactive: true };

  const manche = state.manche;
  if (mancheBouton != null && Number(mancheBouton) !== manche) return { noHand: true, state };
  const hand = lu.hand !== undefined ? lu.hand : await readHand(gid, manche, discordId);
  const scores = lu.scores;
  if (!hand) return { noHand: true, state };
  if (hand.status !== "en_cours") return { alreadyDone: true, state, hand, scores };

  if (double && !canDouble(hand)) return { cannotDouble: true, state, hand, scores };

  const updated = applyHandAction(hand, double ? "doubler" : draw ? "piocher" : "arreter");
  const newState = { ...state, lastActivityAt: new Date().toISOString() };
  await writeHandAndState(gid, manche, discordId, updated, newState);

  return { state: newState, hand: updated, scores };
}

// ── Résolution de fin de manche (concurrence) ───────────────────────
// Même idiome que assignSeasonMancheNumber (anagrams.js/frames.js/zoom.js) :
// HSETNX atomique, seul le 1er appelant qui réussit exécute la résolution —
// évite une double résolution si les 2 derniers joueurs cliquent au même
// instant. Les appels perdants ont déjà sauvegardé leur main avant ce
// check, rien n'est perdu.
async function claimResolution(gid, manche) {
  const claimed = Number(await getRedis().hsetnx(resolvingKey(gid), String(manche), "1"));
  return claimed === 1;
}

// Pure : une manche n'est résolue que si toutes les places sont occupées
// ET que chaque joueur inscrit a fini sa main. Un joueur seul sur 2 places
// qui termine sa main attend donc son adversaire au lieu de résoudre la
// manche seul.
export function isMancheReady(state, hands) {
  if (state.players.length < state.maxPlayers) return false;
  return state.players.every((id) => hands[id] && hands[id].status !== "en_cours");
}

// Appelée après CHAQUE action qui termine une main (Jouer avec 21 naturel,
// Piocher jusqu'au bust, Arrêter) : vérifie si tous les joueurs inscrits ont
// fini leur main pour la manche en cours, et résout si c'est le cas.
// `now` : date de la victoire au passeport (fin de partie).
// `manche` (facultatif) : manche attendue, lue avec l'état en un seul
// aller-retour ; relue si l'état est déjà passé à une autre manche.
export async function checkAndResolveManche(gid, { now = new Date(), manche: mancheAttendue = null } = {}) {
  let state;
  let hands = null;
  if (gid && mancheAttendue != null) {
    const [brut, messageId, mains] = await getRedis()
      .pipeline()
      .get(stateKey(gid))
      .get(messageKey(gid))
      .hgetall(handKey(gid, mancheAttendue))
      .exec();
    state = etatDepuis(brut, messageId);
    if (state && state.manche === mancheAttendue) hands = mainsDepuis(mains);
  } else {
    state = await readState(gid);
  }
  if (!state || state.termine) return { inactive: true };

  const manche = state.manche;
  if (!hands) hands = await listHands(gid, manche);
  if (!isMancheReady(state, hands)) return { resolved: false, state };

  const claimed = await claimResolution(gid, manche);
  if (!claimed) return { resolved: false, alreadyResolving: true, state };

  const outcome = await resolveManche(gid, state, hands, now);
  return { resolved: true, ...outcome };
}

// Pure : résout une manche à 2 joueurs SANS Croupier — la meilleure main
// non bust l'emporte (2 points, 3 pour un Blackjack naturel, qui bat un 21
// en 3 cartes ou plus) ; en cas d'égalité au sommet, les joueurs à égalité
// se partagent 1 point chacun ; si tout le monde bust, personne ne gagne la
// manche. Une main doublée compte double (voir pointsForResult).
export function resolvePvP(hands) {
  const entries = Object.entries(hands).map(([discordId, hand]) => {
    const finalStatus = hand.status === "en_cours" ? "stand" : hand.status;
    return {
      discordId,
      username: hand.username,
      cards: hand.cards,
      score: hand.score,
      status: finalStatus,
      ...(hand.double ? { double: true } : {}),
    };
  });
  // Valeur de comparaison : un naturel passe devant un 21 ordinaire
  const force = (e) => e.score + (isNatural(e.cards) && !e.double ? 0.5 : 0);
  const valid = entries.filter((e) => e.status !== "bust");
  const best = valid.length ? Math.max(...valid.map(force)) : null;
  const topCount = valid.filter((e) => force(e) === best).length;
  return entries.map((e) => {
    if (e.status === "bust" || force(e) !== best) return { ...e, result: "lose" };
    if (topCount > 1) return { ...e, result: "push" };
    return { ...e, result: isNatural(e.cards) && !e.double ? "blackjack" : "win" };
  });
}

// Pure : calcule les résultats de la manche (face au Croupier en solo,
// entre les 2 joueurs) et le classement mis à jour, sans écrire dans Redis
// (le tirage du prochain Croupier, lui, reste dans le caller I/O
// ci-dessous — pas besoin de le prédire pour décider si la partie est finie).
export function computeMancheOutcome(state, hands, currentPoints) {
  const results = state.maxPlayers === 1 ? resolveDay(hands, state.dealer) : resolvePvP(hands);
  const pointsAfter = { ...currentPoints };
  for (const r of results) {
    const pts = pointsForResult(r.result, r.double);
    if (pts > 0) pointsAfter[r.discordId] = (pointsAfter[r.discordId] || 0) + pts;
  }
  const mancheSuivante = state.manche + 1;
  const estFinDePartie = mancheSuivante > state.totalManches;
  const ranking = estFinDePartie ? buildRanking(pointsAfter) : null;
  return { results, pointsAfter, mancheSuivante, estFinDePartie, ranking };
}

async function resolveManche(gid, state, hands, now = new Date()) {
  const currentPoints = await readPoints(gid);
  const outcome = computeMancheOutcome(state, hands, currentPoints);

  for (const r of outcome.results) {
    await addPoints(gid, r.discordId, pointsForResult(r.result, r.double));
  }

  // Historique complet (mains, scores, points) de la manche qui vient de se
  // résoudre — résumé dans l'image de fin (scores, meilleure main), voir
  // buildFinalEmbed côté handler. Le Croupier n'y figure que pour les
  // manches solo (null en duel à 2 joueurs, voir resolvePvP).
  const mancheRecord = {
    manche: state.manche,
    dealer: state.maxPlayers === 1 ? state.dealer : null,
    results: outcome.results,
  };
  const history = [...(state.history || []), mancheRecord];

  if (outcome.estFinDePartie) {
    const newState = { ...state, history, lastActivityAt: new Date().toISOString(), termine: true };
    await writeState(gid, newState);
    const highScore = await updateHighScore(gid, state.totalManches, outcome.ranking);
    // 1v1 : victoire au passeport si le premier est seul en tête. En solo,
    // pas de victoire définie contre le Croupier.
    const [premier, second] = outcome.ranking;
    if (state.maxPlayers === 2 && premier && second && premier.points > second.points) {
      await noterVictoireDuel(premier.discordId, "blackjack", "pvp", now);
    }
    // Duel joué (solo compris, contre le Croupier ou Kévina), quel que soit le résultat.
    await noterDuelJoue(state.players, now);
    return {
      final: true,
      highScore,
      dealer: state.dealer,
      results: outcome.results,
      ranking: outcome.ranking,
      state: newState,
    };
  }

  const nextDealer = state.maxPlayers === 1 ? dealerPlay() : null;
  const newState = {
    ...state,
    manche: outcome.mancheSuivante,
    dealer: nextDealer,
    history,
    lastActivityAt: new Date().toISOString(),
  };
  await writeState(gid, newState);
  return { final: false, dealer: state.dealer, results: outcome.results, state: newState };
}

// ── High score (record par format de partie) ─────────────────────────

// Pure : strictement supérieur à l'ancien record (une égalité ne détrône
// pas le détenteur), jamais un score nul.
export function isNewHighScore(current, points) {
  return points > 0 && (!current || points > current.points);
}

// Record du mois d'un format (5 ou 10 manches), null s'il n'y en a pas ou
// s'il date d'un mois passé (/mini-jeux).
export async function lireHighScore(totalManches, now = new Date()) {
  return recordDuMois(fromJson(await getRedis().hget(HIGHSCORE_KEY, String(totalManches))), now);
}

async function updateHighScore(gid, totalManches, ranking) {
  const field = String(totalManches);
  const current = await lireHighScore(totalManches);
  const top = ranking?.[0];
  if (!top || !isNewHighScore(current, top.points)) return current;
  const username = await getRedis().hget(usernamesKey(gid), top.discordId);
  const record = { discordId: top.discordId, username: username || null, points: top.points, at: new Date().toISOString() };
  await getRedis().hset(HIGHSCORE_KEY, { [field]: toJson(record) });
  return record;
}
