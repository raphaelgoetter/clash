// ============================================================
// cachecache.js — Handlers Discord de Cache-cache (mini-jeu collaboratif du
// jeudi soir, voir jeux/services/cachecache.js). Post public : bilan de la
// manche précédente si personne ne l'a trouvée, puis nouvelle manche (plateau,
// boutons « Proposer » et « Mes essais »). Les indices restent privés
// (éphémères) ; le plateau public ne montre que le nombre de propositions.
// À la victoire : annonce avec l'image, le ping et le bouton « Manche
// précédente » en nouveau message, le message de la manche est supprimé.
// Le bouton est retiré de l'annonce à la manche suivante.
// Publication : jeux/scripts/postCacheCache.js (cron du jeudi).
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import { cibleNotification, champsNotification } from "../../services/notification.js";
import { piedProchaineManche } from "./participantsManche.js";
import { deletePreviousRoundMessage, editRoundMessage } from "@clash/commun/discordMessages.js";
import { boutonManchePrecedente } from "./manchePrecedente.js";
import {
  paliersPour,
  plageDe,
  milliers,
  PLAGE_MAX,
  readState,
  jourDeManche,
  joueursDuJour,
  writeState,
  readRecord,
  compteurs,
  bilanManche,
  startNewGame,
  alreadyPostedThisWeek,
  essaisDuJoueur,
  indice,
  proposer,
  blocageProposition,
  reserverMaj,
} from "../../services/cachecache.js";
import { queryPlateau, queryVictoire } from "../../services/cachecacheImage.js";
import { URL_JEUX } from "../../services/urlJeux.js";

const CACHECACHE_COLOR = 0x4a5488;
const API = "https://discord.com/api/v10";

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

// ── Message public ────────────────────────────────────────────────

// Image du plateau : manche et nombre d'essais (clé de cache), le reste est
// lu dans Redis au rendu
function urlPlateau({ gameId, essais }) {
  return `${URL_JEUX}/api/cachecache/plateau?${queryPlateau({ gameId, essais })}`;
}

// Image de victoire (Kévina et sa pancarte) : postée dans l'annonce de victoire
function urlVictoire(trouve, nouveauRecord) {
  const { nombre, essais, joueurs, pseudo } = trouve;
  return `${URL_JEUX}/api/cachecache/victoire?${queryVictoire({ nombre, essais, joueurs, pseudo, record: nouveauRecord })}`;
}

// Charge les images des embeds avant l'envoi : rendues à froid (polices Blob,
// resvg), elles peuvent dépasser le délai de Discord, qui les enregistre alors
// en 0 × 0 et ne les affiche pas. Préchargées, elles sont servies depuis le
// cache CDN.
async function prechargerImages(embeds) {
  const urls = embeds.map((e) => e.image?.url).filter(Boolean);
  await Promise.all(urls.map((url) => fetch(url, { signal: AbortSignal.timeout(10000) }).catch(() => null)));
}

function lignePaliers(plage) {
  // « 🔥 tu brûles (200 ou moins), tu chauffes (500 ou moins), …, 🧊 tu gèles (plus loin) »
  return paliersPour(plage)
    .map((p) => `${p.texte} (${p.max === Infinity ? "plus loin" : `${milliers(p.max)} ou moins`})`)
    .join(", ");
}

// Pied de la manche : joueurs du jour et passage au jour suivant (minuit,
// heure de Paris, comme `jourDeJeu()`).
const footerManche = (joueursJour) => ({
  text: `🔎 ${pluriel(joueursJour, "joueur")} aujourd'hui · Une proposition par jour, nouveau jour à minuit`,
});

export function buildMancheEmbed({
  gameId = null,
  essais = 0,
  trouve = null,
  nouveauRecord = false,
  plage = PLAGE_MAX,
  jour = 1,
  joueursJour = 0,
}) {
  if (trouve) return buildMancheCloseEmbed(trouve, nouveauRecord);
  return {
    title: `🫣 Cache-cache (Jour ${jour})`,
    description: [
      `Kévina s'est cachée derrière un nombre entre **1** et **${milliers(plage)}**. Trouvez-la tous ensemble !`,
      "",
      "- **Une proposition par jour** et par joueur.",
      "- Kévina te répond en privé si tu chauffes ou si tu gèles, jamais si c'est plus haut ou plus bas.",
      `- Indices selon l'écart : ${lignePaliers(plage)}.`,
      "- À vous de partager vos indices ici : celui qui trouve fait gagner tout le serveur !",
    ].join("\n"),
    image: { url: urlPlateau({ gameId, essais }) },
    color: CACHECACHE_COLOR,
    footer: footerManche(joueursJour),
  };
}

