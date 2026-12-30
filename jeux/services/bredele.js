// ============================================================
// bredele.js — Fortune Bredele (/bredele) : une fois par jour, le joueur
// choisit un bredele parmi 3 (anonymes) et reçoit une prédiction : le 1er de
// chance, le 2e d'amour (l'un ou l'autre parfois remplacé par un message
// personnel : signe, zone d'Alsace ou département, d'après ses rôles), le
// 3e d'une ambiance joker tirée au sort (JOKER), repli des deux autres quand
// le joueur a tout vu de leur ambiance.
// Textes : jeux/data/bredele/messages.json. Règles : jeux/docs/bredele.md.
//
// Anti-répétition : un message déjà sorti aujourd'hui pour un joueur est
// écarté pour les autres, et chaque joueur ne repioche pas ce qu'il a déjà
// reçu tant qu'il a du neuf (voir choisirMessage).
//
// Boîte commune de TAILLE_BOITE bredele (indépendante des textes) : chaque
// ouverture en retire un ; celui du rang secret porte le Ticket d'Or, et la
// boîte se remplit alors de nouveau (voir resultatPioche).
//
// Redis (automaticDeserialization désactivée : IDs Discord) :
// - `bredele:jour:<AAAA-MM-JJ>:<discordId>` : JSON { id, texte, choix }
//   du bredele du jour (SET NX, 2 jours) ;
// - `bredele:sortis:<AAAA-MM-JJ>` : SET des messages sortis ce jour (2 jours) ;
// - `bredele:vus:<discordId>` : SET des messages déjà reçus (sans expiration) ;
// - `bredele:boite:ouverts` : bredele ouverts dans la boîte en cours ;
// - `bredele:boite:ticket` : rang secret du Ticket d'Or (1 à TAILLE_BOITE) ;
// - `bredele:or` : LIST des gagnants (JSON { discordId, nom, jour }), du
//   premier au dernier.
// Rien n'est écrit depuis le salon de test (bredele illimités).
// ============================================================

import { readFileSync } from "node:fs";
import { Redis } from "@upstash/redis";
import { jourParis } from "@clash/commun/quotasCommandes.js";
import { noterBredele } from "./passeport.js";

export const MESSAGES = JSON.parse(
  readFileSync(
    new URL("../data/bredele/messages.json", import.meta.url),
    "utf8",
  ),
);
export const AMBIANCES = Object.keys(MESSAGES.generaux);

// Part des tirages en message personnel, quand le joueur en a (bredele qui
// l'admettent seulement)
export const PART_PERSONNEL = 1 / 3;

// Ambiances « joker » : celles du 3e bredele, et le repli des deux autres
// quand le joueur a tout vu de leur ambiance.
export const JOKER = ["avenir", "absurde", "boulot", "idees"];

// Les 3 bredele de la boîte, dans l'ordre des boutons : ambiances possibles
// et message personnel admis ou non. Rien n'en est dit aux joueurs.
export const CHOIX = [
  { ambiances: ["chance"], personnel: true },
  { ambiances: ["amour"], personnel: true },
  { ambiances: JOKER, personnel: false },
];
export const NB_CHOIX = CHOIX.length;

const TTL_JOUR = 2 * 24 * 3600;

