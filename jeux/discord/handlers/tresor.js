// ============================================================
// tresor.js — Handlers Discord de la Carte au trésor (jeu spécial de 7 jours,
// déduction façon Murdoku). Deux publications par jour (postTresor, appelée
// uniquement par jeux/scripts/postTresor.js) : l'indice du matin et celui du
// soir, puis la révélation après le Jour 7. Le bouton Ma carte ouvre la carte
// privée en éphémère : image des pions du joueur, 3 menus (pirate, ligne,
// colonne) et les boutons Placer et Retirer.
// Règles : jeux/docs/jeux-speciaux.md, section « Carte au trésor ».
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import {
  MATIN,
  SOIR,
  loadTresorConfig,
  nombreIndices,
  numeroIndice,
  readState,
  writeState,
  transitionPrete,
  pionsBloques,
  horaires,
  ecrirePions,
  lirePions,
  buildRanking,
  memeRang,
  writePartie,
  readPartie,
  prochaineIle,
  writeDerniereIle,
  readPions,
  nbPionsPoses,
  lireLonguevue,
  utiliserLonguevue,
  coutLonguevue,
  readCoutsLonguevue,
  listPions,
  compterChasseurs,
  placerPion,
  reserverMajCompteur,
  releverPoints,
  readPoints,
  readUsernames,
  jouerPnj,
  estPnj,
  archiveManche,
  listManches,
  resetPartie,
} from "../../services/tresor.js";
import { K, COLS, nomCase, carteIle } from "../../services/tresorCarte.js";
import { cibleNotification } from "../../services/notification.js";
import { resolveDisplayName } from "@clash/commun/discordUsers.js";
import { rangExAequo } from "@clash/commun/classement.js";
import { versV2 as versV2Commun } from "../composantsV2.js";
import { URL_JEUX } from "../../services/urlJeux.js";
import { heureCron } from "../../services/horairesCrons.js";
import { transfererRole } from "@clash/commun/discordRoles.js";
import { ROLE_TRESOR, ROLE_TRESOR_ID } from "../../serveur.js";

const TRESOR_COLOR = 0xd9a441;
// À incrémenter après remplacement du fond de la carte (cache Discord)
const FOND_VERSION = 2;
// À incrémenter après remplacement de l'illustration d'annonce (cache Discord)
const ILLUSTRATION_VERSION = 1;

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const pieces = (n) => pluriel(n, "pièce");
// Équipage du lieu (noms propres à chaque île), dans l'ordre alphabétique
const equipage = ({ pirates, ordreAffichage }) => ordreAffichage.map((i) => `${pirates[i].emoji} ${pirates[i].nom}`).join(" · ");
// PNJ du salon de test : pseudo stocké, aucun appel Discord
const nomAffiche = (discordId, fallback) =>
  estPnj(discordId) ? Promise.resolve(fallback ?? "PNJ") : resolveDisplayName(discordId, fallback);
// Rôle des vainqueurs : mention (sans notification, voir versV2) ou nom
const ROLE_VAINQUEURS = ROLE_TRESOR_ID ? `<@&${ROLE_TRESOR_ID}>` : ROLE_TRESOR;
const valeurKevina = (bonus) => (bonus === 2 ? "double" : bonus === 3 ? "triple" : `${bonus} fois plus`);

// ── URLs d'images ─────────────────────────────────────────────────

// `ile` : île de la partie (tresorCarte.js), absente = île par défaut
const urlIllustration = (ile) => `${URL_JEUX}/api/tresor/illustration?ile=${carteIle(ile).id}&v=${ILLUSTRATION_VERSION}`;
const urlCarte = (ile) => `${URL_JEUX}/api/tresor/carte?ile=${carteIle(ile).id}&v=${FOND_VERSION}`;
const urlPions = (pions, ile) => `${URL_JEUX}/api/tresor/pions?d=${ecrirePions(pions)}&ile=${carteIle(ile).id}&v=${FOND_VERSION}`;
const urlRevelation = (partieId, v) => `${URL_JEUX}/api/tresor/revelation?partie=${encodeURIComponent(partieId)}&v=${v}`;

// ── Embeds publics ────────────────────────────────────────────────

