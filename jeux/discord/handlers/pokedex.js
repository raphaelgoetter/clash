// ============================================================
// pokedex.js — Handlers Discord du Pokédex (jeu quotidien de collection).
// Publication une fois par jour (postPokedex, appelée uniquement par
// jeux/scripts/postPokedex.js) : récap de la veille, top, marché du jour.
// Le bouton Jouer ouvre le panneau privé (éphémère) : Capturer, Chance,
// Transformer, Marché, Collection. `/pokemon` : vitrine publique du joueur.
// Règles : jeux/docs/jeux-speciaux.md, section « Pokédex ».
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import {
  loadPokedex,
  readState,
  writeState,
  readJoueur,
  estPerdu,
  lireJoueursActifs,
  lireEvenements,
  enregistrerClassement,
  lireClassement,
  compteurJour,
  trouvaillesDuJour,
  reserverMajCompteur,
  lireCompteurAffiche,
  noterCompteurAffiche,
  actionCapturer,
  actionChance,
  actionTransformer,
  actionEchanger,
  actionEchangerJoueur,
  actionFavori,
  actionCadeau,
  lireOffresEchange,
  effacerEchangesVus,
  echangesPasses,
  jouerPnj,
  codeEspace,
  lireGalerie,
  lireJoueursDuJour,
  actionTirage,
  actionCadeauSkin,
} from "../../services/pokedex.js";
import {
  RARETES,
  RARETES_RECAP,
  INFO_RARETE,
  TRANSFORMABLES,
  NB_A_COLLECTIONNER,
  ID_SPECIAL,
  rareteSuivante,
  doublesParRarete,
  nouveauJoueur,
  bilan,
  capturesDuJour,
  capturesDemain,
  bonusCollectif,
  prochainPalierCollectif,
  chanceDisponible,
  chanceSurDuJour,
  estJourChance,
  estJourRareGaranti,
  estJourChanceGarantie,
  estJourSkinsAugmentes,
  configSkinsDuJour,
  tirerMarche,
  echangeables,
  echangesActifs,
  serieActuelle,
  titreDresseur,
  favoriDe,
  possede,
  classement,
  memeRang,
  ligneRaretes,
  ligneDoubles,
  ligneManquants,
  estJourLegendaire,
  encoderBits,
  encoderDoubles,
  badgesObtenus,
  compterDetenteurs,
  plusRares,
  INFO_SKIN,
  SKINS,
  skinDe,
  listeSkins,
  encoderSkins,
  estJourCadeau,
  cadeauDisponible,
  dateParis,
  dateDuJour,
  bonusDebut,
  capturesEnPlus,
  trierGalerie,
  tirerElu,
  tirageDisponible,
  cadeauSkinEnAttente,
  GALERIE_PAR_IMAGE,
  GALERIE_IMAGES_MAX,
} from "../../services/pokedexRules.js";
import { encodeCartes, encodeCollection, encodeVitrine, encodeGalerie, MAX_CARTES } from "../../services/pokedexImage.js";
import { heureCron, heureCronParis, formatHeure } from "../../services/horairesCrons.js";
import { cibleNotification } from "../../services/notification.js";
import { rangExAequo } from "@clash/commun/classement.js";
import { versV2 as versV2Commun, IS_COMPONENTS_V2 } from "../composantsV2.js";
import { URL_JEUX } from "../../services/urlJeux.js";

const POKEDEX_COLOR = 0xe3350d;
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const NOMS_PAR_LIGNE_MAX = 15;
const CLASSEMENT_FINAL_MAX = 10;

// Heure de publication en heure de Paris (cron de horairesCrons.js) :
// jamais d'heure en dur dans un texte joueur. Pure.
export const heurePublication = (now = new Date()) => heureCron("pokedex", now);

// Garde-fou anti-double-publication : un jour publié depuis moins de 8 h
// n'est pas clos (cron en retard après une relance manuelle)
export const MIN_HOURS_BETWEEN_CLOSURES = 8;
export function isTooSoonSinceLastClosure(publishedAt, now = Date.now()) {
  if (!publishedAt) return false;
  return (now - new Date(publishedAt).getTime()) / 3_600_000 < MIN_HOURS_BETWEEN_CLOSURES;
}

// ── URLs d'images ─────────────────────────────────────────────────

const urlCartes = (cartes) => `${URL_JEUX}/api/pokedex/cartes?d=${encodeCartes(cartes)}`;
const urlPokeballs = `${URL_JEUX}/api/pokedex/pokeballs`;
const urlVitrine = (vitrine) => `${URL_JEUX}/api/pokedex/vitrine?d=${encodeVitrine(vitrine)}`;
const urlGalerie = (cartes) => `${URL_JEUX}/api/pokedex/galerie?d=${encodeGalerie(cartes)}`;
const urlCollection = (joueur) => `${URL_JEUX}/api/pokedex/collection?d=${encodeCollection({ bits: encoderBits(joueur), doubles: encoderDoubles(joueur), skins: encoderSkins(joueur), nom: joueur.n })}`;

// ── Textes ────────────────────────────────────────────────────────

// « Pikachu 🌈 » : Pokémon suivi de l'emoji de son skin
const nomSkin = (index, { id, skin }) => `${index.nom(id)} ${INFO_SKIN[skin]?.emoji ?? ""}`.trim();

const nomRarete = (index, id) => `${INFO_RARETE[index.rarete(id)]?.emoji ?? ""} ${index.nom(id)}`.trim();

function listeNoms(noms) {
  const vus = noms.slice(0, NOMS_PAR_LIGNE_MAX);
  const reste = noms.length - vus.length;
  return reste > 0 ? `${vus.join(", ")} et ${pluriel(reste, "autre")}` : vus.join(", ");
}

// Échanges du récap : ceux qui concernent le top (pseudos de `top`) seulement,
// les autres comptés ; tous sans `top`
function ligneEchanges(echanges, top) {
  const vus = top ? echanges.filter((e) => top.has(e.username) || top.has(e.avec)) : echanges;
  const reste = echanges.length - vus.length;
  if (!vus.length) return `🤝 ${pluriel(reste, "échange")}`;
  const noms = vus.map((e) => `${e.username} ⇄ ${e.avec}`);
  return `🤝 Échanges : ${reste > 0 ? `${noms.join(", ")} et ${pluriel(reste, "autre")}` : listeNoms(noms)}`;
}

// Récap public de la veille (pseudos en texte, jamais de mention) ; `top` :
// pseudos du top du classement, seuls échanges détaillés
export function lignesRecap(evenements, index, top = null) {
  const lignes = [];
  // Skins : les Dorés d'abord
  const skins = evenements.filter((e) => e.type === "skin" && INFO_SKIN[e.skin]).sort((a, b) => SKINS.indexOf(b.skin) - SKINS.indexOf(a.skin));
  if (skins.length) lignes.push(`🎨 Nouveaux skins : ${listeNoms(skins.map((e) => `${e.username} (${nomSkin(index, e)})`))}`);
  const legendaires = evenements.filter((e) => e.type === "legendaire");
  if (legendaires.length) lignes.push(`🟡 Nouveaux légendaires : ${listeNoms(legendaires.map((e) => `${e.username} (${index.nom(e.id)})`))}`);
  for (const r of RARETES_RECAP) {
    const completes = evenements.filter((e) => e.type === "complete" && e.rarete === r);
    if (completes.length) lignes.push(`${INFO_RARETE[r].emoji} Collection ${INFO_RARETE[r].nom} complète : ${listeNoms(completes.map((e) => e.username))}`);
  }
  for (const [p, emoji] of [[50, "🎉"], [100, "💯"], [140, "🔥"]]) {
    const paliers = evenements.filter((e) => e.type === "palier" && e.valeur === p);
    if (paliers.length) lignes.push(`${emoji} ${p}/${NB_A_COLLECTIONNER} : ${listeNoms(paliers.map((e) => e.username))}`);
  }
  const presque = evenements.filter((e) => e.type === "presque");
  if (presque.length) lignes.push(`⏳ Plus qu'un Pokémon : ${listeNoms(presque.map((e) => e.username))}`);
  const echanges = evenements.filter((e) => e.type === "echange");
  if (echanges.length) lignes.push(ligneEchanges(echanges, top));
  return lignes;
}

// Collections perdues depuis la veille : joueurs du classement figé du jour
// d'avant (`veille`) absents des actifs (`actifs` : [{ discordId }]) ; null
// sans perte ou sans classement enregistré
export function ligneCollectionsPerdues(veille, actifs) {
  if (!veille?.length) return null;
  const ids = new Set(actifs.map((a) => String(a.discordId)));
  const noms = veille.filter((e) => !ids.has(String(e.discordId))).map((e) => e.username);
  if (!noms.length) return null;
  return `💨 ${noms.length > 1 ? "Collections perdues" : "Collection perdue"} : ${listeNoms(noms)}`;
}

