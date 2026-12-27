// ============================================================
// bredele.js — Fortune Bredele (/bredele) : une fois par jour, le joueur
// choisit un bredele parmi 3 et reçoit une prédiction, soit générale (une
// ambiance tirée au sort : chance, amour, avenir, absurde, boulot), soit
// personnelle (signe, zone d'Alsace ou département, d'après ses rôles).
// Textes : jeux/data/bredele/messages.json. Règles : jeux/docs/bredele.md.
//
// Anti-répétition : un message déjà sorti aujourd'hui pour un joueur est
// écarté pour les autres, et chaque joueur ne repioche pas ce qu'il a déjà
// reçu tant qu'il n'a pas vu tous les messages du lot tiré.
//
// Redis (automaticDeserialization désactivée : IDs Discord) :
// - `bredele:jour:<AAAA-MM-JJ>:<discordId>` : JSON { id, texte, variete }
//   du bredele du jour (SET NX, 2 jours) ;
// - `bredele:sortis:<AAAA-MM-JJ>` : SET des messages sortis ce jour (2 jours) ;
// - `bredele:vus:<discordId>` : SET des messages déjà reçus (sans expiration).
// Rien n'est écrit depuis le salon de test (bredele illimités).
// ============================================================

import { readFileSync } from "node:fs";
import { Redis } from "@upstash/redis";
import { jourParis } from "@clash/commun/quotasCommandes.js";

export const MESSAGES = JSON.parse(
  readFileSync(
    new URL("../data/bredele/messages.json", import.meta.url),
    "utf8",
  ),
);
export const AMBIANCES = Object.keys(MESSAGES.generaux);

// Part des tirages en message personnel, quand le joueur en a
export const PART_PERSONNEL = 1 / 3;

// Bredele proposés (3 tirés au sort par boîte)
export const VARIETES = [
  { nom: "Butterbredele", emoji: "🧈" },
  { nom: "Schwowebredele", emoji: "🌟" },
  { nom: "Spritzbredele", emoji: "🌀" },
  { nom: "Anisbredele", emoji: "⭐" },
  { nom: "Zimtstern", emoji: "✨" },
  { nom: "Spitzbuewe", emoji: "❤️" },
  { nom: "Bärentatze", emoji: "🐻" },
  { nom: "Kokosbredele", emoji: "🥥" },
  { nom: "Linzerbredele", emoji: "🍓" },
];
export const NB_CHOIX = 3;

const TTL_JOUR = 2 * 24 * 3600;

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

// ── Profil du joueur (pur) ─────────────────────────────────────

// Nom de rôle → identifiant : minuscules, sans accent ni émoji, mots reliés
// par des tirets (« 📍zone Strasbourg » → « zone-strasbourg »).
export const slugRole = (nom) =>
  String(nom ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * Profil d'après les noms des rôles du joueur : { majeur, signe, zone,
 * departement } (null si absent). Majeur seulement avec le rôle Majeur(e).
 */
export function profilDepuisRoles(nomsRoles) {
  const profil = { majeur: false, signe: null, zone: null, departement: null };
  for (const nom of nomsRoles ?? []) {
    const s = slugRole(nom);
    if (s === "majeur-e" || s === "majeur") profil.majeur = true;
    else if (Object.hasOwn(MESSAGES.signes, s)) profil.signe = s;
    else if (s.startsWith("zone-") && Object.hasOwn(MESSAGES.zones, s.slice(5)))
      profil.zone = s.slice(5);
    else if (Object.hasOwn(MESSAGES.departements, s)) profil.departement = s;
  }
  return profil;
}

// ── Tirage (pur) ───────────────────────────────────────────────

const pioche = (liste, rng) => liste[Math.floor(rng() * liste.length)];

/** Messages personnels du joueur (signe, zone, département), filtrés selon l'âge. */
export function messagesPersonnels(profil, messages = MESSAGES) {
  const lots = [
    messages.signes[profil.signe],
    messages.zones[profil.zone],
    messages.departements[profil.departement],
  ];
  return lots.flat().filter((m) => m && (!m.majeur || profil.majeur));
}