function buildAnnonceEmbed(config, ile) {
  const carte = carteIle(ile);
  return {
    title: "🗺️ Carte au trésor : la chasse commence demain",
    description: [
      `Kévina et 5 pirates ont enterré chacun un coffre plein d'or ${carte.ou} ${carte.emoji}. Celui de Kévina vaut ${valeurKevina(config.bonus_kevina)}.`,
      "",
      `Pendant ${config.duree_jours} jours, un indice chaque matin et chaque soir pour retrouver les coffres.`,
      "",
      equipage(carte),
      "",
      "Plus d'infos ? Clique sur *Règles* ci-dessous.",
    ].join("\n"),
    color: TRESOR_COLOR,
    image: { url: urlIllustration(carte.id) },
    footer: { text: `La partie commence demain à ${heureCron("tresor")}.` },
  };
}

// Pied du message d'un indice : chasseurs (mis à jour au premier pion d'un
// joueur) et prochaine étape
export function footerIndice(phase, jour, config, chasseurs, now = Date.now()) {
  const h = horaires(now);
  const suite =
    phase === MATIN
      ? `Prochain indice à ${h.soir}`
      : jour < config.duree_jours
        ? `Prochain indice demain à ${h.matin}`
        : `Pions bloqués à minuit · Révélation demain à ${h.matin}`;
  return { text: `🏴‍☠️ ${pluriel(chasseurs, "chasseur")} · ${suite}` };
}

// Message d'un indice : le nouvel indice en titre, la carte, puis les
// indices précédents sous l'image
export function buildIndiceEmbed(config, partie, phase, jour, chasseurs) {
  const n = numeroIndice(phase, jour);
  const precedents = partie.indices.slice(0, n - 1);
  return {
    title: `🗺️ Carte au trésor (Jour ${jour}/${config.duree_jours})`,
    description: [`**📜 Indice ${n}/${nombreIndices(config)}**`, `> ### ${partie.indices[n - 1].texte}`].join("\n"),
    color: TRESOR_COLOR,
    image: { url: urlCarte(partie.ile) },
    apres: precedents.length
      ? ["**Indices précédents**", ...precedents.map((ind, i) => `${i + 1}\\. ${ind.texte}`)].join("\n")
      : "Place tes 6 pions avec 🗺️ *Ma carte*, même au jugé : un pion pas posé ne rapporte rien, un pion mal placé ne coûte rien. Déplace-les quand tu veux.",
    footer: footerIndice(phase, jour, config, chasseurs),
  };
}

async function lignesClassement(ranking, limite) {
  const usernames = await readUsernames();
  const liste = await Promise.all(
    ranking.slice(0, limite).map(async (r) => ({ ...r, nom: await nomAffiche(r.discordId, r.username ?? usernames[r.discordId]) })),
  );
  return liste.map((r, i, l) => `${rangExAequo(l, i, memeRang)}\\. ${r.nom} (${pieces(r.points)}, ${r.coffres}/6 coffres)`);
}

async function lignesFinales(ranking, manches) {
  const lignes = ["### 🏁 Classement final"];
  lignes.push(...(ranking.length ? await lignesClassement(ranking, 20) : ["Personne n'a joué cette partie."]));
  const max = ranking[0]?.points ?? 0;
  if (max > 0) {
    const usernames = await readUsernames();
    const vainqueurs = ranking.filter((r) => memeRang(r, ranking[0]));
    const noms = await Promise.all(vainqueurs.map((r) => nomAffiche(r.discordId, usernames[r.discordId])));
    lignes.push("", `🏆 Vainqueur${noms.length > 1 ? "s" : ""} (${pieces(max)}, rôle ${ROLE_VAINQUEURS}) : ${noms.join(", ")}`);
  }
  if (manches.length) {
    lignes.push(
      "",
      "**Vainqueurs des parties précédentes :**",
      ...manches.map((m) => `Partie ${m.manche} : 🏆 ${m.winners?.length ? m.winners.join(", ") : "personne"} (${pieces(m.maxPoints)})`),
    );
  }
  return lignes;
}