// Classement des joueurs actifs
async function classementActifs(espace) {
  const { index } = await loadPokedex();
  const actifs = await lireJoueursActifs(espace);
  const entrees = actifs.map(({ discordId, joueur }) => {
    const b = bilan(joueur, index);
    const favori = favoriDe(joueur);
    return { discordId, username: joueur.n || "Collectionneur", total: b.total, legendaires: b.parRarete.legendaire.a, joueur, titre: titreDresseur(b), favori: favori ? index.nom(favori) : null };
  });
  return classement(entrees);
}

// « 1\. 👑 Pseudo ⭐ Mewtwo : 141/150 (🟡 3) » : point échappé (ex aequo
// conservés), emoji du titre de dresseur et favori s'il y en a un
export function lignesTop(ranking, limite) {
  return ranking
    .slice(0, limite)
    .map(
      (r, i, l) =>
        `${rangExAequo(l, i, memeRang)}\\. ${r.titre ? `${r.titre.emoji} ` : ""}${r.username}${r.favori ? ` ⭐ ${r.favori}` : ""} : ${r.total}/${NB_A_COLLECTIONNER}${r.legendaires ? ` (🟡 ${r.legendaires})` : ""}`,
    );
}

// « 🔥 Série : 5 jours (record : 12 jours) » ; record seulement s'il dépasse
// la série en cours ; null sans aucune série
export function ligneSerie(joueur, jour) {
  const n = serieActuelle(joueur, jour);
  const record = joueur.sm ?? 0;
  if (!n && !record) return null;
  return `🔥 Série : ${pluriel(n, "jour")}${record > n ? ` (record : ${pluriel(record, "jour")})` : ""}`;
}

// Pokémon offert au palier de série (`recompenseSerie()`), dans la réponse à la capture
export const ligneRecompenseSerie = (serie, id, index) => `🔥 **Série de ${serie} jours : tu reçois ${index.nom(id)}, qui te manquait !**`;

// « 🍀 Chance : 3 gains sur 4 essais » ; null sans aucun essai
export const ligneChance = (joueur) => (joueur.ce ? `🍀 Chance : ${pluriel(joueur.cg ?? 0, "gain")} sur ${pluriel(joueur.ce, "essai")}` : null);

const nomTitre = (b) => {
  const t = titreDresseur(b);
  return `${t.emoji} ${t.nom}`;
};

// Taux du jour légendaire, pour les textes : « 5 % de légendaires au lieu de 1 % »
const tauxJourLegendaire = (config) => `${config.jour_legendaire.legendaire} % de légendaires au lieu de ${config.poids.legendaire} %`;

// Taux de skins, pour les textes : « Shiny 3 %, Doré 0,5 % »
const tauxSkins = (skins) =>
  SKINS.filter((k) => skins?.[k])
    .map((k) => `${INFO_SKIN[k].nom} ${String(skins[k]).replace(".", ",")} %`)
    .join(", ");

// Jour quelconque de l'événement Skins augmentés, pour en afficher les taux
const tauxSkinsAugmentes = (config) => tauxSkins(configSkinsDuJour(config.skins_augmentes?.jours?.[0], config).skins);

// Événements réguliers : `texte` pour le message du jour (le jour même et la
// veille), `panneau` pour le panneau privé du jour
function evenements(config) {
  return [
    { est: estJourLegendaire, emoji: "🟡", nom: "Jour légendaire", texte: tauxJourLegendaire(config), panneau: `${tauxJourLegendaire(config)} aujourd'hui` },
    {
      est: estJourChance,
      emoji: "🍀",
      nom: "Jour de Chance",
      texte: `le bouton Chance passe à 1 chance sur ${config.jour_chance?.chance_sur} au lieu de 1 sur ${config.chance_sur}`,
      panneau: `1 chance sur ${config.jour_chance?.chance_sur} aujourd'hui`,
    },
    { est: estJourRareGaranti, emoji: "🔵", nom: "Rare garanti", texte: "un Pokémon rare garanti dans ta capture", panneau: "un Pokémon rare garanti dans ta capture du jour" },
    {
      est: estJourChanceGarantie,
      emoji: "💯",
      nom: "Chance 100 %",
      texte: "le bouton Chance donne à coup sûr un Pokémon qui te manque",
      panneau: "ta Chance du jour te donne à coup sûr un Pokémon qui te manque",
    },
    {
      est: estJourSkinsAugmentes,
      emoji: "🌈",
      nom: "Skins augmentés",
      texte: `skins ${config.skins_augmentes?.multiplicateur} fois plus fréquents (${tauxSkinsAugmentes(config)})`,
      panneau: `skins ${config.skins_augmentes?.multiplicateur} fois plus fréquents aujourd'hui`,
    },
  ];
}

const evenementsDuJour = (jour, config) => evenements(config).filter((e) => e.est(jour, config));

// Événements du jour de partie en cours, pour `pokedex:status` (« 🍀 Jour de
// Chance », « 🎁 Cadeau de Noël »…), vide sans événement. Pure.
export function nomsEvenementsDuJour(state, config) {
  const noms = evenementsDuJour(state.jour, config).map((e) => `${e.emoji} ${e.nom}`);
  if (estJourCadeau(dateDuJour(state), config)) noms.push("🎁 Cadeau de Noël");
  const debut = bonusDebut(state.jour, state.debut);
  if (debut) noms.push(`🎉 Début de partie (+${pluriel(debut, "capture")})`);
  if (state.jour === config.echanges?.premier) noms.push("🤝 Ouverture des Échanges");
  return noms;
}

// Événements dans le message du jour : `aujourdhui` (titre puis une ligne par
// événement, avant le marché), `demain` (annonce de la veille, après). Pure.
export function lignesEvenements(jour, config) {
  const auj = evenementsDuJour(jour, config);
  return {
    aujourdhui: auj.length ? ["### ✨ Événement du jour !", ...auj.map((e) => `${e.emoji} **${e.nom}** : ${e.texte} !`)] : [],
    demain: evenementsDuJour(jour + 1, config).map((e) => `${e.emoji} Demain : ${e.nom} (${e.texte}) !`),
  };
}

// Cadeau de Noël (événement exceptionnel, `cadeau_noel`) dans le message du
// jour : `date` et `demain`, dates à Paris de cette publication et de la
// suivante. Le premier jour « Joyeux Noël », le dernier un rappel ; la
// veille, une annonce après le marché. Pure.
export function lignesCadeau(date, demain, config) {
  const n = config.cadeau_noel?.manquants;
  if (!estJourCadeau(date, config)) {
    return { aujourdhui: [], demain: estJourCadeau(demain, config) ? [`🎁 Demain : Cadeau de Noël (${n} Pokémon qui te manquent, offerts à chaque collectionneur) !`] : [] };
  }
  const premier = date === config.cadeau_noel.dates[0];
  const encore = estJourCadeau(demain, config) ? ", aujourd'hui ou demain" : "";
  return {
    aujourdhui: premier
      ? ["### 🎁 Joyeux Noël !", `Ton cadeau t'attend : ${n} Pokémon qui te manquent ! Ouvre-le dans ton Pokédex (bouton 🎒 Jouer)${encore}.`]
      : ["### 🎁 Dernier jour pour ton cadeau de Noël !", `Pas encore ouvert ? ${n} Pokémon qui te manquent t'attendent dans ton Pokédex (bouton 🎒 Jouer)${encore} !`],
    demain: [],
  };
}

// Début de partie (`state.debut`, figé au lancement) dans le message du
// jour : bonus du jour avant les événements, celui de demain après le
// marché. Pure.
export function lignesDebut(jour, debut) {
  const auj = bonusDebut(jour, debut);
  const dem = bonusDebut(jour + 1, debut);
  return {
    aujourdhui: auj ? [`### 🎉 Début de partie : +${pluriel(auj, "capture")} pour tous aujourd'hui${dem ? "" : " (dernier jour)"} !`] : [],
    demain: dem ? [`🎉 Demain : +${pluriel(dem, "capture")} pour tous !`] : [],
  };
}

const ligneMarche = (marche, index) => marche.map((id) => nomRarete(index, id)).join(" · ");

// Passage du Marché aux Échanges (jour `echanges.premier`) : annoncé la
// veille et le jour même dans le message du jour. Pure.
export function lignesBasculeEchanges(jour, config) {
  const premier = config.echanges?.premier;
  return {
    aujourdhui: jour === premier ? ["### 🤝 Nouveau : les Échanges !", "Le Marché propose aussi les doubles des autres joueurs, contre un de tes doubles qui leur manque."] : [],
    demain: jour + 1 === premier ? ["🤝 Demain : le Marché s'ouvre aux doubles des autres joueurs !"] : [],
  };
}

// Objectif collectif du pied : « (+1 capture demain à 20) », « (+1 capture
// demain, +2 à 30) », « (+2 captures demain) » ; vide sans palier configuré
function objectifCollectif(joueurs, config) {
  const acquis = bonusCollectif(joueurs, config);
  const prochain = prochainPalierCollectif(joueurs, config);
  if (!prochain) return acquis ? ` (+${pluriel(acquis, "capture")} demain)` : "";
  if (!acquis) return ` (+${pluriel(prochain.captures, "capture")} demain à ${prochain.seuil})`;
  return ` (+${pluriel(acquis, "capture")} demain, +${prochain.captures} à ${prochain.seuil})`;
}

