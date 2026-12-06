// ============================================================
// recapSemaine.js — Récap hebdomadaire des jeux de Kévina, posté le
// dimanche soir dans le salon général (voir « Récap hebdomadaire » dans
// jeux/docs/mini-jeux.md).
//
// Semaine : du lundi minuit (heure de Paris) jusqu'à la publication.
// Message court, destiné aux membres qui ne jouent pas encore : chiffres de
// la semaine, nouveautés, faits marquants (une ligne par catégorie, au plus
// MAX_NOMS noms puis « et X autres »). Pseudos en texte, jamais de mention.
//
// collecterRecap() lit les données (lecture seule) ; construireRecap() est
// pure et construit le texte.
// ============================================================

import { Redis } from "@upstash/redis";
import { resolveDiscordUsername } from "@clash/commun/discordUsers.js";
import { debutSemaine, getCurrentSeasonBounds, getSeasonBoundsById, semaineDe } from "./saison.js";
import { lireHebdo } from "./passeport.js";
import { lireRecordsDuels } from "./recordsDuels.js";
import { WEEKLY_GAMES } from "./miniJeuxStats.js";
import { REFONTE_PRETS, REMPLACEMENTS, groupLabel } from "./refonte.js";
import { readState as lireCacheCache } from "./cachecache.js";
import { readState as lirePeleMele } from "./pelemele.js";
import { loadPokedex, readState as lirePokedex, lireEvenements, lireJoueursDuJour } from "./pokedex.js";

// En dessous, pas de récap : un salon général qui affiche une semaine vide
// donnerait l'image de jeux abandonnés.
export const MIN_JOUEURS = 3;
// Noms affichés par ligne, puis « et X autres ».
export const MAX_NOMS = 3;
// Série de victoires minimale pour citer un record du mois (les records
// repartent de zéro le 1er : en début de mois, une série de 1 est déjà un
// record).
export const SEUIL_SERIE = 3;
// Records en points (Blackjack, Gobelet) : pas cités la première semaine du
// mois (mois commencé depuis moins de 7 jours au moment du récap), pour la
// même raison.
const PREMIERE_SEMAINE_MS = 7 * 24 * 3600 * 1000;
// Une nouveauté est annoncée une seule fois, au premier récap publié dans ce
// délai après son lancement (une semaine trop calme n'est pas publiée).
const DELAI_NOUVEAUTE_MS = 30 * 24 * 3600 * 1000;

// Mini-jeux du « premier à trouver » (Pêle-mêle : premier à trouver tous
// les mots, voir completsPeleMele()). Noms sans emoji, affichés entre
// parenthèses.
export const NOMS_MINI_JEUX = {
  frame: "Trouve le film",
  synopsis: "Synopsis éclaté",
  concept: "Concept",
  zoom: "Zoom truc",
  zoom2: "Zoom logo",
  platpays: "Plat Pays",
  trivia: "Trivia",
  triviageek: "Trivia Geek",
  intrus: "L'Intrus du Pokédex",
  sekoidon: "Sékoidon",
  pelemele: "Pêle-mêle",
};

// Nouveautés hors alternance des mini-jeux (jeu quotidien, duel, jeu
// spécial) : une entrée par lancement, `date` = jour du lancement. Les
// nouveaux mini-jeux des paires (REMPLACEMENTS de refonte.js) sont ajoutés
// d'eux-mêmes (nouveautesMiniJeux()).
export const NOUVEAUTES = [
  { cle: "pokedex", date: "2026-12-01T07:00:00Z", texte: "📕 Le **Pokédex** est arrivé : attrape des Pokémon chaque jour et complète ta collection !" },
];

const CLE_NOUVEAUTES_ANNONCEES = "recapsemaine:nouveautes";
const CLE_DERNIERE_SEMAINE = "recapsemaine:derniere";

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