// Révélation : les coffres (image), le trésor de Kévina, le classement final
async function buildFinEmbed(partie, ranking, manches, pionsParJoueur, { partieId, v }) {
  const trouveurs = Object.values(pionsParJoueur).filter((t) => lirePions(t)[K] === partie.solution[K]).length;
  const { pirates, ordreAffichage } = carteIle(partie.ile);
  return {
    title: "🏁 Carte au trésor : fin de partie",
    description: [
      "**🪙 Les coffres étaient :**",
      ...ordreAffichage.map((i) => `${pirates[i].emoji} ${pirates[i].nom} : ${nomCase(partie.solution[i])}`),
      "",
      trouveurs
        ? `🏆 Le trésor de Kévina (${nomCase(partie.solution[K])}) a été trouvé par ${pluriel(trouveurs, "chasseur")}.`
        : `🏆 Personne n'a trouvé le trésor de Kévina (${nomCase(partie.solution[K])}).`,
    ].join("\n"),
    color: TRESOR_COLOR,
    image: { url: urlRevelation(partieId, v) },
    apres: (await lignesFinales(ranking, manches)).join("\n"),
  };
}

// ── Boutons publics ───────────────────────────────────────────────

const boutonRegles = { type: 2, style: 2, label: "Règles", emoji: { name: "📖" }, custom_id: "tresor_regles" };

// Fin de partie : Règles (pour qui n'a pas joué) et rappel des indices. La
// graine identifie la partie : le bouton d'une ancienne révélation ne montre
// jamais les indices de la partie suivante.
const composantsFin = (partie) => [
  {
    type: 1,
    components: [
      { type: 2, style: 1, label: "Indices", emoji: { name: "📜" }, custom_id: `tresor_indices:${partie.graine}` },
      boutonRegles,
    ],
  },
];

const COMPOSANTS_INDICE = [
  {
    type: 1,
    components: [{ type: 2, style: 1, label: "Ma carte", emoji: { name: "🗺️" }, custom_id: "tresor_carte" }, boutonRegles],
  },
];

// ── Publication (deux fois par jour) ──────────────────────────────

async function discordFetch(chemin, options = {}) {
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");
  return fetchDiscord(`https://discord.com/api/v10${chemin}`, {
    ...options,
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json", ...(options.headers || {}) },
  });
}

// Messages en Components V2 (galerie plus grande qu'une image d'embed).
// Sans ping, aucune mention ne notifie (rôle des vainqueurs cité à la
// révélation) ; avec ping, seul le rôle des jeux est notifié.
export const versV2 = (embeds, components = [], roleId = null) => {
  const message = versV2Commun(embeds, components, roleId, TRESOR_COLOR);
  return { allowed_mentions: { parse: [] }, ...message };
};

async function publishAndWriteState(channelId, previousState, { phase, jour, partieId, ile, embeds, components, ping, termine = false }) {
  if (previousState?.messageId && previousState?.channelId) {
    try {
      const del = await discordFetch(`/channels/${previousState.channelId}/messages/${previousState.messageId}`, { method: "DELETE" });
      if (!del.ok && del.status !== 404) console.warn(`[Trésor] Échec suppression du message précédent (${del.status}), publication quand même.`);
    } catch (err) {
      console.warn("[Trésor] Erreur réseau à la suppression du message précédent:", err.message);
    }
  }
  const roleId = ping ? await cibleNotification() : null;
  const res = await discordFetch(`/channels/${channelId}/messages`, {
    method: "POST",
    body: JSON.stringify(versV2(embeds, components, roleId)),
  });
  if (!res.ok) throw new Error(`Erreur envoi salon Discord (${res.status}): ${await res.text().catch(() => "")}`);
  const message = await res.json();
  await writeState({
    phase,
    jour,
    partieId,
    ile,
    channelId,
    messageId: message.id,
    publishedAt: new Date().toISOString(),
    termine,
    embeds,
    components,
  });
  return { phase, jour, embeds, message, termine };
}

// Nouvelle partie sur l'île annoncée : générée au passage au Jour 1 (~1 s de
// calcul, jamais sur un clic)
async function genererNouvellePartie(config, ile) {
  const { genererPartie, partieStockable } = await import("../../services/tresorGenerateur.js");
  const graine = Math.floor(Math.random() * 2 ** 31);
  return partieStockable(genererPartie(graine, { ile, cible: config.indice_cible, total: nombreIndices(config) }));
}