/**
 * Message du jour pour un joueur. `vus` : messages déjà reçus par le joueur,
 * `sortis` : messages sortis aujourd'hui pour les autres. Renvoie { message,
 * oublier } : `oublier` liste les messages à retirer de `vus` quand le joueur
 * a déjà tout vu du lot tiré (le lot recommence).
 */
export function choisirMessage(
  profil,
  {
    vus = new Set(),
    sortis = new Set(),
    rng = Math.random,
    messages = MESSAGES,
  } = {},
) {
  const permis = (m) => !m.majeur || profil.majeur;
  const personnels = messagesPersonnels(profil, messages);
  const lot =
    personnels.length && rng() < PART_PERSONNEL
      ? personnels
      : messages.generaux[pioche(Object.keys(messages.generaux), rng)].filter(
          permis,
        );
  const neufs = lot.filter((m) => !vus.has(m.id));
  const candidats = (neufs.length ? neufs : lot).filter(
    (m) => !sortis.has(m.id),
  );
  const message = pioche(
    candidats.length ? candidats : neufs.length ? neufs : lot,
    rng,
  );
  return { message, oublier: neufs.length ? [] : lot.map((m) => m.id) };
}

/** 3 bredele différents pour une boîte (indices dans VARIETES). */
export function tirerVarietes(rng = Math.random) {
  const indices = [...VARIETES.keys()];
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, NB_CHOIX);
}

// ── Redis ──────────────────────────────────────────────────────

const cleJour = (jour, discordId) => `bredele:jour:${jour}:${discordId}`;
const cleSortis = (jour) => `bredele:sortis:${jour}`;
const cleVus = (discordId) => `bredele:vus:${discordId}`;

/** Bredele déjà ouvert aujourd'hui par le joueur, ou null. */
export async function lireBredeleDuJour(discordId, { now = Date.now() } = {}) {
  const brut = await getRedis().get(cleJour(jourParis(now), discordId));
  return brut ? JSON.parse(brut) : null;
}

/**
 * Ouvre le bredele du jour : tirage, puis enregistrement (sauf `test`).
 * Renvoie { deja: true, bredele } si le joueur l'a déjà ouvert aujourd'hui,
 * sinon { bredele } ({ id, texte, variete }).
 */
export async function ouvrirBredele(
  discordId,
  profil,
  varieteIndex,
  { now = Date.now(), test = false, rng = Math.random } = {},
) {
  const variete = VARIETES[varieteIndex] ? varieteIndex : 0;
  if (test) {
    const { message } = choisirMessage(profil, { rng });
    return { bredele: { id: message.id, texte: message.texte, variete } };
  }
  const redis = getRedis();
  const jour = jourParis(now);
  const deja = await redis.get(cleJour(jour, discordId));
  if (deja) return { deja: true, bredele: JSON.parse(deja) };

  const [vus, sortis] = await Promise.all([
    redis.smembers(cleVus(discordId)),
    redis.smembers(cleSortis(jour)),
  ]);
  const { message, oublier } = choisirMessage(profil, {
    vus: new Set(vus),
    sortis: new Set(sortis),
    rng,
  });
  const bredele = { id: message.id, texte: message.texte, variete };
  // Réservation atomique : un double clic n'ouvre qu'un bredele
  const pris = await redis.set(
    cleJour(jour, discordId),
    JSON.stringify(bredele),
    { nx: true, ex: TTL_JOUR },
  );
  if (pris === null)
    return {
      deja: true,
      bredele: JSON.parse(await redis.get(cleJour(jour, discordId))),
    };

  const p = redis.pipeline();
  if (oublier.length) p.srem(cleVus(discordId), ...oublier);
  p.sadd(cleVus(discordId), message.id);
  p.sadd(cleSortis(jour), message.id);
  p.expire(cleSortis(jour), TTL_JOUR);
  await p.exec();
  return { bredele };
}
