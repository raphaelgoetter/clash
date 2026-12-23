// ============================================================
// recapSemaine.js — Récap hebdomadaire des jeux de Kévina, posté le
// dimanche soir dans le salon général (voir « Récap hebdomadaire » dans
// jeux/docs/mini-jeux.md).
//
// Semaine : du lundi minuit (heure de Paris) jusqu'à la publication.
// Message court, destiné aux membres qui ne jouent pas encore : chiffres de
// la semaine (écart avec la semaine précédente), nouveautés, faits marquants (une ligne par catégorie, au plus
// MAX_NOMS noms puis « et X autres »). Pseudos en texte, jamais de mention.
//
// collecterRecap() lit les données (lecture seule) ; construireRecap() est
// pure et construit le texte.
// ============================================================

import { Redis } from "@upstash/redis";
import { resolveDiscordUsername } from "@clash/commun/discordUsers.js";
import { debutSemaine, getSeasonBoundsById, semaineDe } from "./saison.js";
import { lireHebdo } from "./passeport.js";
import { lireRecordsDuels } from "./recordsDuels.js";
import { WEEKLY_GAMES } from "./miniJeuxStats.js";
import { REFONTE_PRETS, REMPLACEMENTS, groupLabel } from "./refonte.js";
import { readState as lireCacheCache } from "./cachecache.js";
import { readState as lirePeleMele } from "./pelemele.js";
import { loadPokedex, readState as lirePokedex, lireEvenements, lireJoueursDuJour } from "./pokedex.js";
import { INFO_SKIN } from "./pokedexRules.js";
import { EMOJI_INSCRIPTION, lienInscription } from "./notification.js";

// En dessous, pas de récap : un salon général qui affiche une semaine vide
// donnerait l'image de jeux abandonnés.
export const MIN_JOUEURS = 3;
// Noms affichés par ligne, puis « et X autres ».
export const MAX_NOMS = 3;
// Série de victoires minimale pour citer un record du mois (les records
// repartent de zéro le 1er : en début de mois, une série de 1 est déjà un
// record).
export const SEUIL_SERIE = 3;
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
  yeux: "Dans les yeux",
  pelemele: "Pêle-mêle",
};

// Duels, par clé du registre de la semaine (noterDuelJoue()) : nom affiché.
export const NOMS_DUELS = {
  blackjack: "Blackjack",
  gobelet: "Gobelet",
  grille: "Bang!",
  quatre: "Quatre à la suite",
  punto: "Punto",
  frise: "Frise",
  potato: "Potato",
  bac: "Petit Bac",
  pendu: "Pendu",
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
 * place), séries de moins de SEUIL_SERIE victoires exclues, comptés par
 * joueur : « Pseudo (3 records) », du plus de records au moins. */
export function recordsDeLaSemaine(records, semaine) {
  const parJoueur = new Map();
  for (const { record: r } of records) {
    if (!r || !dansLaSemaine(r.at, semaine) || (r.points == null && !(r.serie >= SEUIL_SERIE))) continue;
    const cle = r.discordId ?? r.username;
    if (!parJoueur.has(cle)) parJoueur.set(cle, { pseudo: r.username || "Inconnu", n: 0 });
    parJoueur.get(cle).n++;
  }
  // Tri stable : à égalité, ordre de RECORDS_DUELS.
  return [...parJoueur.values()].sort((a, b) => b.n - a.n).map((j) => `${j.pseudo} (${pluriel(j.n, "record")})`);
}

/** Duels le plus et le moins joués de la semaine, parmi ceux joués au moins
 * une fois : { plus: { nom, parties }, moins: { nom, parties } | null } (moins
 * null s'il n'y a qu'un duel joué), null sans duel. À égalité, ordre de
 * NOMS_DUELS. */
export function duelsExtremes(duelsParJeu = {}) {
  const joues = Object.entries(NOMS_DUELS)
    .map(([cle, nom]) => ({ nom, parties: Number(duelsParJeu[cle]) || 0 }))
    .filter((d) => d.parties > 0);
  if (!joues.length) return null;
  const tries = [...joues].sort((a, b) => b.parties - a.parties);
  return { plus: tries[0], moins: tries.length > 1 ? tries.at(-1) : null };
}

/** Skins du Pokédex gagnés, regroupés par joueur : « Pseudo (🌈 Mewtwo,
 * 👑 Pikachu) », du plus de skins au moins. */
export function skinsParJoueur(evenements, nomPokemon) {
  const parJoueur = new Map();
  for (const e of evenements) {
    if (e.type !== "skin" || !INFO_SKIN[e.skin]) continue;
    if (!parJoueur.has(e.discordId)) parJoueur.set(e.discordId, { pseudo: e.username || "Inconnu", skins: [] });
    const skins = parJoueur.get(e.discordId).skins;
    const texte = `${INFO_SKIN[e.skin].emoji} ${nomPokemon(e.id)}`;
    if (!skins.includes(texte)) skins.push(texte);
  }
  return [...parJoueur.values()].sort((a, b) => b.skins.length - a.skins.length).map((j) => `${j.pseudo} (${j.skins.join(", ")})`);
}

/** Écart avec la semaine précédente : « (+3) », « (-5) », « (=) » ; vide
 * sans semaine précédente. */