// Publie le jour d'annonce, puis l'indice de chaque matin et de chaque soir,
// et la révélation après le dernier soir. Avant chaque nouvel indice et à la
// révélation, relevé des points (pions bien placés). `pnj` : 5 joueurs
// fictifs placent leurs pions après chaque indice (jamais sur le salon
// public). ⚠️ Ping seulement si `isPublic` et sans `noPing` : jamais de ping
// sur le salon de test, quel que soit l'appelant. Ping à l'annonce, le
// matin et à la fin (jamais le soir).
export async function postTresor(
  channelId,
  { dryRun = false, noPing = false, isPublic = false, requireActiveState = false, force = false, pnj = false } = {},
) {
  if (!isPublic) noPing = true;
  const config = await loadTresorConfig();
  const ping = isPublic && !noPing;
  const avecPnj = pnj && !isPublic;
  const state = await readState();

  if (state?.termine) return { termine: true };
  if (state && !dryRun && !force && !transitionPrete(state)) {
    return { skipped: true, reason: "pasEncore", phase: state.phase, publishedAt: state.publishedAt };
  }
  if (state && state.channelId !== channelId) return { wrongChannel: true, activeChannelId: state.channelId };
  if (!state && requireActiveState) return { skipped: true };

  const v = Date.now();

  // 1) Aucun état : jour d'annonce (jamais le Jour 1 directement), avec ping.
  // L'île de la partie est choisie ici (rotation) et gardée dans l'état.
  if (!state) {
    const ile = await prochaineIle();
    const embeds = [buildAnnonceEmbed(config, ile)];
    const components = [{ type: 1, components: [boutonRegles] }];
    if (dryRun) return { dryRun: true, phase: "annonce", ile, embeds, components };
    return publishAndWriteState(channelId, null, { phase: "annonce", jour: null, partieId: v.toString(36), ile, embeds, components, ping });
  }

  // 2) Annonce -> Jour 1 matin : nouvelle partie, premier indice
  if (state.phase === "annonce") {
    const partie = await genererNouvellePartie(config, state.ile ?? (await prochaineIle()));
    const embeds = [buildIndiceEmbed(config, partie, MATIN, 1, 0)];
    if (dryRun) return { dryRun: true, phase: MATIN, jour: 1, ile: partie.ile, embeds, components: COMPOSANTS_INDICE };
    await resetPartie();
    await writePartie(partie);
    await writeDerniereIle(partie.ile);
    const out = await publishAndWriteState(channelId, state, {
      phase: MATIN,
      jour: 1,
      partieId: state.partieId,
      ile: partie.ile,
      embeds,
      components: COMPOSANTS_INDICE,
      ping,
    });
    if (avecPnj) await faireJouerPnj(config, partie, MATIN, 1);
    return out;
  }

  // 3) Indice suivant (matin -> soir, soir -> matin du jour suivant) ou
  // révélation après le dernier soir
  const partie = await readPartie();
  if (!partie) throw new Error("Partie introuvable (tresor:partie) : npm run tresor:reset puis relance.");
  const estFin = state.phase === SOIR && state.jour >= config.duree_jours;

  if (estFin) {
    if (!dryRun) await releverPoints(partie.solution, config.bonus_kevina);
    const pionsParJoueur = await listPions();
    const ranking = buildRanking(
      await readPoints(),
      pionsParJoueur,
      partie.solution,
      await readUsernames(),
      await readCoutsLonguevue(config.longuevue_prix),
    );
    const manches = await listManches({ limit: 10 });
    const embeds = [await buildFinEmbed(partie, ranking, manches, pionsParJoueur, { partieId: state.partieId, v })];
    if (dryRun) return { dryRun: true, final: true, embeds };
    let winnerIds = null;
    if (isPublic) {
      const usernames = await readUsernames();
      const resolu = await Promise.all(
        ranking.map(async (r) => ({
          discordId: r.discordId,
          username: await nomAffiche(r.discordId, usernames[r.discordId]),
          points: r.points,
          coffres: r.coffres,
        })),
      );
      const max = ranking[0]?.points ?? 0;
      const vainqueurs = max > 0 ? resolu.filter((r) => memeRang(r, ranking[0])) : [];
      winnerIds = vainqueurs.map((r) => r.discordId);
      await archiveManche({
        resolvedAt: new Date().toISOString(),
        ranking: resolu,
        winners: vainqueurs.map((r) => r.username),
        winnerIds,
        maxPoints: max,
        ile: partie.ile,
        solution: partie.solution,
      });
    }
    const out = await publishAndWriteState(channelId, state, {
      phase: SOIR,
      jour: state.jour,
      partieId: state.partieId,
      ile: partie.ile,
      embeds,
      components: composantsFin(partie),
      ping,
      termine: true,
    });
    // Rôle des vainqueurs (salon public seulement) : retiré à ceux de la
    // partie précédente (manches[0], lue avant l'archivage), donné aux
    // nouveaux. Personne n'a marqué : le rôle est seulement retiré.
    if (winnerIds) {
      await transfererRole(process.env.DISCORD_GUILD_ID, ROLE_TRESOR_ID, {
        retirer: manches[0]?.winnerIds ?? [],
        ajouter: winnerIds,
        raison: "Vainqueur de la Carte au trésor",
        journal: "[Trésor] Rôle des vainqueurs :",
      });
    }
    return { ...out, final: true };
  }

  const suite = state.phase === MATIN ? { phase: SOIR, jour: state.jour } : { phase: MATIN, jour: state.jour + 1 };
  const embeds = [buildIndiceEmbed(config, partie, suite.phase, suite.jour, await compterChasseurs())];
  if (dryRun) return { dryRun: true, ...suite, embeds, components: COMPOSANTS_INDICE };
  await releverPoints(partie.solution, config.bonus_kevina);
  const out = await publishAndWriteState(channelId, state, {
    ...suite,
    partieId: state.partieId,
    ile: partie.ile,
    embeds,
    components: COMPOSANTS_INDICE,
    ping: ping && suite.phase === MATIN,
  });
  if (avecPnj) await faireJouerPnj(config, partie, suite.phase, suite.jour);
  return out;
}