// Pied du message du jour : collectionneurs, légendaires et skins seulement
// s'il y en a eu, objectif collectif
// Heure du reset journalier arrondie aux 10 minutes (cron 8h10 → « 8h10 »,
// 9h10 l'été). Pure.
export const heureReset = (now = Date.now()) => {
  const { h, min } = heureCronParis("pokedex", now);
  const m = Math.round(min / 10) * 10;
  return m === 60 ? formatHeure((h + 1) % 24) : formatHeure(h, m);
};

// `trouvailles` : { legendaires, skins } du jour (trouvaillesDuJour())
export const footerJour = (joueurs, { legendaires = 0, skins = 0 } = {}, config = {}, now = Date.now()) => {
  const compte = pluriel(joueurs, "collectionneur");
  const parties = [compte];
  if (legendaires) parties.push(`${pluriel(legendaires, "légendaire")} attrapé${legendaires > 1 ? "s" : ""}`);
  if (skins) parties.push(`${pluriel(skins, "skin")} trouvé${skins > 1 ? "s" : ""}`);
  const liste = parties.length > 1 ? `${parties.slice(0, -1).join(", ")} et ${parties.at(-1)}` : compte;
  return { text: `🎒 ${liste} aujourd'hui${objectifCollectif(joueurs, config)}. Reset journalier vers ${heureReset(now)}` };
};

// Ligne du récap quand le bonus collectif du jour est acquis
export const ligneCollectif = (collectif) =>
  collectif?.captures ? `🤝 ${pluriel(collectif.joueurs, "collectionneur")} : +${pluriel(collectif.captures, "capture")} pour tous aujourd'hui !` : null;

// ── Boutons publics ───────────────────────────────────────────────

const boutonRegles = { type: 2, style: 2, label: "Règles", emoji: { name: "📖" }, custom_id: "pokedex_regles" };
const boutonJouer = (espace) => ({ type: 2, style: 1, label: "Jouer", emoji: { name: "🎒" }, custom_id: `pokedex_jouer:${codeEspace(espace)}` });
const buildJourComponents = (espace) => [{ type: 1, components: [boutonJouer(espace), boutonRegles] }];

// ── Publication ───────────────────────────────────────────────────

async function discordFetch(chemin, options = {}) {
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");
  return fetchDiscord(`https://discord.com/api/v10${chemin}`, {
    ...options,
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json", ...(options.headers || {}) },
  });
}

export const versV2 = (embeds, components = [], roleId = null) => versV2Commun(embeds, components, roleId, POKEDEX_COLOR);

async function publishAndWriteState(espace, channelId, previousState, { jour, marche, collectif, debut, tirage = null, embeds, components, ping }) {
  if (previousState?.messageId && previousState?.channelId) {
    try {
      const del = await discordFetch(`/channels/${previousState.channelId}/messages/${previousState.messageId}`, { method: "DELETE" });
      if (!del.ok && del.status !== 404) console.warn(`[Pokédex] Échec suppression du message de la veille (${del.status}), publication quand même.`);
    } catch (err) {
      console.warn("[Pokédex] Erreur réseau à la suppression du message de la veille:", err.message);
    }
  }
  const roleId = ping ? await cibleNotification() : null;
  const res = await discordFetch(`/channels/${channelId}/messages`, { method: "POST", body: JSON.stringify(versV2(embeds, components, roleId)) });
  if (!res.ok) throw new Error(`Erreur envoi salon Discord (${res.status}): ${await res.text().catch(() => "")}`);
  const message = await res.json();
  // `roleId` : ping du lancement, gardé pour que les éditions du message
  // (compteur, fin de partie) n'effacent pas la mention et sa notification.
  // `collectif` : { joueurs: collectionneurs de la veille, captures: bonus du jour }
  // `debut` : captures en plus des premiers jours, figées au lancement (`debut_riche`)
  // `tirage` : élu du tirage au sort du jour ({ discordId, username }), null au lancement
  const state = { jour, channelId, messageId: message.id, publishedAt: new Date().toISOString(), pause: false, marche, collectif, debut, tirage, termine: null, embeds, components, roleId };
  await writeState(espace, state);
  return { jour, embeds, message, state };
}

// « 🎲 Tirage au sort : aujourd'hui Pseudo gagne un Pokémon bonus ! »
// (pseudo en texte, jamais de mention)
export const ligneTirage = (tirage) => `🎲 **Tirage au sort** : aujourd'hui **${tirage.username}** gagne un Pokémon bonus !`;

// Publie la présentation et le premier marché (premier lancement), puis
// chaque matin le récap de la veille, le top et le marché du jour. La
// partie s'arrête à la victoire (`termine`) ; `pause` (pokedex:pause)
// suspend le cron, un lancement manuel le relance.
// Hors salon public : espace de clés `pokedex:test:*`, 5 PNJ si `pnj`.
// ⚠️ Ping seulement au lancement, si `isPublic` et sans `noPing` : jamais
// de ping sur le salon de test, quel que soit l'appelant.
export async function postPokedex(
  channelId,
  { dryRun = false, noPing = false, isPublic = false, requireActiveState = false, force = false, pnj = false, now = new Date(), rng = Math.random } = {},
) {
  if (!isPublic) noPing = true;
  const espace = isPublic ? "public" : "test";
  const { config, index } = await loadPokedex();
  const state = await readState(espace);

  if (!state && requireActiveState) return { skipped: true };
  if (state?.termine) return { skipped: true, reason: "termine", termine: state.termine };
  if (state?.pause && requireActiveState) return { skipped: true, reason: "pause" };
  if (state && state.channelId !== channelId) return { wrongChannel: true, activeChannelId: state.channelId };
  if (state && !dryRun && !force && isTooSoonSinceLastClosure(state.publishedAt, now.getTime())) {
    return { skipped: true, reason: "pasEncore", publishedAt: state.publishedAt };
  }

  const marche = tirerMarche(index, config, rng);
  const jour = state ? state.jour + 1 : 1;
  // Bonus collectif du jour : selon les collectionneurs de la veille
  const joueursHier = state ? await compteurJour(espace, state.jour) : 0;
  const collectif = { joueurs: joueursHier, captures: bonusCollectif(joueursHier, config) };
  // Début de partie : la config au lancement, puis la copie de l'état
  const debut = state ? (state.debut ?? null) : (config.debut_riche ?? null);
  const description = [];
  // Classement complet du jour clos (state.jour), figé après publication
  let ranking = null;
  // Tirage au sort : un joueur de la veille (jour clos) gagne un Pokémon bonus
  let tirage = null;
  if (!state) {
    description.push(
      "**Nouveau jeu quotidien !** Attrape les 150 Pokémon de la 1re génération.",
      "Le premier à compléter son Pokédex reçoit Mew et gagne la partie.",
    );
  } else {
    ranking = await classementActifs(espace);
    const pseudosTop = new Set(ranking.slice(0, config.top_recap).map((r) => r.username));
    const perdues = ligneCollectionsPerdues((await lireClassement(espace, state.jour - 1))?.classement, ranking);
    const recap = [ligneCollectif(collectif), ...lignesRecap(await lireEvenements(espace, state.jour), index, pseudosTop), perdues].filter(Boolean);
    if (recap.length) description.push("**📊 Hier**", ...recap, "");
    const top = lignesTop(ranking, config.top_recap);
    if (top.length) description.push("**🏆 Classement général**", ...top, "");
    const elu = tirerElu(await lireJoueursDuJour(espace, state.jour), rng);
    if (elu) {
      tirage = { discordId: elu, username: (await readJoueur(espace, elu))?.n || "Collectionneur" };
      description.push(ligneTirage(tirage), "");
    }
  }
  const evts = lignesEvenements(jour, config);
  const bascule = lignesBasculeEchanges(jour, config);
  const date = dateParis(now.getTime());
  const cadeau = lignesCadeau(date, dateParis(now.getTime() + 24 * 3600 * 1000), config);
  const debutRiche = lignesDebut(jour, debut);
  description.push(...cadeau.aujourdhui, ...debutRiche.aujourdhui, ...evts.aujourdhui, ...bascule.aujourdhui, "### 🛒 Marché du jour", ligneMarche(marche, index));
  const demain = [...cadeau.demain, ...debutRiche.demain, ...evts.demain, ...bascule.demain];
  if (demain.length) description.push("", ...demain);
  const embeds = [
    {
      title: `📕 Pokédex : jour ${jour}`,
      description: description.join("\n"),
      color: POKEDEX_COLOR,
      image: { url: urlCartes(marche.map((id) => ({ id, etat: "neutre" }))) },
      footer: footerJour(0, {}, config),
    },
  ];
  const components = buildJourComponents(espace);
  if (dryRun) return { dryRun: true, jour, embeds, components, marche, collectif, debut, tirage };

  const out = await publishAndWriteState(espace, channelId, state, { jour, marche, collectif, debut, tirage, embeds, components, ping: !state && isPublic && !noPing });
  if (ranking) {
    try {
      await enregistrerClassement(espace, state.jour, ranking, now);
    } catch (err) {
      console.warn("[Pokédex] Échec de l'enregistrement du classement:", err.message);
    }
  }
  if (pnj && !isPublic) {
    const victoires = await jouerPnj(espace, jour, marche, rng, collectif.captures + bonusDebut(jour, debut), date, tirage?.discordId ?? null);
    if (victoires.length) await annoncerVictoire(espace, victoires[0].discordId, victoires[0].joueur);
    else await majCompteur(espace, await readState(espace), { force: true });
  }
  return out;
}