// Manche close, si l'annonce de victoire a échoué (sinon le message de la
// manche est supprimé) : une ligne et l'image de victoire.
function buildMancheCloseEmbed(trouve, nouveauRecord) {
  return {
    title: "🫣 Cache-cache",
    description: `Kévina a été trouvée au **${milliers(trouve.nombre)}** par **${trouve.pseudo}**.`,
    image: { url: urlVictoire(trouve, nouveauRecord) },
    color: CACHECACHE_COLOR,
  };
}

/** Embed de l'annonce de victoire (pur) : image « Coucou ! », chiffres dans l'image. */
export function buildVictoireEmbed(trouve, nouveauRecord) {
  return {
    title: "🫣 Cache-cache : trouvée !",
    description: `🎉 **${trouve.pseudo}** a trouvé Kévina au **${milliers(trouve.nombre)}** ! Tout le serveur gagne.`,
    image: { url: urlVictoire(trouve, nouveauRecord) },
    color: CACHECACHE_COLOR,
    footer: { text: piedProchaineManche("jeudi") },
  };
}

export function buildMancheComponents(gameId, { trouve = false } = {}) {
  // Manche close : plus aucun bouton
  if (trouve) return [];
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 1, label: "🔎 Proposer un nombre", custom_id: `cachecache_proposer:${gameId}`, disabled: trouve },
        { type: 2, style: 2, label: "📜 Mes essais", custom_id: `cachecache_essais:${gameId}` },
      ],
    },
  ];
}

/** Texte du bilan de la manche précédente (pur), null si rien à dire. */
// Manche trouvée : rien, la victoire a déjà été annoncée à chaud.
export function texteBilan(bilan) {
  if (!bilan || bilan.trouve) return null;
  const { cible, essais, joueurs } = bilan;
  if (essais === 0) return `La semaine dernière, personne n'a cherché Kévina : elle se cachait au **${cible}**.`;
  return `La semaine dernière, personne n'a trouvé Kévina : elle se cachait au **${cible}** (${pluriel(essais, "essai")} par ${pluriel(joueurs, "joueur")}).`;
}

// ── Publication d'une manche ──────────────────────────────────────
// `force` ignore le garde-fou anti-double-post (rattrapage manuel).