// PNJ du salon de test : pions replacés après l'indice, puis compteur public
async function faireJouerPnj(config, partie, phase, jour) {
  await jouerPnj(numeroIndice(phase, jour), nombreIndices(config), partie.solution, partie.ile);
  await majCompteur(await readState(), { force: true });
}

// Compteur du message public (pied du dernier embed), lu par HLEN. Un PATCH
// toutes les 30 s au plus : un nouveau chasseur sauté apparaît à la mise à
// jour suivante ou avec le message suivant. `force` (PNJ du cron) ignore le
// limiteur.
export async function majCompteur(state, { force = false } = {}) {
  if (!state?.embeds?.length || !state.messageId || state.phase === "annonce" || state.termine) return false;
  if (!force && !(await reserverMajCompteur())) return false;
  const config = await loadTresorConfig();
  const chasseurs = await compterChasseurs();
  const embeds = state.embeds.map((e, i) =>
    i === state.embeds.length - 1 ? { ...e, footer: footerIndice(state.phase, state.jour, config, chasseurs) } : e,
  );
  try {
    const res = await discordFetch(`/channels/${state.channelId}/messages/${state.messageId}`, {
      method: "PATCH",
      body: JSON.stringify(versV2(embeds, state.components ?? [])),
    });
    if (!res.ok) console.warn(`[Trésor] Échec mise à jour du compteur (${res.status}).`);
  } catch (err) {
    console.warn("[Trésor] Erreur réseau à la mise à jour du compteur:", err.message);
  }
  return true;
}

// ── Interactions ──────────────────────────────────────────────────