// Met le jeu en pause : le cron ne publie plus, rien n'est effacé
export async function mettreEnPause(espace = "public") {
  const state = await readState(espace);
  if (!state) return false;
  await writeState(espace, { ...state, pause: true });
  return true;
}

// Victoire : fin de partie écrite dans l'état, boutons retirés du message
// du jour, annonce publique avec le récap du jour et le classement final
// (sans ping)
export async function annoncerVictoire(espace, discordId, joueur) {
  const { index } = await loadPokedex();
  const state = await readState(espace);
  if (!state || state.termine) return false;
  const termine = { discordId, username: joueur.n || "Collectionneur", jour: state.jour, at: new Date().toISOString() };
  await writeState(espace, { ...state, termine });
  try {
    await discordFetch(`/channels/${state.channelId}/messages/${state.messageId}`, { method: "PATCH", body: JSON.stringify(versV2(state.embeds ?? [], [], state.roleId)) });
  } catch (err) {
    console.warn("[Pokédex] Échec retrait des boutons du message du jour:", err.message);
  }
  const ranking = await classementActifs(espace);
  const top = lignesTop(ranking, CLASSEMENT_FINAL_MAX);
  // Récap du jour de la victoire : le cron ne publie plus le lendemain
  const pseudosTop = new Set(ranking.slice(0, CLASSEMENT_FINAL_MAX).map((r) => r.username));
  const recap = lignesRecap(await lireEvenements(espace, state.jour), index, pseudosTop);
  const embeds = [
    {
      title: "🏆 Pokédex complet !",
      description: [
        `**${termine.username}** réunit les ${NB_A_COLLECTIONNER} Pokémon au jour ${state.jour} et reçoit **${index.nom(ID_SPECIAL)}** ! La partie est terminée.`,
        "",
        ...(recap.length ? ["**📊 Aujourd'hui**", ...recap, ""] : []),
        "**Classement final**",
        ...top,
      ].join("\n"),
      color: POKEDEX_COLOR,
      image: { url: urlCollection(joueur) },
    },
  ];
  const res = await discordFetch(`/channels/${state.channelId}/messages`, { method: "POST", body: JSON.stringify(versV2(embeds, [])) });
  if (!res.ok) console.warn(`[Pokédex] Échec de l'annonce de victoire (${res.status}).`);
  return true;
}

// ── Interactions ──────────────────────────────────────────────────

// Réponses (éphémères, /pokemon) en Components V2 : l'image s'y affiche
// bien plus grande qu'en embed. Vues écrites comme des embeds, converties ici.
export function enV2(payload) {
  // Déjà en Components V2 (galerie des skins) : tel quel
  if (payload.flags === IS_COMPONENTS_V2) return payload;
  const { content = "", embeds = [], components = [] } = payload;
  if (embeds.length) return versV2(embeds, components);
  return { flags: IS_COMPONENTS_V2, components: [{ type: 10, content: content || "…" }, ...components] };
}

async function patchOriginal(webhookUrl, payload) {
  if (!webhookUrl) return;
  try {
    const res = await fetchDiscord(`${webhookUrl}/messages/@original`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(enV2(payload)) });
    if (!res.ok) console.error(`[Pokédex] PATCH refusé (${res.status}) :`, (await res.text().catch(() => "")).slice(0, 300));
  } catch (err) {
    console.error("[Pokédex] Échec PATCH:", err.message);
  }
}

const messageSeul = (content) => ({ content, embeds: [], components: [] });

// Partie jouable : renvoie l'état, ou null après avoir répondu au joueur
async function etatJouable(webhookUrl, espace) {
  const state = await readState(espace);
  if (!state) {
    await patchOriginal(webhookUrl, messageSeul("Le Pokédex n'a pas encore commencé."));
    return null;
  }
  if (state.termine) {
    await patchOriginal(webhookUrl, messageSeul(`La partie est terminée : ${state.termine.username} a complété le Pokédex.`));
    return null;
  }
  return state;
}

// Compteur du message public (pied), lu par SCARD. Le nombre affiché est
// noté : un compteur déjà à jour n'est pas réédité. Après une action qui
// change le pied (capture, Chance, échange : une fois par jour et par
// joueur), `limiter: false` édite sans attendre. Les rattrapages (ouverture
// du panneau, /pokemon) passent par le limiteur : un PATCH toutes les 30 s
// au plus par jour. ⚠️ Une capture soumise au limiteur serait sautée juste
// après le rattrapage de l'ouverture du panneau, laissant le pied en retard
// d'un joueur. `force` (PNJ du cron) réédite même un pied à jour.
export async function majCompteur(espace, state, { force = false, limiter = true } = {}) {
  if (!state?.embeds?.length || !state.messageId || state.termine) return false;
  const [joueurs, trouvailles, { config }] = await Promise.all([compteurJour(espace, state.jour), trouvaillesDuJour(espace, state.jour), loadPokedex()]);
  const footer = footerJour(joueurs, trouvailles, config);
  if (!force && footer.text === ((await lireCompteurAffiche(espace, state.jour)) ?? footerJour(0, {}, config).text)) return false;
  if (!force && limiter && !(await reserverMajCompteur(espace, state.jour))) return false;
  const embeds = state.embeds.map((e, i) => (i === state.embeds.length - 1 ? { ...e, footer } : e));
  try {
    const res = await discordFetch(`/channels/${state.channelId}/messages/${state.messageId}`, { method: "PATCH", body: JSON.stringify(versV2(embeds, state.components ?? [], state.roleId)) });
    if (res.ok) await noterCompteurAffiche(espace, state.jour, footer.text);
    else console.warn(`[Pokédex] Échec mise à jour du compteur (${res.status}).`);
  } catch (err) {
    console.warn("[Pokédex] Erreur réseau à la mise à jour du compteur:", err.message);
  }
  return true;
}

// ── Panneau privé (éphémère) ──────────────────────────────────────

const cust = (action, espace, suite = "") => `pokedex_${action}:${codeEspace(espace)}${suite ? `:${suite}` : ""}`;

function boutonsPanneau(espace, state, joueur, b, config, index) {
  const nb = capturesDuJour(joueur, state.jour, config, capturesEnPlus(state));
  // Cadeau de Noël : en tête tant qu'il n'est pas ouvert, absent ensuite
  const cadeau = cadeauDisponible(joueur, dateDuJour(state), config)
    ? [{ type: 2, style: 3, label: "Cadeau", emoji: { name: "🎁" }, custom_id: cust("cadeau", espace) }]
    : [];
  const actions = [
    ...cadeau,
    { type: 2, style: 3, label: nb ? `Capturer (${nb})` : "Capturé", emoji: { name: "🎯" }, custom_id: cust("capturer", espace), disabled: !nb },
    { type: 2, style: 1, label: "Chance", emoji: { name: "❓" }, custom_id: cust("chance", espace), disabled: !chanceDisponible(joueur, state.jour) },
    // Grisé une fois l'échange fait ou sans échange possible (le marché reste visible dans le message du jour).
    // Échanges : grisé une fois l'échange fait seulement (les offres des joueurs ne sont lues qu'à l'ouverture)
    echangesActifs(state.jour, config)
      ? { type: 2, style: 2, label: "Échanges", emoji: { name: "🤝" }, custom_id: cust("marche", espace), disabled: joueur.m === state.jour }
      : { type: 2, style: 2, label: "Marché", emoji: { name: "🛒" }, custom_id: cust("marche", espace), disabled: joueur.m === state.jour || !echangeables(joueur, index, state.marche ?? []).length },
    { type: 2, style: 2, label: "Collection", emoji: { name: "🖼️" }, custom_id: cust("collection", espace) },
  ];
  // Cadeau de skin : en tête de la seconde ligne tant qu'il en reste un à ouvrir
  const enAttente = cadeauSkinEnAttente(joueur);
  const cadeauSkin = enAttente
    ? [{ type: 2, style: 3, label: `Cadeau ${INFO_SKIN[enAttente.skin].nom}`, emoji: { name: INFO_SKIN[enAttente.skin].emoji }, custom_id: cust("skin", espace) }]
    : [];
  const transformations = TRANSFORMABLES.map((r) => ({
    type: 2,
    style: 2,
    label: `${config.transformer_cout} ${INFO_RARETE[r].emoji} → 1 ${INFO_RARETE[rareteSuivante(r)].emoji}`,
    emoji: { name: "♻️" },
    custom_id: cust("transformer", espace, r),
    disabled: b.parRarete[r].doubles < config.transformer_cout,
  }));
  return [
    { type: 1, components: actions },
    { type: 1, components: [...cadeauSkin, ...transformations] },
  ];
}