export async function postCacheCache(channelId, { dryRun = false, noPing = false, isPublic = false, force = false } = {}) {
  // Verrou : jamais de ping hors salon public, quel que soit noPing
  if (!isPublic) noPing = true;

  const previousState = await readState();
  const bilanTexte = texteBilan(await bilanManche(previousState));

  if (dryRun) {
    const embed = buildMancheEmbed({});
    const pingRoleId = noPing ? null : await cibleNotification();
    return { dryRun: true, bilan: bilanTexte, embed, components: buildMancheComponents("apercu"), pingRoleId };
  }

  if (!force && (await alreadyPostedThisWeek())) {
    return { skipped: true, reason: "already-posted-this-week" };
  }

  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");

  const state = await startNewGame(channelId);
  const embeds = [
    ...(bilanTexte ? [{ title: "🫣 Cache-cache : le bilan", description: bilanTexte, color: CACHECACHE_COLOR }] : []),
    buildMancheEmbed({ gameId: state.gameId, plage: plageDe(state) }),
  ];
  const roleId = noPing ? null : await cibleNotification();
  await prechargerImages(embeds);
  const res = await fetchDiscord(`${API}/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ embeds, components: buildMancheComponents(state.gameId), ...champsNotification(roleId) }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
  }
  const message = await res.json();
  // Relecture : une proposition a pu arriver entre-temps (rare)
  const courant = (await readState()) ?? state;
  // roleId : cible de la notification, reprise par l'annonce de victoire
  const finalState = { ...courant, messageId: message.id, roleId, embedsBilan: embeds.length > 1 ? [embeds[0]] : [] };
  await writeState(finalState);
  // Ancien message supprimé : ses boutons ne mèneraient plus à rien
  await deletePreviousRoundMessage(previousState, "Cache-cache");
  // Annonce de victoire gardée, sans son bouton « Manche précédente », qui
  // montrerait désormais la manche qu'elle annonce
  if (previousState?.annonceId) {
    await editRoundMessage({ channelId: previousState.channelId, messageId: previousState.annonceId }, { components: [] }, "Cache-cache");
  }
  return { state: finalState, message, bilan: bilanTexte };
}

/**
 * Met à jour le plateau du message public (au plus une fois / 30 s, sauf
 * `force`). Manche trouvée (annonce en échec) : une ligne et l'image de
 * victoire, bilan et boutons retirés.
 */
export async function majMessagePublic(state, { force = false } = {}) {
  if (!state?.messageId || !state.channelId) return false;
  if (!force && !(await reserverMaj(state.gameId))) return false;
  const [{ essais }, joueursJour, record] = await Promise.all([
    compteurs(state.gameId),
    joueursDuJour(state.gameId),
    state.trouve ? readRecord(plageDe(state)) : null,
  ]);
  const embed = buildMancheEmbed({
    gameId: state.gameId,
    essais,
    trouve: state.trouve,
    nouveauRecord: record?.gameId === state.gameId,
    plage: plageDe(state),
    jour: jourDeManche(state),
    joueursJour,
  });
  const embeds = [...(state.trouve ? [] : (state.embedsBilan ?? [])), embed];
  await prechargerImages(embeds);
  try {
    const res = await fetchDiscord(`${API}/channels/${state.channelId}/messages/${state.messageId}`, {
      method: "PATCH",
      headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ embeds, components: buildMancheComponents(state.gameId, { trouve: Boolean(state.trouve) }) }),
    });
    if (!res.ok) console.warn(`[Cache-cache] Échec mise à jour du plateau (${res.status}).`);
  } catch (err) {
    console.warn("[Cache-cache] Erreur réseau à la mise à jour du plateau:", err.message);
  }
  return true;
}

/** Corps de l'annonce de victoire (pur) : ping du rôle si la manche l'a
 * notifié (`state.roleId`, absent hors salon public), bouton « Manche
 * précédente » s'il y en a une (`state.precedente`). */
export function corpsAnnonceVictoire(state, r) {
  const notification = champsNotification(state?.roleId);
  return {
    embeds: [buildVictoireEmbed(r, r.nouveauRecord)],
    ...(state?.precedente ? { components: [{ type: 1, components: [boutonManchePrecedente("cachecache")] }] } : {}),
    ...(notification.content ? notification : { allowed_mentions: { parse: [] } }),
  };
}

// Annonce publique de la victoire, nouveau message en bas du salon avec
// l'image « Coucou ! ». Renvoie son identifiant, null en cas d'échec.
async function annoncerVictoire(state, r) {
  const corps = corpsAnnonceVictoire(state, r);
  await prechargerImages(corps.embeds);
  try {
    const res = await fetchDiscord(`${API}/channels/${state.channelId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
    if (res.ok) return (await res.json()).id;
    console.warn(`[Cache-cache] Échec de l'annonce de victoire (${res.status}).`);
  } catch (err) {
    console.warn("[Cache-cache] Échec de l'annonce de victoire:", err.message);
  }
  return null;
}

// ── Interactions ──────────────────────────────────────────────────

export function buildProposerModal(gameId, plage = PLAGE_MAX) {
  return {
    custom_id: `cachecache_proposer_modal:${gameId}`,
    title: "Où se cache Kévina ?",
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: "cachecache_nombre",
            style: 1,
            label: `Ton nombre (1 à ${milliers(plage)})`,
            placeholder: `Ex. ${plage / 2}`,
            required: true,
            min_length: 1,
            max_length: 6,
          },
        ],
      },
    ],
  };
}