// Bredele de la boîte commune, dont un Ticket d'Or
export const TAILLE_BOITE = 400;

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
 * Message du jour pour un joueur qui a choisi le bredele `choix` (indice dans
 * CHOIX). `vus` : messages déjà reçus par le joueur, `sortis` : messages
 * sortis aujourd'hui pour les autres.
 *
 * Lots essayés dans l'ordre, le premier où le joueur a du neuf l'emporte :
 * ses messages personnels (s'ils sont tirés), l'ambiance du bredele, puis
 * une ambiance joker où il a du neuf. S'il a tout vu, le premier lot
 * recommence : `oublier` liste alors ses messages, à retirer de `vus`.
 * Renvoie { message, oublier }.
 */
export function choisirMessage(
  profil,
  choix,
  {
    vus = new Set(),
    sortis = new Set(),
    rng = Math.random,
    messages = MESSAGES,
  } = {},
) {
  const permis = (m) => !m.majeur || profil.majeur;
  const bredele = CHOIX[choix] ?? CHOIX[0];
  const personnels = bredele.personnel
    ? messagesPersonnels(profil, messages)
    : [];
  const ambiance = (a) => messages.generaux[a].filter(permis);
  const aDuNeuf = (lot) => lot.some((m) => !vus.has(m.id));
  const essais = [];
  if (personnels.length && rng() < PART_PERSONNEL) essais.push(personnels);
  if (bredele.ambiances !== JOKER)
    essais.push(ambiance(pioche(bredele.ambiances, rng)));
  const jokersNeufs = JOKER.map(ambiance).filter(aDuNeuf);
  essais.push(
    jokersNeufs.length
      ? pioche(jokersNeufs, rng)
      : ambiance(pioche(JOKER, rng)),
  );
  const lot = essais.find(aDuNeuf) ?? essais[0];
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

// ── Boîte et Ticket d'Or (pur) ─────────────────────────────────

/** Rang secret du Ticket d'Or dans une boîte pleine (1 à TAILLE_BOITE). */
export const rangTicket = (rng = Math.random) =>
  1 + Math.floor(rng() * TAILLE_BOITE);

/**
 * Ouverture de rang `rang` dans la boîte dont le Ticket d'Or est au rang
 * `ticket` : { ticketOr, reste } (bredele restants ; boîte de nouveau
 * pleine après le Ticket d'Or). Le dernier bredele de la boîte gagne aussi
 * (rang secret perdu : ne devrait pas arriver).
 */
export function resultatPioche(rang, ticket) {
  if (rang === ticket || rang >= TAILLE_BOITE)
    return { ticketOr: true, reste: TAILLE_BOITE };
  return { ticketOr: false, reste: TAILLE_BOITE - rang };
}

// ── Redis ──────────────────────────────────────────────────────

const cleJour = (jour, discordId) => `bredele:jour:${jour}:${discordId}`;
const cleSortis = (jour) => `bredele:sortis:${jour}`;
const cleVus = (discordId) => `bredele:vus:${discordId}`;
const CLE_OUVERTS = "bredele:boite:ouverts";
const CLE_TICKET = "bredele:boite:ticket";
const CLE_TICKETS_OR = "bredele:or";

/** Bredele restant dans la boîte en cours. */
export async function lireResteBoite() {
  const ouverts = Number(await getRedis().get(CLE_OUVERTS)) || 0;
  return Math.max(1, TAILLE_BOITE - ouverts);
}

/** Gagnants du Ticket d'Or, du premier au dernier ({ discordId, nom, jour }). */
export async function lireTicketsOr() {
  const brut = await getRedis().lrange(CLE_TICKETS_OR, 0, -1);
  return brut.map((b) => JSON.parse(b));
}

// Retire un bredele de la boîte (INCR atomique : un seul joueur tombe sur le
// rang du ticket) ; après le Ticket d'Or, boîte pleine et nouveau rang secret.
async function piocherDansLaBoite(redis, rng) {
  if (!Number(await redis.get(CLE_TICKET)))
    await redis.set(CLE_TICKET, String(rangTicket(rng)), { nx: true });
  const ticket = Number(await redis.get(CLE_TICKET));
  const rang = Number(await redis.incr(CLE_OUVERTS));
  const resultat = resultatPioche(rang, ticket);
  if (resultat.ticketOr) {
    await redis.set(CLE_OUVERTS, "0");
    await redis.set(CLE_TICKET, String(rangTicket(rng)));
  }
  return resultat;
}

/** Bredele déjà ouvert aujourd'hui par le joueur, ou null. */
export async function lireBredeleDuJour(discordId, { now = Date.now() } = {}) {
  const brut = await getRedis().get(cleJour(jourParis(now), discordId));
  return brut ? JSON.parse(brut) : null;
}

/**
 * Ouvre le bredele du jour : tirage, retrait d'un bredele de la boîte et
 * enregistrement (sauf `test` : rien n'est écrit, la boîte reste telle
 * quelle, jamais de Ticket d'Or). Renvoie { deja: true, bredele } si le
 * joueur l'a déjà ouvert aujourd'hui, sinon { bredele } ({ id, texte,
 * choix, reste, ticketOr } ; avec le Ticket d'Or, aussi { numero, nom,
 * jour, precedent } : rang dans l'historique, `nom` affiché du joueur, jour
 * de Paris, discordId du gagnant précédent ou null).
 */
export async function ouvrirBredele(
  discordId,
  profil,
  choixIndex,
  { now = Date.now(), test = false, rng = Math.random, nom = "?" } = {},
) {
  const choix = CHOIX[choixIndex] ? choixIndex : 0;
  if (test) {
    const { message } = choisirMessage(profil, choix, { rng });
    return {
      bredele: {
        id: message.id,
        texte: message.texte,
        choix,
        reste: await lireResteBoite(),
        ticketOr: false,
      },
    };
  }
  const redis = getRedis();
  const jour = jourParis(now);
  const deja = await redis.get(cleJour(jour, discordId));
  if (deja) return { deja: true, bredele: JSON.parse(deja) };

  const [vus, sortis] = await Promise.all([
    redis.smembers(cleVus(discordId)),
    redis.smembers(cleSortis(jour)),
  ]);
  const { message, oublier } = choisirMessage(profil, choix, {
    vus: new Set(vus),
    sortis: new Set(sortis),
    rng,
  });
  const bredele = { id: message.id, texte: message.texte, choix };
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
  // Passeport : tampon Fortune Bredele (n'écrit rien avant sa saison)
  await noterBredele(discordId, jour, new Date(now));

  // Boîte : seulement après la réservation (un double clic ne retire rien)
  Object.assign(bredele, await piocherDansLaBoite(redis, rng));
  if (bredele.ticketOr) {
    Object.assign(bredele, { nom, jour });
    bredele.numero = Number(
      await redis.rpush(
        CLE_TICKETS_OR,
        JSON.stringify({ discordId, nom, jour }),
      ),
    );
    // Gagnant précédent : il rend le rôle du Ticket d'Or
    const [precedent] = await redis.lrange(
      CLE_TICKETS_OR,
      bredele.numero - 2,
      bredele.numero - 2,
    );
    bredele.precedent =
      bredele.numero > 1 && precedent ? JSON.parse(precedent).discordId : null;
  }
  await redis.set(cleJour(jour, discordId), JSON.stringify(bredele), {
    ex: TTL_JOUR,
  });
  return { bredele };
}