// `lignes` : résultat de l'action en tête ; `cartes` : image du résultat
async function vuePanneau(espace, state, discordId, { joueur = null, lignes = [], cartes = null } = {}) {
  const { config, index } = await loadPokedex();
  let j = joueur ?? (await readJoueur(espace, discordId));
  const texte = [...lignes];
  if (!j) {
    texte.push((await estPerdu(espace, discordId)) ? `Ta collection a été perdue (${config.inactivite_jours} jours sans jouer). Nouveau départ !` : "Bienvenue ! Capture tes premiers Pokémon.");
    j = nouveauJoueur();
  }
  const b = bilan(j, index);
  // Échanges subis du jour (sans jour noté : ancien format, affiché une fois)
  for (const e of (j.e ?? []).filter((e) => e.j == null || e.j === state.jour)) texte.push(`🤝 ${e.n} a échangé ton double de ${index.nom(e.d)} contre ${nomRarete(index, e.r)} (nouveau !)`);
  if (texte.length) texte.push("");
  texte.push(ligneRaretes(b), `Doubles : ${ligneDoubles(b)}`);
  const serie = ligneSerie(j, state.jour);
  if (serie) texte.push(serie);
  const manque = ligneManquants(j, index);
  if (manque) texte.push(`⏳ Il ne te manque plus que : ${manque}.`);
  if (cadeauDisponible(j, dateDuJour(state), config)) texte.push(`🎁 Cadeau de Noël : ${config.cadeau_noel.manquants} Pokémon qui te manquent t'attendent !`);
  for (const k of j.ks ?? []) texte.push(`${INFO_SKIN[k.skin].emoji} Cadeau ${INFO_SKIN[k.skin].nom} : ${config.cadeau_skin?.[k.skin] ?? 0} Pokémon t'attendent !`);
  // Événements du jour : Chance, Rare garanti et Skins seulement tant qu'ils servent
  for (const e of evenementsDuJour(state.jour, config)) {
    if ((e.est === estJourChance || e.est === estJourChanceGarantie) && !chanceDisponible(j, state.jour)) continue;
    if (e.est === estJourRareGaranti && j.j === state.jour) continue;
    if (e.est === estJourSkinsAugmentes && j.j === state.jour && !chanceDisponible(j, state.jour)) continue;
    texte.push(`${e.emoji} ${e.nom} : ${e.panneau} !`);
  }
  const debut = bonusDebut(state.jour, state.debut);
  if (debut && j.j !== state.jour) texte.push(`🎉 Début de partie : +${pluriel(debut, "capture")} aujourd'hui !`);
  if (state.collectif?.captures) texte.push(`🤝 Bonus collectif : +${pluriel(state.collectif.captures, "capture")} aujourd'hui !`);
  // Demain : série, plus le bonus collectif déjà acquis par les collectionneurs
  // du jour et le début de partie
  if (j.j === state.jour) {
    const acquis = bonusCollectif(await compteurJour(espace, state.jour), config) + bonusDebut(state.jour + 1, state.debut);
    texte.push(`Demain : ${pluriel(capturesDemain(j, state.jour, config) + acquis, "capture")}.`);
  }
  return {
    content: "",
    embeds: [
      {
        title: `📕 Mon Pokédex : ${b.total}/${NB_A_COLLECTIONNER}${b.special ? " + Mew" : ""} · ${nomTitre(b)}`,
        description: texte.join("\n"),
        color: POKEDEX_COLOR,
        ...(cartes ? { image: { url: urlCartes(cartes) } } : {}),
      },
    ],
    components: boutonsPanneau(espace, state, j, b, config, index),
  };
}

const ligneOccupe = "Une action est déjà en cours, patiente une seconde.";

// Lignes communes après une action réussie : perte éventuelle, moments forts
function lignesApres(r, config) {
  const lignes = [];
  if (r.perdu) lignes.push(`Ta collection avait été perdue (${config.inactivite_jours} jours sans jouer). Nouveau départ !`);
  return { avant: lignes, apres: [...(r.moments?.lignes ?? []), ...(r.victoire ? ["🏆 **Pokédex complet ! Mew te rejoint. Tu gagnes la partie !**"] : [])] };
}

export async function handleJouer(webhookUrl, espace, discordId) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    const joueur = await readJoueur(espace, discordId);
    // Élu du tirage au sort : le Pokémon bonus est donné à l'ouverture du panneau
    const tirage = tirageDisponible(joueur, state, discordId) ? await recevoirTirage(espace, state, discordId) : null;
    await patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, tirage ?? { joueur }));
    // Échanges subis : ceux du jour restent affichés, ceux des jours passés sont effacés
    if (echangesPasses(tirage?.joueur ?? joueur, state.jour).length) await effacerEchangesVus(espace, discordId, state.jour);
    if (tirage?.victoire) await annoncerVictoire(espace, discordId, tirage.joueur);
    else await majCompteur(espace, state, { limiter: !tirage });
  } catch (err) {
    console.error("[Pokédex] Échec Jouer:", err.message);
  }
}

// Bonus du tirage au sort : options de vuePanneau() (joueur, lignes, carte)
// et `victoire`, ou null si déjà reçu ou action en cours
async function recevoirTirage(espace, state, discordId) {
  const { config, index } = await loadPokedex();
  const r = await actionTirage(espace, discordId, null, state.jour);
  if (r.statut !== "ok") return null;
  const { avant, apres } = lignesApres(r, config);
  return {
    joueur: r.joueur,
    lignes: [...avant, `🎲 **Tirage au sort : tu gagnes ${index.nom(r.id)} ${r.nouveau ? "(nouveau !)" : "(double)"}**`, ...apres],
    cartes: cartesCapture([{ id: r.id, nouveau: r.nouveau, skin: r.skins[0]?.skin }], index),
    victoire: r.victoire,
  };
}

export async function handleRetour(webhookUrl, espace, discordId) {
  return handleJouer(webhookUrl, espace, discordId);
}

export async function handleCapturer(webhookUrl, espace, discordId, username) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    const { config, index } = await loadPokedex();
    const r = await actionCapturer(espace, discordId, username, state.jour, Math.random, capturesEnPlus(state));
    if (r.statut === "occupe") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { lignes: [ligneOccupe] }));
    if (r.statut === "deja") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes: ["Tu as déjà capturé aujourd'hui."] }));
    const { avant, apres } = lignesApres(r, config);
    const nouveaux = r.prises.filter((p) => p.nouveau).map((p) => index.nom(p.id));
    const doublons = r.prises.filter((p) => !p.nouveau).map((p) => index.nom(p.id));
    const lignes = [...avant, `🎯 **${pluriel(r.prises.length, "capture")} : ${r.apres.total}/${NB_A_COLLECTIONNER} (+${r.apres.total - r.avant.total})**`];
    if (nouveaux.length) lignes.push(`✨ Nouveau${nouveaux.length > 1 ? "x" : ""} : ${nouveaux.join(", ")}`);
    if (doublons.length) lignes.push(`Double${doublons.length > 1 ? "s" : ""} : ${doublons.join(", ")}`);
    if (r.serie) lignes.push(ligneRecompenseSerie(r.joueur.sr, r.serie.id, index));
    lignes.push(...apres);
    const cartes = cartesCapture(r.serie ? [...r.prises, { ...r.serie, nouveau: true }] : r.prises, index);
    await patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes, cartes }));
    if (r.victoire) await annoncerVictoire(espace, discordId, r.joueur);
    else await majCompteur(espace, state, { limiter: false });
  } catch (err) {
    console.error("[Pokédex] Échec Capturer:", err.message);
  }
}

// Cartes de l'image d'une capture : toutes dans l'ordre de capture, ou au-delà
// de MAX_CARTES (début de partie) les plus marquantes : skins, nouveaux, puis
// les plus rares
export function cartesCapture(prises, index) {
  const rang = (p) => [p.skin ? 0 : 1, p.nouveau ? 0 : 1, -RARETES.indexOf(index.rarete(p.id))];
  const choix = prises.length <= MAX_CARTES ? prises : [...prises].sort((a, b) => {
    const [x, y] = [rang(a), rang(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  }).slice(0, MAX_CARTES);
  return choix.map((p) => ({ id: p.id, etat: p.nouveau ? "nouveau" : "double", skin: p.skin ?? null }));
}

// Vue de la Chance : les Poké Balls numérotées, une à choisir
export async function handleChance(webhookUrl, espace, discordId) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    const joueur = (await readJoueur(espace, discordId)) ?? nouveauJoueur();
    if (!chanceDisponible(joueur, state.jour)) {
      return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur, lignes: [ligneChanceDeja] }));
    }
    const { config } = await loadPokedex();
    const nb = chanceSurDuJour(state.jour, config);
    const balles = Array.from({ length: nb }, (_, i) => ({ type: 2, style: 1, label: String(i + 1), custom_id: cust("ball", espace, i + 1) }));
    const retour = { type: 2, style: 2, label: "Retour", emoji: { name: "⬅️" }, custom_id: cust("retour", espace) };
    await patchOriginal(webhookUrl, {
      content: "",
      embeds: [
        {
          title: "❓ Chance du jour",
          description: estJourChanceGarantie(state.jour, config)
            ? "💯 Chance 100 % ! Cette Poké Ball contient un Pokémon qui te manque. Ouvre-la !"
            : `${estJourChance(state.jour, config) ? "🍀 Jour de Chance ! " : ""}Une Poké Ball contient un Pokémon qui te manque. Choisis-en une !`,
          color: POKEDEX_COLOR,
          image: { url: `${urlPokeballs}?n=${nb}` },
        },
      ],
      components: [{ type: 1, components: [...balles, retour] }],
    });
  } catch (err) {
    console.error("[Pokédex] Échec Chance:", err.message);
  }
}