async function postEphemeral(webhookUrl, content) {
  if (!webhookUrl) return;
  try {
    await fetchDiscord(`${webhookUrl}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
  } catch (err) {
    console.error("[Cache-cache] Échec PATCH réponse éphémère:", err.message);
  }
}

/** Réponse privée du bouton « Manche précédente » (pure). */
export function texteManchePrecedente(p) {
  if (!p) return "Pas encore de manche précédente.";
  const chiffres = `${pluriel(p.essais, "essai")} par ${pluriel(p.joueurs, "joueur")}`;
  // Gagnant et nombre inconnus (manche résumée après coup) : les chiffres seuls
  if (p.trouve && (p.trouve.nombre == null || !p.trouve.pseudo)) return `Kévina a été trouvée en ${chiffres}.`;
  return p.trouve
    ? `Kévina a été trouvée au **${milliers(p.trouve.nombre)}** par **${p.trouve.pseudo}** (${chiffres}).`
    : `Personne n'a trouvé Kévina : elle se cachait au **${milliers(p.cible)}** (${chiffres}).`;
}

// Bouton « ⏮️ Manche précédente » de l'annonce de victoire : résumé
// enregistré au lancement de la manche en cours (`state.precedente`).
export async function handleManchePrecedente(webhookUrl) {
  let payload;
  try {
    const p = (await readState())?.precedente ?? null;
    payload = p
      ? { embeds: [{ title: "⏮️ Cache-cache : manche précédente", description: texteManchePrecedente(p), color: CACHECACHE_COLOR }] }
      : { content: texteManchePrecedente(null) };
  } catch (err) {
    payload = { content: `⚠️ ${err.message}` };
  }
  if (!webhookUrl) return;
  try {
    await fetchDiscord(`${webhookUrl}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error("[Cache-cache] Échec PATCH manche précédente:", err.message);
  }
}

/** Liste privée des essais du joueur (pure). */
export function texteMesEssais(mesEssais) {
  if (!mesEssais.length) return "Tu n'as encore rien proposé cette semaine.";
  return ["**Tes essais :**", ...mesEssais.map((e) => `- ${e.nombre} : ${e.indice}`)].join("\n");
}

/** Réponse privée à une proposition (pure). */
export function texteReponse(r) {
  const liste = texteMesEssais(r.mesEssais);
  switch (r.statut) {
    case "fermee":
      return r.trouve
        ? `Kévina a déjà été trouvée au **${r.trouve.nombre}** par ${r.trouve.pseudo}. Nouvelle manche jeudi prochain !`
        : "⚠️ Cette manche est terminée.";
    case "invalide":
      return `⚠️ Propose un nombre entier entre 1 et ${milliers(r.plage ?? PLAGE_MAX)}.\n\n${liste}`;
    case "redite":
      return `Tu as déjà proposé **${r.nombre}** : ${r.indice}. Choisis un autre nombre !\n\n${liste}`;
    case "deja_joue":
      return `Tu as déjà fait ta proposition du jour. Prochaine proposition à partir de minuit !\n\n${liste}`;
    case "trouve":
      return `🎉 **${r.nombre}** : tu as trouvé Kévina ! Tout le serveur gagne, bravo !`;
    default:
      return [
        r.dejaPropose ? `**${r.nombre}** avait déjà été proposé par un autre joueur. Ton essai du jour compte quand même :` : null,
        `**${r.nombre}** : ${r.indice} !`,
        "",
        liste,
      ]
        .filter((l) => l != null)
        .join("\n");
  }
}

/**
 * Réponse au clic sur « Proposer » : message privé si le joueur a déjà joué
 * aujourd'hui (ou manche close), sinon la Modal. En cas d'erreur Redis, la
 * Modal s'ouvre quand même : `proposer()` refait le contrôle à l'envoi.
 */
export async function reponseBoutonProposer(gameId, discordId) {
  try {
    const r = await blocageProposition(gameId, discordId);
    if (r.statut !== "ok") return { type: 4, data: { flags: 64, content: texteReponse(r) } };
    return { type: 9, data: buildProposerModal(gameId, r.plage) };
  } catch (_) {}
  return { type: 9, data: buildProposerModal(gameId) };
}

export async function handleProposerSubmit(webhookUrl, gameId, discordId, username, saisie) {
  try {
    const r = await proposer(gameId, discordId, username, saisie);
    await postEphemeral(webhookUrl, texteReponse(r));
    if (r.statut === "trouve") {
      const state = await readState();
      const annonceId = await annoncerVictoire(state, r);
      if (annonceId) {
        // L'annonce dit tout : le message de la manche est supprimé
        await deletePreviousRoundMessage(state, "Cache-cache");
        await writeState({ ...((await readState()) ?? state), messageId: null, annonceId });
      } else {
        // Annonce en échec : la victoire s'affiche sur le message de la manche
        await majMessagePublic(state, { force: true });
      }
    } else if (r.statut === "rate") {
      await majMessagePublic(await readState());
    }
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}

export async function handleMesEssais(webhookUrl, gameId, discordId) {
  try {
    const state = await readState();
    if (!state || state.gameId !== gameId) {
      await postEphemeral(webhookUrl, "⚠️ Cette manche est terminée.");
      return;
    }
    const mes = (await essaisDuJoueur(gameId, discordId)).map((n) => ({ nombre: n, indice: indice(n, state.cible, plageDe(state)) }));
    const fin = state.trouve ? `\n\nKévina a été trouvée au **${state.trouve.nombre}** par ${state.trouve.pseudo}.` : "";
    await postEphemeral(webhookUrl, `${texteMesEssais(mes)}${fin}`);
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}