// ── Fonctions pures ───────────────────────────────────────────────

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** « A », « A et B », « A, B et C », « A, B, C et 2 autres ». */
export function listeNoms(noms, max = MAX_NOMS) {
  const affiches = noms.slice(0, max);
  const reste = noms.length - affiches.length;
  if (reste > 0) return `${affiches.join(", ")} et ${pluriel(reste, "autre")}`;
  if (affiches.length <= 1) return affiches.join("");
  return `${affiches.slice(0, -1).join(", ")} et ${affiches.at(-1)}`;
}

const dansLaSemaine = (iso, { debut, fin }) => {
  const t = new Date(iso ?? NaN).getTime();
  return t >= debut.getTime() && t <= fin.getTime();
};

/** Nouveaux mini-jeux des paires (remplacements), datés du début de leur
 * saison, seulement s'ils sont prêts. */
export function nouveautesMiniJeux() {
  return Object.entries(REMPLACEMENTS).flatMap(([groupe, liste]) =>
    liste
      .filter((r) => REFONTE_PRETS.has(r.nouveau))
      .map((r) => {
        const titre = WEEKLY_GAMES.find((g) => g.key === r.nouveau)?.title ?? r.nouveau;
        return {
          cle: `minijeu:${r.nouveau}`,
          date: getSeasonBoundsById(r.saison).start.toISOString(),
          texte: `Nouveau mini-jeu dans ${groupLabel(groupe, r.saison)} : **${titre}** !`,
        };
      }),
  );
}

/** Nouveautés lancées depuis moins de DELAI_NOUVEAUTE_MS et pas encore
 * annoncées. */
export function nouveautesAAnnoncer(liste, annoncees, now) {
  return liste.filter((n) => {
    const t = new Date(n.date).getTime();
    return t <= now.getTime() && now.getTime() - t <= DELAI_NOUVEAUTE_MS && !annoncees.has(n.cle);
  });
}

/** Premier à trouver chaque manche publiée dans la semaine, regroupé par
 * joueur : [{ pseudo, jeux: [nom] }], du plus de premières places au moins.
 * `resultats` : entrées archivées ({ jeu, gameId, postedAt, discordId,
 * pseudo, score, solvedAt }) ; seule une réponse juste (score > 0) compte. */
export function plusRapides(resultats, semaine) {
  const premiers = new Map(); // jeu:gameId → entrée
  for (const r of resultats) {
    if (!NOMS_MINI_JEUX[r.jeu] || !(Number(r.score) > 0) || !r.solvedAt || !dansLaSemaine(r.postedAt, semaine)) continue;
    const cle = `${r.jeu}:${r.gameId}`;
    const actuel = premiers.get(cle);
    if (!actuel || new Date(r.solvedAt) < new Date(actuel.solvedAt)) premiers.set(cle, r);
  }
  const parJoueur = new Map();
  const ordonnes = [...premiers.values()].sort((a, b) => new Date(a.postedAt) - new Date(b.postedAt));
  for (const r of ordonnes) {
    if (!parJoueur.has(r.discordId)) parJoueur.set(r.discordId, { pseudo: r.pseudo || "Inconnu", jeux: [] });
    parJoueur.get(r.discordId).jeux.push(NOMS_MINI_JEUX[r.jeu]);
  }
  // Tri stable : à égalité, ordre de publication des manches.
  return [...parJoueur.values()].sort((a, b) => b.jeux.length - a.jeux.length);
}

/** Pêle-mêle : seuls les joueurs ayant trouvé tous les mots de la manche
 * en cours comptent (leur heure `solvedAt` = dernier mot trouvé = fin). Le
 * nombre de mots (`totalValidWords`) n'existe que dans l'état de la manche
 * en cours, celle de la semaine le dimanche ; une manche plus ancienne n'a
 * pas de premier. */
export function completsPeleMele(resultats, state) {
  if (!state?.gameId || !(state.totalValidWords > 0)) return [];
  return resultats.filter(
    (r) => String(r.gameId) === String(state.gameId) && String(r.reponse ?? "").split(", ").filter(Boolean).length >= state.totalValidWords,
  );
}

/** Records du mois des duels établis dans la semaine (et toujours en
 * place), séries de moins de SEUIL_SERIE victoires exclues, records en
 * points exclus la première semaine du mois. */