export function ecart(n, avant) {
  if (avant == null) return "";
  const d = n - avant;
  return ` (${d > 0 ? "+" : ""}${d === 0 ? "=" : d})`;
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
 * MIN_JOUEURS joueurs. `precedente` : { joueurs, manches, duels } de la
 * semaine d'avant (écarts entre parenthèses), null si inconnue. */
export function construireRecap({ joueurs, manches, duels, precedente = null, duelsParJeu = {}, nouveautes = [], rapides = [], cachecache = null, records = [], skins = [], passeports = [], salonJeux = null, inscription = lienInscription() }) {
  if (joueurs < MIN_JOUEURS) return null;
  const chiffres = [
    manches > 0 && `${pluriel(manches, "participation")} aux mini-jeux${ecart(manches, precedente?.manches)}`,
    duels > 0 && `${pluriel(duels, "duel")} ${duels > 1 ? "joués" : "joué"}${ecart(duels, precedente?.duels)}`,
  ].filter(Boolean);
  const blocs = [
    `# 🎲 La semaine des jeux\n**${joueurs} joueurs** cette semaine${ecart(joueurs, precedente?.joueurs)}${chiffres.length ? ` : ${chiffres.join(" et ")}` : ""}.`,
  ];
  if (nouveautes.length) {
    blocs.push(`## 🆕 ${nouveautes.length > 1 ? "Nouveautés" : "Nouveauté"}\n${nouveautes.map((n) => `- ${n.texte}`).join("\n")}`);
  }
  const extremes = duelsExtremes(duelsParJeu);
  const partiesDe = (d) => `${d.nom} (${pluriel(d.parties, "partie")})`;
  const faits = [
    extremes && `⚔️ Duel le plus joué : ${partiesDe(extremes.plus)}${extremes.moins ? `, le moins joué : ${partiesDe(extremes.moins)}` : ""}`,
    rapides.length && `⚡ Les plus rapides : ${listeNoms(rapides.map((r) => `${r.pseudo} (${r.jeux.join(", ")})`))}`,
    cachecache,
    // Entrées courtes et au plus une par record (RECORDS_DUELS) : toutes citées.
    records.length && `🔥 Records du mois : ${listeNoms(records, Infinity)}`,
    skins.length && `🎨 Skins : ${listeNoms(skins)}`,
    passeports.length && `🛂 Passeports complets : ${listeNoms(passeports)}`,
  ].filter(Boolean);
  if (faits.length) blocs.push(`## ✨ Faits marquants\n${faits.map((f) => `- ${f}`).join("\n")}`);
  const salon = salonJeux ? `<#${salonJeux}>` : "#mini-jeux";
  // Liste d'inscrits si configurée, sinon rôle MINI-JEUX : salon des rôles du
  // serveur (pas « Salons et rôles »), sans lien.
  blocs.push(
    inscription
      ? `Viens jouer dans ${salon} (inscription : réaction ${EMOJI_INSCRIPTION} sur [ce message](${inscription})).`
      : `Viens jouer dans ${salon} (rôle MINI-JEUX dans le salon « Rôles-et-notifs »).`,
  );
  return blocs.join("\n\n");
}

// ── Lecture des données ───────────────────────────────────────────

// Jours de jeu du Pokédex de la semaine : celui de la publication du jour et
// les 6 précédents, si le Pokédex a publié cette semaine ; joueurs de la
// semaine précédente : les 7 jours d'avant.
async function donneesPokedex(semaine) {
  const state = await lirePokedex("public");
  if (!state?.jour || !dansLaSemaine(state.publishedAt, semaine)) return { joueurs: [], joueursPrecedents: [], evenements: [], nomPokemon: String };
  const jours = (de, a) => Array.from({ length: Math.max(0, a - Math.max(1, de) + 1) }, (_, i) => Math.max(1, de) + i);
  const semaineJours = jours(state.jour - 6, state.jour);
  const precedents = jours(state.jour - 13, state.jour - 7);
  const [joueursParJour, joueursPrecedents, evenementsParJour, { index }] = await Promise.all([
    Promise.all(semaineJours.map((j) => lireJoueursDuJour("public", j))),
    Promise.all(precedents.map((j) => lireJoueursDuJour("public", j))),
    Promise.all(semaineJours.map((j) => lireEvenements("public", j))),
    loadPokedex(),
  ]);
  return { joueurs: joueursParJour.flat(), joueursPrecedents: joueursPrecedents.flat(), evenements: evenementsParJour.flat(), nomPokemon: (id) => index.nom(id) };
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
  const semainePrecedente = semaineDe(new Date(semaine.debut.getTime() - 1));
  const [hebdo, hebdoPrecedent, pokedex, resultats, cachecache, records, annoncees] = await Promise.all([
    lireHebdo(semaineDe(now)),
    lireHebdo(semainePrecedente),
    donneesPokedex(semaine),
    resultatsMiniJeux(),
    lireCacheCache(),
    lireRecordsDuels(now),
    getRedis().smembers(CLE_NOUVEAUTES_ANNONCEES),
  ]);
  // Registre de la semaine précédente vide (expiré ou absent) : pas d'écart.
  const joueursPrecedents = new Set([...hebdoPrecedent.joueurs, ...pokedex.joueursPrecedents]).size;
  const precedente = joueursPrecedents > 0 ? { joueurs: joueursPrecedents, manches: hebdoPrecedent.manches, duels: hebdoPrecedent.duels } : null;
  const nouveautes = nouveautesAAnnoncer([...nouveautesMiniJeux(), ...NOUVEAUTES], new Set(annoncees ?? []), now);
  return {
    semaine: semaineDe(now),
    nouveautesCles: nouveautes.map((n) => n.cle),
    donnees: {
      joueurs: new Set([...hebdo.joueurs, ...pokedex.joueurs]).size,
      manches: hebdo.manches,
      duels: hebdo.duels,
      precedente,
      duelsParJeu: hebdo.duelsParJeu,
      nouveautes,
      rapides: plusRapides(resultats, semaine),
      cachecache: ligneCacheCache(cachecache, semaine),
      records: recordsDeLaSemaine(records, semaine),
      skins: skinsParJoueur(pokedex.evenements, pokedex.nomPokemon),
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