const ligneChanceDeja = "Tu as déjà tenté ta chance aujourd'hui.";

// Poké Ball choisie : le numéro ne change rien aux chances
export async function handlePokeball(webhookUrl, espace, discordId, username) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    const { config, index } = await loadPokedex();
    const r = await actionChance(espace, discordId, username, state.jour);
    if (r.statut === "occupe") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { lignes: [ligneOccupe] }));
    if (r.statut === "deja") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes: [ligneChanceDeja] }));
    const { avant, apres } = lignesApres(r, config);
    if (!r.gagne) {
      const lignes = [...avant, "❓ **Pas de chance : aujourd'hui tu n'as rien attrapé.**"];
      return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes }));
    }
    const lignes = [...avant, "❓ **Félicitations, tu obtiens un nouveau Pokémon !**", `✨ ${nomRarete(index, r.id)}`, ...apres];
    const carte = { id: r.id, etat: "nouveau", skin: r.skins?.[0]?.skin ?? null };
    await patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes, cartes: [carte] }));
    if (r.victoire) await annoncerVictoire(espace, discordId, r.joueur);
    else await majCompteur(espace, state, { limiter: false });
  } catch (err) {
    console.error("[Pokédex] Échec Poké Ball:", err.message);
  }
}

// Cadeau de Noël : les Pokémon offerts par rareté, les plus rares en image
export async function handleCadeau(webhookUrl, espace, discordId, username) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    const { config, index } = await loadPokedex();
    const r = await actionCadeau(espace, discordId, username, state.jour, dateDuJour(state));
    if (r.statut === "occupe") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { lignes: [ligneOccupe] }));
    if (r.statut !== "ok") {
      const ligne = r.statut === "deja" ? "Tu as déjà ouvert ton cadeau de Noël." : "Le cadeau de Noël n'est plus disponible.";
      return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes: [ligne] }));
    }
    const { avant, apres } = lignesApres(r, config);
    const parRarete = [...RARETES]
      .reverse()
      .map((ra) => r.ids.filter((id) => index.rarete(id) === ra))
      .filter((ids) => ids.length)
      .map((ids) => `${INFO_RARETE[index.rarete(ids[0])].emoji} ${ids.map((id) => index.nom(id)).join(", ")}`);
    const lignes = [...avant, `🎁 **Cadeau de Noël : ${r.ids.length} Pokémon ! ${r.apres.total}/${NB_A_COLLECTIONNER} (+${r.apres.total - r.avant.total})**`, ...parRarete, ...apres];
    const cartes = r.ids.slice(0, MAX_CARTES).map((id) => ({ id, etat: "nouveau" }));
    await patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes, cartes }));
    if (r.victoire) await annoncerVictoire(espace, discordId, r.joueur);
    else await majCompteur(espace, state, { limiter: false });
  } catch (err) {
    console.error("[Pokédex] Échec Cadeau:", err.message);
  }
}

// Cadeau de skin : affiché comme une capture (nouveaux, doubles, image)
export async function handleCadeauSkin(webhookUrl, espace, discordId, username) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    const { config, index } = await loadPokedex();
    const r = await actionCadeauSkin(espace, discordId, username, state.jour);
    if (r.statut === "occupe") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { lignes: [ligneOccupe] }));
    if (r.statut !== "ok") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes: ["Aucun cadeau à ouvrir."] }));
    const { avant, apres } = lignesApres(r, config);
    const nouveaux = r.prises.filter((p) => p.nouveau).map((p) => index.nom(p.id));
    const doublons = r.prises.filter((p) => !p.nouveau).map((p) => index.nom(p.id));
    const info = INFO_SKIN[r.skin];
    const lignes = [...avant, `${info.emoji} **Cadeau ${info.nom} : ${r.prises.length} Pokémon ! ${r.apres.total}/${NB_A_COLLECTIONNER} (+${r.apres.total - r.avant.total})**`];
    if (nouveaux.length) lignes.push(`✨ Nouveau${nouveaux.length > 1 ? "x" : ""} : ${nouveaux.join(", ")}`);
    if (doublons.length) lignes.push(`Double${doublons.length > 1 ? "s" : ""} : ${doublons.join(", ")}`);
    lignes.push(...apres);
    await patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes, cartes: cartesCapture(r.prises, index) }));
    if (r.victoire) await annoncerVictoire(espace, discordId, r.joueur);
    else await majCompteur(espace, state, { limiter: false });
  } catch (err) {
    console.error("[Pokédex] Échec Cadeau de skin:", err.message);
  }
}

export async function handleTransformer(webhookUrl, espace, discordId, username, rarete) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    const { config, index } = await loadPokedex();
    const r = await actionTransformer(espace, discordId, username, state.jour, rarete);
    if (r.statut === "occupe") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { lignes: [ligneOccupe] }));
    if (r.statut !== "ok") {
      const ligne = `Il te faut ${config.transformer_cout} doubles ${INFO_RARETE[rarete]?.emoji ?? ""} pour transformer.`;
      return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes: [ligne] }));
    }
    const { avant, apres } = lignesApres(r, config);
    const lignes = [
      ...avant,
      `♻️ **${config.transformer_cout} doubles ${INFO_RARETE[rarete].emoji} → ${nomRarete(index, r.id)}${r.nouveau ? " (nouveau !)" : " (double)"}**`,
      ...apres,
    ];
    await patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes, cartes: [{ id: r.id, etat: r.nouveau ? "nouveau" : "double" }] }));
    if (r.victoire) await annoncerVictoire(espace, discordId, r.joueur);
  } catch (err) {
    console.error("[Pokédex] Échec Transformer:", err.message);
  }
}

// Raison de l'absence d'échange : pas de double, ou aucun Pokémon manquant
// proposé dans la rareté de ses doubles (marché ou doubles des autres)
function ligneAucunEchange(joueur, index) {
  const raretes = Object.entries(doublesParRarete(joueur, index)).filter(([, n]) => n > 0).map(([r]) => INFO_RARETE[r].emoji);
  if (!raretes.length) return "Aucun échange possible : il te faut un double pour échanger.";
  return `Aucun échange possible aujourd'hui : aucun Pokémon ${raretes.join(" ")} qui te manque n'est proposé.`;
}

// Vue des Échanges (à partir du jour `echanges.premier`) : menu sans image,
// doubles des autres joueurs puis marché du bot. Valeur d'une option :
// « n°:discordId » (joueur) ou « n°:m » (marché).
async function vueEchanges(espace, state, discordId, joueur, index) {
  const offres = joueur.m === state.jour ? [] : await lireOffresEchange(espace, discordId, joueur, state);
  const lignes = [];
  if (joueur.m === state.jour) lignes.push("Échange du jour déjà fait.");
  else if (!offres.length) lignes.push(ligneAucunEchange(joueur, index));
  else lignes.push("Choisis le Pokémon à prendre : tu donnes un double de même rareté (qui manque à l'autre joueur).");
  const pseudos = new Map((offres.some((o) => o.de) ? await lireJoueursActifs(espace) : []).map((a) => [a.discordId, a.joueur.n || "Collectionneur"]));
  const menu = offres.length
    ? [
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: cust("echange", espace, state.jour),
              placeholder: "Pokémon à prendre",
              options: offres.map(({ id, de }) => ({
                label: index.nom(id),
                value: `${id}:${de ?? "m"}`,
                description: `${INFO_RARETE[index.rarete(id)].nom}, ${de ? `double de ${pseudos.get(de) ?? "Collectionneur"}` : "marché"}, contre un double ${INFO_RARETE[index.rarete(id)].emoji}`.slice(0, 100),
              })),
            },
          ],
        },
      ]
    : [];
  return {
    content: "",
    embeds: [{ title: `🤝 Échanges du jour ${state.jour}`, description: lignes.join("\n"), color: POKEDEX_COLOR }],
    components: [...menu, { type: 1, components: [{ type: 2, style: 2, label: "Retour", emoji: { name: "⬅️" }, custom_id: cust("retour", espace) }] }],
  };
}