export function recordsDeLaSemaine(records, semaine) {
  const premiereSemaine = semaine.fin.getTime() - getCurrentSeasonBounds(semaine.fin).start.getTime() < PREMIERE_SEMAINE_MS;
  return records
    .filter(({ record: r }) => {
      if (!r || !dansLaSemaine(r.at, semaine)) return false;
      return r.points != null ? !premiereSemaine : r.serie >= SEUIL_SERIE;
    })
    .map(({ nom, precision, record: r }) => {
      const valeur = r.points != null ? pluriel(r.points, "pt") : `${r.serie} d'affilée`;
      return `${r.username || "Inconnu"} (${[nom, precision].filter(Boolean).join(" ")}, ${valeur})`;
    });
}

/** Légendaires attrapés, regroupés par joueur : « Pseudo (Mewtwo, Électhor) »,
 * du plus de légendaires au moins. */
export function legendairesParJoueur(evenements, nomPokemon) {
  const parJoueur = new Map();
  for (const e of evenements) {
    if (e.type !== "legendaire") continue;
    if (!parJoueur.has(e.discordId)) parJoueur.set(e.discordId, { pseudo: e.username || "Inconnu", noms: [] });
    const noms = parJoueur.get(e.discordId).noms;
    const nom = nomPokemon(e.id);
    if (!noms.includes(nom)) noms.push(nom);
  }
  return [...parJoueur.values()].sort((a, b) => b.noms.length - a.noms.length).map((j) => `${j.pseudo} (${j.noms.join(", ")})`);
}

const JOURS = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "Europe/Paris" });

/** Ligne de Cache-cache, null si sa manche n'a pas été publiée dans la
 * semaine. */
export function ligneCacheCache(state, semaine) {
  if (!state || !dansLaSemaine(state.startedAt, semaine)) return null;
  if (!state.trouve) return "🫣 Cache-cache : Kévina n'a pas encore été trouvée";
  const jour = JOURS.format(new Date(state.trouve.at));
  return `🫣 Cache-cache : Kévina trouvée ${jour} en ${pluriel(state.trouve.essais, "essai")}`;
}

/** Texte du récap (description d'embed), null si la semaine compte moins de
 * MIN_JOUEURS joueurs. */
export function construireRecap({ joueurs, manches, victoires, nouveautes = [], rapides = [], cachecache = null, records = [], legendaires = [], passeports = [], salonJeux = null }) {
  if (joueurs < MIN_JOUEURS) return null;
  const chiffres = [manches > 0 && pluriel(manches, "manche") + " de mini-jeux", victoires > 0 && `${pluriel(victoires, "victoire")} en duel`].filter(Boolean);
  const blocs = [
    `# 🎲 La semaine des jeux\n**${joueurs} joueurs** cette semaine${chiffres.length ? ` : ${chiffres.join(" et ")}` : ""}.`,
  ];
  if (nouveautes.length) {
    blocs.push(`## 🆕 ${nouveautes.length > 1 ? "Nouveautés" : "Nouveauté"}\n${nouveautes.map((n) => `- ${n.texte}`).join("\n")}`);
  }
  const faits = [
    rapides.length && `⚡ Les plus rapides : ${listeNoms(rapides.map((r) => `${r.pseudo} (${r.jeux.join(", ")})`))}`,
    cachecache,
    records.length && `🔥 Records du mois : ${listeNoms(records)}`,
    legendaires.length && `🐉 Légendaires : ${listeNoms(legendaires)}`,
    passeports.length && `🛂 Passeports complets : ${listeNoms(passeports)}`,
  ].filter(Boolean);
  if (faits.length) blocs.push(`## ✨ Faits marquants\n${faits.map((f) => `- ${f}`).join("\n")}`);
  const salon = salonJeux ? `<#${salonJeux}>` : "#mini-jeux";
  // Rôle MINI-JEUX : salon des rôles du serveur (pas « Salons et rôles »), sans lien.
  blocs.push(`Viens jouer dans ${salon} (rôle MINI-JEUX dans le salon « Rôles-et-notifs »).`);
  return blocs.join("\n\n");
}