async function patchOriginal(webhookUrl, payload) {
  if (!webhookUrl) return;
  try {
    await fetchDiscord(`${webhookUrl}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error("[Trésor] Échec PATCH:", err.message);
  }
}

const messageSeul = (content) => ({ content, embeds: [], components: [] });

// Partie en cours : renvoie l'état, ou null après avoir répondu au joueur
async function etatEnCours(webhookUrl) {
  const state = await readState();
  if (!state || state.phase === "annonce") {
    await patchOriginal(webhookUrl, messageSeul(`La chasse commence demain à ${heureCron("tresor")}.`));
    return null;
  }
  if (state.termine) {
    await patchOriginal(webhookUrl, messageSeul("La partie est terminée, regarde la révélation !"));
    return null;
  }
  return state;
}

// ── Carte privée (éphémère) ───────────────────────────────────────

// Brouillon du placement en cours : 3 caractères (pirate, ligne, colonne),
// chiffre de 0 à 5 ou « x », porté par le custom_id des boutons
const BROUILLON_VIDE = "xxx";
export const lireBrouillon = (texte) =>
  [...String(texte ?? BROUILLON_VIDE).padEnd(3, "x").slice(0, 3)].map((ch) => (/[0-5]/.test(ch) ? Number(ch) : null));
export const ecrireBrouillon = (b) => b.map((v) => (v === null ? "x" : String(v))).join("");
const CHAMPS = { tresor_pirate: 0, tresor_ligne: 1, tresor_colonne: 2 };

// Bouton de la longue-vue : offert la première fois, puis payant ; grisé une
// fois utilisé pour l'indice en cours
export function boutonLonguevue(lv, numero, prix) {
  const utilisee = lv.dernier === numero;
  return {
    type: 2,
    style: 2,
    label: utilisee ? "Vérifié pour cet indice" : lv.utilisations === 0 ? "Vérifier (offert)" : `Vérifier (${prix} 🪙)`,
    emoji: { name: "🔭" },
    custom_id: "tresor_verifier",
    disabled: utilisee,
  };
}

// 3 menus (pirate, colonne, ligne) et les boutons. Placer actif quand les
// trois sont choisis, Retirer quand un pirate l'est. `longuevue` : bouton
// Vérifier (repris tel quel par majBrouillon, qui ne lit pas Redis). `ile` :
// noms de l'équipage, l'id du lieu suit le brouillon dans les custom_id.
export function composantsCarte(brouillon, longuevue = null, ile = null) {
  const [p, l, c] = brouillon;
  const { id, pirates, ordreAffichage } = carteIle(ile);
  const b = `${ecrireBrouillon(brouillon)}:${id}`;
  const complet = p !== null && l !== null && c !== null;
  const menu = (custom_id, placeholder, options) => ({ type: 1, components: [{ type: 3, custom_id, placeholder, options }] });
  return [
    menu(
      "tresor_pirate",
      "Pirate",
      ordreAffichage.map((i) => ({ label: pirates[i].nom, value: String(i), emoji: { name: pirates[i].emoji }, default: p === i })),
    ),
    // Colonne avant ligne, dans l'ordre où l'on lit une case (D4)
    menu("tresor_colonne", "Colonne", [...COLS].map((x, i) => ({ label: `Colonne ${x}`, value: String(i), default: c === i }))),
    menu("tresor_ligne", "Ligne", [...Array(6).keys()].map((i) => ({ label: `Ligne ${i + 1}`, value: String(i), default: l === i }))),
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: complet ? `Placer ${pirates[p].nom} en ${nomCase(l * 6 + c)}` : "Placer",
          emoji: { name: "📍" },
          custom_id: `tresor_placer:${b}`,
          disabled: !complet,
        },
        { type: 2, style: 2, label: "Retirer", emoji: { name: "🗑️" }, custom_id: `tresor_retirer:${b}`, disabled: p === null },
        ...(longuevue ? [longuevue] : []),
      ],
    },
  ];
}

// Choix dans un menu : pure, réponse immédiate (type 7) qui remplace les
// composants. Le brouillon courant est lu dans le bouton Placer du message.
export function majBrouillon(message, customId, valeur) {
  const bouton = (message?.components ?? [])
    .flatMap((row) => row.components ?? [])
    .find((x) => String(x.custom_id ?? "").startsWith("tresor_placer:"));
  const [, texte, ile] = String(bouton?.custom_id ?? "").split(":");
  const brouillon = lireBrouillon(texte);
  const longuevue = (message?.components ?? []).flatMap((row) => row.components ?? []).find((x) => x.custom_id === "tresor_verifier") ?? null;
  const champ = CHAMPS[customId];
  const n = Number(valeur);
  if (champ !== undefined && Number.isInteger(n) && n >= 0 && n < 6) brouillon[champ] = n;
  return composantsCarte(brouillon, longuevue, ile);
}

// Vue éphémère : pions du joueur sur la carte et liste, menus (sauf pions
// bloqués). `message` : ligne d'en-tête (pion placé…).
async function vueCarte(state, discordId, { message = null } = {}) {
  const config = await loadTresorConfig();
  const [pions, lv] = await Promise.all([readPions(discordId), lireLonguevue(discordId)]);
  const bloque = pionsBloques(state, config);
  const { pirates, ordreAffichage } = carteIle(state.ile);
  const lignes = [];
  if (message) lignes.push(message, "");
  lignes.push(...ordreAffichage.map((i) => `${pirates[i].emoji} ${pirates[i].nom} : ${pions[i] === null ? "pas posé" : `**${nomCase(pions[i])}**`}`));
  if (lv.utilisations) {
    const cout = coutLonguevue(lv.utilisations, config.longuevue_prix);
    lignes.push("", `🔭 Longue-vue : ${lv.utilisations} utilisée${lv.utilisations > 1 ? "s" : ""} (${cout ? `−${cout} 🪙` : "offerte"})`);
  }
  lignes.push(
    "",
    bloque
      ? `🔒 Pions bloqués depuis minuit. Révélation vers ${horaires().matin}.`
      : "Choisis un pirate, une colonne et une ligne, puis **Placer**.",
  );
  return {
    content: "",
    embeds: [{ title: "🗺️ Ma carte", description: lignes.join("\n"), color: TRESOR_COLOR, image: { url: urlPions(pions, state.ile) } }],
    components: bloque
      ? []
      : composantsCarte(lireBrouillon(BROUILLON_VIDE), boutonLonguevue(lv, numeroIndice(state.phase, state.jour), config.longuevue_prix), state.ile),
  };
}

// Texte d'une erreur repérée par la longue-vue (`ile` : noms de l'équipage)
export function texteErreur(e, ile = null) {
  const { pirates } = carteIle(ile);
  const noms = e.pirates.map((p) => pirates[p].nom);
  const nomsPirates = noms.length === 1 ? noms[0] : `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}`;
  if (e.meme) return `${nomsPirates} sont sur la même ${e.meme}.`;
  return e.pirates.length === 1
    ? `Le pion de ${noms[0]} contredit l'indice ${e.indice}.`
    : `Les pions de ${nomsPirates} contredisent l'indice ${e.indice}.`;
}

// Longue-vue : vérifie les pions posés contre les indices publiés et la règle
// d'un coffre par ligne et par colonne. Une fois par indice, la première de
// la partie offerte, puis longuevue_prix pièces (déduites au classement).
export async function handleLonguevue(webhookUrl, discordId) {
  try {
    const state = await etatEnCours(webhookUrl);
    if (!state) return;
    const config = await loadTresorConfig();
    if (pionsBloques(state, config)) {
      await patchOriginal(webhookUrl, await vueCarte(state, discordId));
      return;
    }
    const pions = await readPions(discordId);
    if (!nbPionsPoses(pions)) {
      await patchOriginal(webhookUrl, await vueCarte(state, discordId, { message: "🔭 Pose d'abord des pions à vérifier." }));
      return;
    }
    const numero = numeroIndice(state.phase, state.jour);
    const n = await utiliserLonguevue(discordId, state.partieId, numero);
    if (n === null) {
      await patchOriginal(webhookUrl, await vueCarte(state, discordId, { message: "🔭 Déjà utilisée pour cet indice : elle se recharge au prochain." }));
      return;
    }
    const [{ verifierCarte }, partie] = await Promise.all([import("../../services/tresorGenerateur.js"), readPartie()]);
    const erreurs = verifierCarte(pions, partie, numero);
    const prix = n === 1 ? "offerte" : `−${config.longuevue_prix} 🪙`;
    const tous = nbPionsPoses(pions) === pions.length;
    const message = erreurs.length
      ? [`🔭 Longue-vue (${prix}) : ${pluriel(erreurs.length, "erreur")}`, ...erreurs.map((e) => `- ${texteErreur(e, state.ile)}`)].join("\n")
      : `🔭 Longue-vue (${prix}) : ${tous ? "tes pions respectent" : "tes pions posés respectent"} tous les indices publiés.`;
    await patchOriginal(webhookUrl, await vueCarte(state, discordId, { message }));
  } catch (err) {
    console.error("[Trésor] Échec longue-vue:", err.message);
  }
}

export async function handleCarte(webhookUrl, discordId) {
  try {
    const state = await etatEnCours(webhookUrl);
    if (!state) return;
    await patchOriginal(webhookUrl, await vueCarte(state, discordId));
  } catch (err) {
    console.error("[Trésor] Échec Ma carte:", err.message);
  }
}

// Placer (`retirer` : enlever le pion du pirate choisi)
export async function handlePion(webhookUrl, brouillonTexte, discordId, username, { retirer = false } = {}) {
  try {
    const state = await etatEnCours(webhookUrl);
    if (!state) return;
    const config = await loadTresorConfig();
    if (pionsBloques(state, config)) {
      await patchOriginal(webhookUrl, await vueCarte(state, discordId));
      return;
    }
    const [p, l, c] = lireBrouillon(brouillonTexte);
    if (p === null || (!retirer && (l === null || c === null))) {
      await patchOriginal(webhookUrl, await vueCarte(state, discordId, { message: "Choisis d'abord un pirate, une colonne et une ligne." }));
      return;
    }
    const cell = retirer ? null : l * 6 + c;
    const r = await placerPion(discordId, p, cell, { ile: state.ile, username });
    const pir = carteIle(state.ile).pirates[p];
    let message;
    if (r.statut === "obstacle") {
      const carte = carteIle(state.ile);
      message = `On ne creuse pas sous un obstacle : en ${nomCase(cell)}, il y a ${carte.nomsObstacles[carte.obstacleDe(cell)]}.`;
    }
    else if (r.statut !== "ok") message = "Placement impossible.";
    else message = retirer ? `🗑️ Pion de ${pir.nom} retiré.` : `📍 ${pir.emoji} ${pir.nom} placé en **${nomCase(cell)}**.`;
    await patchOriginal(webhookUrl, await vueCarte(state, discordId, { message }));
    // Compteur public : premier pion du joueur dans la partie
    if (r.statut === "ok" && r.premier) await majCompteur(state);
  } catch (err) {
    console.error("[Trésor] Échec pion:", err.message);
  }
}

// ── Règles ────────────────────────────────────────────────────────

function buildReglesEmbed(config, ile) {
  const h = horaires();
  return {
    title: "📖 Règles de la Carte au trésor",
    description: [
      `Kévina et 5 pirates ont enterré chacun un coffre plein d'or ${carteIle(ile).lieu}. Celui de Kévina vaut ${valeurKevina(config.bonus_kevina)}.`,
      "",
      `- Un coffre par ligne et par colonne, jamais sous un obstacle (${carteIle(ile).obstaclesRegles}).`,
      `- On peut creuser sous un repère (${carteIle(ile).reperesRegles}).`,
      `- Un indice chaque jour à ${h.matin} et à ${h.soir}, pendant ${config.duree_jours} jours.`,
      "- Place tes 6 pions avec 🗺️ *Ma carte* et déplace-les quand tu veux.",
      `- 🔭 *Vérifier* (dans Ma carte) : Kévina signale les pions qui contredisent un indice. Une fois par indice, la première offerte, puis ${config.longuevue_prix} 🪙.`,
      `- À chaque nouvel indice et à la révélation, chaque pion bien placé rapporte 1 🪙 (${config.bonus_kevina} pour Kévina), dévoilé à la révélation.`,
      `- Pions bloqués le Jour ${config.duree_jours} à minuit, révélation le lendemain matin.`,
      `- Les vainqueurs reçoivent le rôle ${ROLE_VAINQUEURS} jusqu'à la partie suivante.`,
      "",
      "*À côté* : case voisine par un côté. *Au bord* : ligne 1 ou 6, colonne A ou F.",
    ].join("\n"),
    color: TRESOR_COLOR,
  };
}

// Rappel des 14 indices d'une partie terminée (éphémère), pour retracer ses erreurs
export async function handleIndices(webhookUrl, graine) {
  try {
    const [config, partie] = await Promise.all([loadTresorConfig(), readPartie()]);
    if (!partie || String(partie.graine) !== String(graine)) {
      await patchOriginal(webhookUrl, messageSeul("Les indices de cette partie ne sont plus disponibles."));
      return;
    }
    const embed = {
      title: `📜 Les ${nombreIndices(config)} indices`,
      description: partie.indices.map((ind, i) => `${i + 1}\\. ${ind.texte}`).join("\n"),
      color: TRESOR_COLOR,
    };
    await patchOriginal(webhookUrl, { embeds: [embed], components: [] });
  } catch (err) {
    console.error("[Trésor] Échec Indices:", err.message);
  }
}

export async function handleRegles(webhookUrl) {
  try {
    const [config, state] = await Promise.all([loadTresorConfig(), readState()]);
    await patchOriginal(webhookUrl, { embeds: [buildReglesEmbed(config, state?.ile)], components: [] });
  } catch (err) {
    console.error("[Trésor] Échec Règles:", err.message);
  }
}