// Vue du marché : image des 5 Pokémon et menu des échanges possibles
// (Échanges à partir du jour `echanges.premier`)
export async function handleMarche(webhookUrl, espace, discordId) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    const { config, index } = await loadPokedex();
    const joueur = (await readJoueur(espace, discordId)) ?? nouveauJoueur();
    if (echangesActifs(state.jour, config)) return patchOriginal(webhookUrl, await vueEchanges(espace, state, discordId, joueur, index));
    const possibles = echangeables(joueur, index, state.marche);
    const lignes = [ligneMarche(state.marche, index), ""];
    if (joueur.m === state.jour) lignes.push("Échange du jour déjà fait.");
    else if (!possibles.length) lignes.push(ligneAucunEchange(joueur, index));
    else lignes.push("Choisis le Pokémon à prendre : tu donnes un double de même rareté.");
    const retour = { type: 1, components: [{ type: 2, style: 2, label: "Retour", emoji: { name: "⬅️" }, custom_id: cust("retour", espace) }] };
    const menu =
      joueur.m !== state.jour && possibles.length
        ? [
            {
              type: 1,
              components: [
                {
                  type: 3,
                  custom_id: cust("echange", espace, state.jour),
                  placeholder: "Pokémon à prendre",
                  options: possibles.map((id) => ({
                    label: index.nom(id),
                    value: String(id),
                    description: `${INFO_RARETE[index.rarete(id)].nom}, contre un double ${INFO_RARETE[index.rarete(id)].emoji}`,
                  })),
                },
              ],
            },
          ]
        : [];
    await patchOriginal(webhookUrl, {
      content: "",
      embeds: [
        {
          title: `🛒 Marché du jour ${state.jour}`,
          description: lignes.join("\n"),
          color: POKEDEX_COLOR,
          image: { url: urlCartes(state.marche.map((id) => ({ id, etat: "neutre" }))) },
        },
      ],
      components: [...menu, retour],
    });
  } catch (err) {
    console.error("[Pokédex] Échec Marché:", err.message);
  }
}

export async function handleEchange(webhookUrl, espace, discordId, username, jour, valeur) {
  try {
    const state = await etatJouable(webhookUrl, espace);
    if (!state) return;
    if (String(state.jour) !== String(jour)) {
      return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { lignes: ["Le marché a changé, regarde celui du jour !"] }));
    }
    const { config, index } = await loadPokedex();
    // « n°:discordId » (joueur), « n°:m » ou « n° » (marché)
    const [id, source = "m"] = String(valeur).split(":");
    const avecJoueur = source !== "m";
    const r = avecJoueur
      ? await actionEchangerJoueur(espace, discordId, username, state.jour, Number(id), source)
      : await actionEchanger(espace, discordId, username, state.jour, state.marche, Number(id));
    if (r.statut === "occupe") return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { lignes: [ligneOccupe] }));
    if (r.statut !== "ok") {
      const raisons = {
        deja: "Échange du jour déjà fait.",
        absent: "Ce Pokémon n'est pas au marché du jour.",
        possede: "Tu as déjà ce Pokémon.",
        pas_de_double: "Il te faut un double de même rareté.",
        indisponible: "Cet échange n'est plus possible : choisis-en un autre.",
      };
      return patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes: [raisons[r.statut] ?? "Échange impossible."] }));
    }
    const { avant, apres } = lignesApres(r, config);
    const ligne = avecJoueur
      ? `🤝 **Tu donnes ${index.nom(r.donne)} à ${r.partenaire.username || "Collectionneur"}, tu reçois ${nomRarete(index, r.id)} (nouveau !)**`
      : `🛒 **Tu donnes ${index.nom(r.donne)}, tu reçois ${nomRarete(index, r.id)} (nouveau !)**`;
    await patchOriginal(webhookUrl, await vuePanneau(espace, state, discordId, { joueur: r.joueur, lignes: [...avant, ligne, ...apres], cartes: [{ id: r.id, etat: "nouveau" }] }));
    if (r.victoire) await annoncerVictoire(espace, discordId, r.joueur);
    else if (r.victoirePartenaire) await annoncerVictoire(espace, r.partenaire.discordId, r.victoirePartenaire);
    else await majCompteur(espace, state, { limiter: false });
  } catch (err) {
    console.error("[Pokédex] Échec Échange:", err.message);
  }
}

// Collection complète en image (nouvel éphémère)
export async function handleCollection(webhookUrl, espace, discordId) {
  try {
    const { index } = await loadPokedex();
    const joueur = await readJoueur(espace, discordId);
    if (!joueur) return patchOriginal(webhookUrl, messageSeul("Tu n'as encore aucun Pokémon : clique sur Jouer dans le message du Pokédex."));
    const b = bilan(joueur, index);
    await patchOriginal(webhookUrl, {
      content: "",
      embeds: [
        {
          title: `🖼️ Pokédex de ${joueur.n || "Collectionneur"} : ${b.total}/${NB_A_COLLECTIONNER}${b.special ? " + Mew" : ""}`,
          description: ligneRaretes(b),
          color: POKEDEX_COLOR,
          image: { url: urlCollection(joueur) },
        },
      ],
      components: [],
    });
  } catch (err) {
    console.error("[Pokédex] Échec Collection:", err.message);
  }
}

// ── /pokemon : vitrine publique du joueur ─────────────────────────

const rangTexte = (rang) => (rang === 1 ? "1er" : `${rang}e`);

// Vitrine de `discordId` : titre de dresseur, total, raretés, rang, série,
// Chance, skins, puis image des 6 plus rares (favori en tête, avec son
// étoile) et des badges obtenus. `entete` : lignes en tête (choix du favori).
export async function buildVitrine(espace, discordId, { entete = [] } = {}) {
  const { index } = await loadPokedex();
  const state = await readState(espace);
  if (!state) return messageSeul("Le Pokédex n'a pas encore commencé.");
  const ranking = await classementActifs(espace);
  const position = ranking.findIndex((r) => r.discordId === discordId);
  const salon = !state.termine && state.channelId ? `<#${state.channelId}>` : null;
  if (position < 0) return messageSeul(salon ? `Tu n'as encore aucun Pokémon : rendez-vous dans ${salon} pour jouer !` : "Tu n'as aucun Pokémon dans cette partie.");

  const { joueur, username } = ranking[position];
  const b = bilan(joueur, index);
  const rang = rangExAequo(ranking, position, memeRang);
  // Total du 1er rappelé à ceux qui ne le sont pas
  const tete = rang > 1 ? ` (le 1er en a ${ranking[0].total})` : "";
  const lignes = [...entete, ...(entete.length ? [""] : []), nomTitre(b), ligneRaretes(b), `🏆 ${rangTexte(rang)} sur ${pluriel(ranking.length, "collectionneur")}${tete}`];
  const serie = ligneSerie(joueur, state.jour);
  if (serie) lignes.push(serie);
  const chance = ligneChance(joueur);
  if (chance) lignes.push(chance);
  const skins = listeSkins(joueur);
  if (skins.length) lignes.push(`🎨 Skins : ${listeNoms(skins.map((e) => nomSkin(index, e)))}`);
  if (state.termine) lignes.push("", `🏆 **${state.termine.username}** a complété le Pokédex au jour ${state.termine.jour}.`);

  const ids = plusRares(joueur, index, compterDetenteurs(ranking.map((r) => r.joueur)));
  // Pas de bouton Jouer : `/pokemon` est lancée dans le salon des commandes, on joue dans celui des jeux
  const components = [{ type: 1, components: [{ type: 2, style: 2, label: "Ma collection", emoji: { name: "🖼️" }, custom_id: cust("collection", espace) }] }];
  return {
    content: "",
    embeds: [
      {
        title: `📕 Pokédex de ${username} : ${b.total}/${NB_A_COLLECTIONNER}${b.special ? " + Mew" : ""}`,
        description: lignes.join("\n"),
        color: POKEDEX_COLOR,
        image: { url: urlVitrine({ cartes: ids.map((id) => ({ id, skin: skinDe(joueur, id) })), badges: badgesObtenus(b), favori: ids[0] === favoriDe(joueur) && ids[0] !== null }) },
      },
    ],
    components,
  };
}

// ── /pokemon classement : classement figé du dernier jour complet ─

// Texte d'un message V2 : ~4000 caractères au plus, titre compris
const CLASSEMENT_CARACTERES_MAX = 3600;

// Classement complet à la fin du dernier jour clos (`pokedex:classement:<jour>`,
// figé à la publication du matin), lignes du top public, coupé au-delà de
// `CLASSEMENT_CARACTERES_MAX` (« et N autres »). `entete` : comme la vitrine.
export async function buildClassement(espace, { entete = [] } = {}) {
  const state = await readState(espace);
  if (!state) return messageSeul("Le Pokédex n'a pas encore commencé.");
  const jour = state.jour - 1;
  const fige = jour >= 1 ? await lireClassement(espace, jour) : null;
  const tete = [...entete, ...(entete.length ? [""] : [])];
  if (!fige?.classement.length) return messageSeul([...tete, "Aucun classement pour l'instant : il est établi chaque matin, à la publication du Pokédex."].join("\n"));
  const lignes = [];
  let taille = 0;
  for (const ligne of lignesTop(fige.classement, Infinity)) {
    if (taille + ligne.length + 1 > CLASSEMENT_CARACTERES_MAX) break;
    lignes.push(ligne);
    taille += ligne.length + 1;
  }
  const reste = fige.classement.length - lignes.length;
  if (reste > 0) lignes.push(`et ${pluriel(reste, "autre")}`);
  return {
    content: "",
    embeds: [{ title: `🏆 Pokédex : classement à la fin du jour ${fige.jour}`, description: [...tete, ...lignes].join("\n"), color: POKEDEX_COLOR }],
    components: [],
  };
}