// ── Lecture des données ───────────────────────────────────────────

// Jours de jeu du Pokédex de la semaine : celui de la publication du jour et
// les 6 précédents, si le Pokédex a publié cette semaine.
async function donneesPokedex(semaine) {
  const state = await lirePokedex("public");
  if (!state?.jour || !dansLaSemaine(state.publishedAt, semaine)) return { joueurs: [], evenements: [], nomPokemon: String };
  const jours = [];
  for (let j = Math.max(1, state.jour - 6); j <= state.jour; j++) jours.push(j);
  const [joueursParJour, evenementsParJour, { index }] = await Promise.all([
    Promise.all(jours.map((j) => lireJoueursDuJour("public", j))),
    Promise.all(jours.map((j) => lireEvenements("public", j))),
    loadPokedex(),
  ]);
  return { joueurs: joueursParJour.flat(), evenements: evenementsParJour.flat(), nomPokemon: (id) => index.nom(id) };
}

// Réponses archivées des mini-jeux où « le premier à trouver » a un sens.
async function resultatsMiniJeux() {
  const jeux = WEEKLY_GAMES.filter((g) => NOMS_MINI_JEUX[g.key]);
  const [parJeu, etatPeleMele] = await Promise.all([
    Promise.all(jeux.map((g) => g.fetch().catch(() => []))),
    lirePeleMele().catch(() => null),
  ]);
  return jeux.flatMap((g, i) => {
    const resultats = g.key === "pelemele" ? completsPeleMele(parJeu[i], etatPeleMele) : parJeu[i];
    return resultats.map((r) => ({ ...r, jeu: g.key }));
  });
}

async function pseudosPasseports(ids) {
  const noms = await Promise.all(ids.map((id) => resolveDiscordUsername(id).catch(() => null)));
  return noms.map((n) => n || "Inconnu");
}

/** Données du récap de la semaine de `now`, et clés des nouveautés à
 * marquer comme annoncées après publication. */
export async function collecterRecap(now = new Date()) {
  const semaine = { debut: debutSemaine(now), fin: now };
  const [hebdo, pokedex, resultats, cachecache, records, annoncees] = await Promise.all([
    lireHebdo(semaineDe(now)),
    donneesPokedex(semaine),
    resultatsMiniJeux(),
    lireCacheCache(),
    lireRecordsDuels(now),
    getRedis().smembers(CLE_NOUVEAUTES_ANNONCEES),
  ]);
  const nouveautes = nouveautesAAnnoncer([...nouveautesMiniJeux(), ...NOUVEAUTES], new Set(annoncees ?? []), now);
  return {
    semaine: semaineDe(now),
    nouveautesCles: nouveautes.map((n) => n.cle),
    donnees: {
      joueurs: new Set([...hebdo.joueurs, ...pokedex.joueurs]).size,
      manches: hebdo.manches,
      victoires: hebdo.victoires,
      nouveautes,
      rapides: plusRapides(resultats, semaine),
      cachecache: ligneCacheCache(cachecache, semaine),
      records: recordsDeLaSemaine(records, semaine),
      legendaires: legendairesParJoueur(pokedex.evenements, pokedex.nomPokemon),
      passeports: await pseudosPasseports(hebdo.passeports),
    },
  };
}

/** Semaine du dernier récap publié dans le salon général. */
export async function lireDerniereSemaine() {
  const v = await getRedis().get(CLE_DERNIERE_SEMAINE);
  return v == null ? null : String(v);
}

/** Après une publication dans le salon général : semaine publiée et
 * nouveautés annoncées. */
export async function noterPublication(semaine, nouveautesCles) {
  const pipeline = getRedis().pipeline().set(CLE_DERNIERE_SEMAINE, semaine);
  if (nouveautesCles.length) pipeline.sadd(CLE_NOUVEAUTES_ANNONCEES, ...nouveautesCles);
  await pipeline.exec();
}