// ── /pokemon skins : galerie des skins du serveur ─────────────────

// Galerie permanente : le premier détenteur de chaque skin, Dorés puis
// Shiny, cartes les plus rares d'abord ; une image par tranche de
// GALERIE_PAR_IMAGE, GALERIE_IMAGES_MAX images au plus, l'une sous l'autre
// dans un seul bloc V2 (une galerie d'un seul média par image : plusieurs
// médias dans une galerie seraient recadrés en mosaïque).
// `entete` : comme la vitrine.
export async function buildGalerie(espace, { entete = [] } = {}) {
  const { index } = await loadPokedex();
  const entrees = trierGalerie(await lireGalerie(espace), index);
  const tete = [...entete, ...(entete.length ? [""] : [])];
  const titre = "🖼️ Galerie des skins";
  if (!entrees.length) {
    return {
      content: "",
      embeds: [{ title: titre, description: [...tete, "Aucun skin pour l'instant. Le premier à en obtenir un y laissera son nom, pour toujours."].join("\n"), color: POKEDEX_COLOR }],
      components: [],
    };
  }
  const max = GALERIE_PAR_IMAGE * GALERIE_IMAGES_MAX;
  const compte = SKINS.slice()
    .reverse()
    .map((k) => `${INFO_SKIN[k].emoji} ${INFO_SKIN[k].nom} : ${entrees.filter((e) => e.skin === k).length}/${NB_A_COLLECTIONNER}`)
    .join(" · ");
  const description = [...tete, "Le premier à obtenir un skin y laisse son nom, pour toujours.", "", compte];
  if (entrees.length > max) description.push(`Les ${max} plus rares sont affichés.`);
  const pages = [];
  for (let i = 0; i < Math.min(entrees.length, max); i += GALERIE_PAR_IMAGE) pages.push(entrees.slice(i, i + GALERIE_PAR_IMAGE));
  const v2 = enV2({ embeds: [{ title: titre, description: description.join("\n"), color: POKEDEX_COLOR }], components: [] });
  v2.components[0].components.push(...pages.map((page) => ({ type: 12, items: [{ media: { url: urlGalerie(page) } }] })));
  return v2;
}

// Nom saisi ou n° choisi dans l'autocomplétion → n°, ou null
export function resoudrePokemon(saisie, index) {
  const texte = String(saisie ?? "").trim();
  if (/^\d{1,3}$/.test(texte) && index.parId.has(Number(texte)) && Number(texte) <= NB_A_COLLECTIONNER) return Number(texte);
  const cle = normaliser(texte);
  for (const [id, p] of index.parId) if (id <= NB_A_COLLECTIONNER && normaliser(p.nom) === cle) return id;
  return null;
}

// Minuscules sans accents, pour comparer les noms
const normaliser = (texte) =>
  String(texte)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

// Choix de l'autocomplétion de `/pokemon vitrine favori:` : les Pokémon du joueur
// dont le nom contient la saisie, les plus rares d'abord (ordre de
// plusRares(), favori actuel en tête, sans lire les autres joueurs : à
// rareté égale, par n°), 25 au plus (limite de Discord), valeur = n°
export async function choixFavori(espace, discordId, saisie) {
  const { index } = await loadPokedex();
  const joueur = await readJoueur(espace, discordId);
  if (!joueur) return [];
  const cle = normaliser(saisie ?? "");
  return plusRares(joueur, index, Array(ID_SPECIAL).fill(0), ID_SPECIAL)
    .filter((id) => id <= NB_A_COLLECTIONNER && normaliser(index.nom(id)).includes(cle))
    .slice(0, 25)
    .map((id) => ({ name: index.nom(id), value: String(id) }));
}

// `/pokemon` : `vue` = sous-commande, « vitrine » (avec `favori`, choisit
// d'abord le Pokémon favori), « classement » (dernier jour complet) ou
// « skins » (galerie des skins)
export async function handleCommande(webhookUrl, espace, discordId, username = null, favori = null, vue = "vitrine") {
  try {
    const entete = favori ? await choisirFavori(espace, discordId, username, favori) : [];
    const message =
      vue === "skins" ? await buildGalerie(espace, { entete }) : vue === "classement" ? await buildClassement(espace, { entete }) : await buildVitrine(espace, discordId, { entete });
    await patchOriginal(webhookUrl, message);
  } catch (err) {
    console.error("[Pokédex] Échec /pokemon:", err.message);
    return patchOriginal(webhookUrl, messageSeul("Impossible d'afficher le Pokédex pour l'instant."));
  }
  // Rattrapage du compteur public, sans effet sur la réponse déjà envoyée
  try {
    await majCompteur(espace, await readState(espace));
  } catch (err) {
    console.warn("[Pokédex] Rattrapage du compteur:", err.message);
  }
}

// Choix du favori : ligne de résultat pour l'en-tête de la vitrine
async function choisirFavori(espace, discordId, username, saisie) {
  const { index } = await loadPokedex();
  const state = await readState(espace);
  if (!state) return [];
  const id = resoudrePokemon(saisie, index);
  if (!id) return [`Pokémon inconnu : ${String(saisie).slice(0, 40)}.`];
  const r = await actionFavori(espace, discordId, username, state.jour, id);
  if (r.statut === "occupe") return [ligneOccupe];
  if (r.statut === "absent") return [`Tu n'as pas encore ${index.nom(id)} : ton favori doit faire partie de ta collection.`];
  return [`⭐ ${index.nom(id)} est ton nouveau favori !`];
}

// ── Règles ────────────────────────────────────────────────────────

// « 🎨 Skins : … 🌈 Shiny (0,3 %) ou 👑 Doré (0,05 %), avec en cadeau 5 ou
// 15 Pokémon. » ; rien sans taux
function lignesReglesSkins(config) {
  const skins = SKINS.filter((k) => config.skins?.[k]);
  if (!skins.length) return [];
  const taux = skins.map((k) => `${INFO_SKIN[k].emoji} ${INFO_SKIN[k].nom} (${String(config.skins[k]).replace(".", ",")} %)`);
  const cadeaux = skins.every((k) => config.cadeau_skin?.[k] > 0) ? `, avec en cadeau ${skins.map((k) => config.cadeau_skin[k]).join(" ou ")} Pokémon` : "";
  return [`🎨 **Skins** : chaque Pokémon peut être capturé en ${taux.join(" ou ")}${cadeaux}. Le premier à obtenir un skin entre dans la galerie (\`/pokemon skins\`).`];
}

// Règles courtes : bonus collectif, paliers de série et événements du jour
// n'y figurent pas (annoncés dans le message du jour et le panneau)
function buildReglesEmbed(config) {
  const { captures_base: base, bonus_serie_max: bonus, transformer_cout: cout } = config;
  const echanges = config.echanges ? ` Le Marché devient 🤝 Échanges dès le jour ${config.echanges.premier}.` : "";
  return {
    title: "📖 Règles du Pokédex",
    description: [
      `Attrape tous les Pokémon de la 1re génération. 🏆 Le premier à réunir les ${NB_A_COLLECTIONNER} reçoit Mew et gagne : la partie s'arrête.`,
      "",
      `🎯 **Capturer** : ${base} Pokémon par jour, ${base + 1} si tu as joué la veille, ${base + bonus} dès le 3e jour d'affilée. Chaque jour manqué retire une capture.`,
      `Chances à chaque capture : ${RARETES.map((r) => `${INFO_RARETE[r].emoji} ${INFO_RARETE[r].nom} ${config.poids[r]} %`).join(", ")}.`,
      `❓ **Chance** : une fois par jour, choisis une Poké Ball parmi ${config.chance_sur}. Une chance sur ${config.chance_sur} d'obtenir un Pokémon qui te manque.`,
      `♻️ **Transformer** : ${cout} doubles de même rareté donnent 1 Pokémon de la rareté au-dessus (⚪ → 🟢, 🟢 → 🔵), en priorité un qui te manque.`,
      `🛒 **Marché** : ${config.marche_taille} Pokémon par jour. Un échange par jour : un de tes doubles contre un Pokémon du marché de même rareté.${echanges}`,
      ...lignesReglesSkins(config),
      "",
      `⏳ ${config.inactivite_jours} jours sans jouer et ta collection est perdue.`,
      "`/pokemon vitrine` : tes plus rares, tes badges, ton rang (option `favori` : ton Pokémon favori). `/pokemon classement` : le classement complet.",
    ].join("\n"),
    color: POKEDEX_COLOR,
  };
}

export async function handleRegles(webhookUrl) {
  try {
    const { config } = await loadPokedex();
    await patchOriginal(webhookUrl, { embeds: [buildReglesEmbed(config)], components: [] });
  } catch (err) {
    console.error("[Pokédex] Échec Règles:", err.message);
  }
}
