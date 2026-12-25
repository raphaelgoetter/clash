// ============================================================
// zoom.js — Handlers Discord pour le jeu "Zoom truc" (devine l'objet
// zoomé à l'extrême). Embed, bouton indice, modal, DM. La publication
// d'une partie passe uniquement par jeux/scripts/postZoom.js.
// Miroir structurel de jeux/discord/handlers/frames.js, avec deux
// différences : un seul palier d'indice (-3 pts, pas 2 comme Frame), et
// l'indice est une IMAGE (dézoom) plutôt qu'un texte — la réponse au clic
// est donc un embed éphémère avec image, jamais un simple texte.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import {
  loadZoomCatalog,
  resolveZoomEntry,
  getCurrentSeasonId,
  readState,
  writeState,
  readParticipant,
  countPlayers,
  startNewGame,
  pickNextZoomIndex,
  checkAnswer,
  recordAttempt,
  recordHintUsed,
  markSolved,
  archiveSolve,
  computeSeasonRanking,
  getSeasonManches,
  getSeasonMancheNumber,
  getZoomRoundLabel,
  previewSeasonManche,
  computeSeasonMancheTotal,
  findTiedRank,
  alreadyPostedThisWeek,
} from "../../services/zoom.js";
import { nomSaison } from "../../services/saison.js";
import { isRefonteSeason } from "../../services/refonte.js";
import { CLASH_JOUR } from "../../services/jeuxclash.js";
import { cibleNotification, champsNotification } from "../../services/notification.js";
import { resolveDisplayName } from "@clash/commun/discordUsers.js";
import { deletePreviousRoundMessage } from "@clash/commun/discordMessages.js";
import { URL_JEUX } from "../../services/urlJeux.js";
import { boutonManchePrecedente, creerHandlerManchePrecedente, decrireParReponse } from "./manchePrecedente.js";
import { piedProchaineManche, suivreParticipants } from "./participantsManche.js";
import { signalerTrouveManche } from "./plusRapides.js";

const ZOOM_COLOR = 0xe67e22;

// Remplace le pseudo figé de chaque entrée par le pseudo Discord actuel —
// voir le commentaire équivalent dans frames.js.
async function resolveRankingPseudos(ranking) {
  return Promise.all(
    ranking.map(async (entry) => ({
      ...entry,
      pseudo: await resolveDisplayName(entry.discordId, entry.pseudo),
    })),
  );
}

// ── Embed / composants du post ────────────────────────────────

function buildZoomEmbed({ seasonId, seasonManche, seasonMancheTotal, gameId, cacheBust }) {
  // Vendredi (Jeux visuels), puis mardi dans le groupe Curiosités (jeuxclash.js).
  const jour = isRefonteSeason("clash", seasonId) ? CLASH_JOUR : "vendredi";
  return {
    title: `🔍 Le jeu du ${jour} : Zoom truc !`,
    description:
      `**${nomSaison(seasonId)} · Manche ${seasonManche}/${seasonMancheTotal}**\n\n` +
      "Un objet zoomé à l'extrême. Devine ce que c'est !\n\n" +
      "**Barème**\n" +
      "- Réponse exacte du 1er coup sans indice : **10 pts**\n" +
      "- Chaque tentative incorrecte : **-1 pt**\n" +
      "- Indice utilisé : **-3 pts**\n\n" +
      "**Merci de ne pas spoiler, sinon c'est pas drôle !**",
    // gameId= épingle l'image de CETTE manche précise, même raisonnement que
    // Frame (getFrameImageByGameId) — voir frames.js.
    image: {
      url: `${URL_JEUX}/api/zoom/image?gameId=${gameId}&v=${cacheBust}`,
    },
    color: ZOOM_COLOR,
    footer: {
      text: piedProchaineManche(jour),
    },
  };
}

function buildZoomComponents(gameId) {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 2, label: "🔍 Indice", custom_id: `zoom_hint:${gameId}` },
        { type: 2, style: 1, label: "📝 Répondre", custom_id: `zoom_answer:${gameId}` },
        boutonManchePrecedente("zoom"),
      ],
    },
  ];
}

export function buildAnswerModal(gameId) {
  return {
    custom_id: `zoom_answer_modal:${gameId}`,
    title: "Quel est cet objet ?",
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: "zoom_answer_input",
            style: 1,
            label: "Ta réponse",
            placeholder: "Nom de l'objet…",
            required: true,
            max_length: 60,
          },
        ],
      },
    ],
  };
}

// ── Récapitulatif de fin de saison ──────────────────────────────
// Structure identique à frames.js (mêmes règles : top 20, scores à 0 exclus,
// médailles avec gestion des ex-aequo).

const SEASON_RECAP_MAX_PLAYERS = 20;
const SEASON_RECAP_MEDALS = ["🥇", "🥈", "🥉"];

function buildSeasonRecapEmbed(seasonRanking, endedSeasonId, newSeasonId, manchesPlayed) {
  const nonZero = seasonRanking.filter((r) => r.totalScore > 0);
  const shown = nonZero.slice(0, SEASON_RECAP_MAX_PLAYERS);
  const hiddenCount = nonZero.length - shown.length;

  const lines = [
    "**Classement final :**",
    ...shown.map((entry) => {
      const rank = findTiedRank(shown, entry.discordId, "totalScore");
      const tiedCount = shown.filter((e) => e.totalScore === entry.totalScore).length;
      const label = tiedCount === 1 && rank <= 3 ? SEASON_RECAP_MEDALS[rank - 1] : `${rank}\\.`;
      return `${label} ${entry.pseudo} (${entry.totalScore} pts)`;
    }),
  ];
  if (hiddenCount > 0) {
    lines.push(`… et ${hiddenCount} autre${hiddenCount > 1 ? "s" : ""} joueur${hiddenCount > 1 ? "s" : ""}`);
  }
  if (manchesPlayed?.length > 0) {
    lines.push("", "**Manches de la saison :**", ...manchesPlayed.map((m) => `Manche ${m.seasonManche} : ${m.label}`));
  }
  lines.push("", newSeasonId == null ? "Bravo à tous !" : `Bravo à tous ! Rendez-vous juste après pour le lancement de la ${nomSaison(newSeasonId)}.`);

  return {
    title: `🏆 Fin de la ${nomSaison(endedSeasonId)} « Zoom truc » !`,
    description:
      `Merci aux ${seasonRanking.length} joueur${seasonRanking.length > 1 ? "s" : ""} qui ont participé à ce mini-jeu cette saison.\n\n` +
      lines.join("\n"),
    color: ZOOM_COLOR,
  };
}

async function getSeasonManchesPlayed(seasonId) {
  const gameIds = await getSeasonManches(seasonId);
  const manches = await Promise.all(
    gameIds.map(async (gameId) => ({
      seasonManche: await getSeasonMancheNumber(seasonId, gameId),
      label: await getZoomRoundLabel(gameId),
    })),
  );
  return manches.filter((m) => m.seasonManche != null && m.label != null).sort((a, b) => a.seasonManche - b.seasonManche);
}

// Exportée : appelée directement par jeux/scripts/postJeuxClash.js sous
// l'alternance avec Trivia (voir jeux/services/jeuxclash.js) — le jeu
// qui reprend la main après la saison de l'autre ne "verrait" sinon la
// transition que 2 saisons plus tard (voir skipSeasonRecap sur postZoom).
export async function postSeasonRecap(channelId, endedSeasonId, newSeasonId, { noPing = false, isPublic = false } = {}) {
  // Verrou : jamais de ping hors salon public, quel que soit noPing
  if (!isPublic) noPing = true;
  const token = process.env.DISCORD_TOKEN;
  const seasonRanking = await computeSeasonRanking(endedSeasonId);
  if (seasonRanking.length === 0) return;

  const resolvedRanking = await resolveRankingPseudos(seasonRanking);
  const manchesPlayed = await getSeasonManchesPlayed(endedSeasonId);
  const embed = buildSeasonRecapEmbed(resolvedRanking, endedSeasonId, newSeasonId, manchesPlayed);
  const roleId = noPing ? null : await cibleNotification();
  const res = await fetchDiscord(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [embed], ...champsNotification(roleId) }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi récap de saison (${res.status}): ${errText}`);
  }
}

// ── Publication (appelée uniquement par jeux/scripts/postZoom.js) ──

// `force` ignore le garde-fou anti-double-post (alreadyPostedThisWeek) —
// utile pour rattraper un créneau manqué à la main, jamais depuis le cron.
export async function postZoom(channelId, { dryRun = false, noPing = false, isPublic = false, force = false, skipSeasonRecap = false } = {}) {
  // Verrou : jamais de ping hors salon public, quel que soit noPing
  if (!isPublic) noPing = true;
  if (dryRun) {
    const catalog = await loadZoomCatalog();
    const state = await readState();
    const previewIndex = pickNextZoomIndex(state, catalog);
    const previewEntry = catalog[previewIndex];
    const gameId = previewEntry.id;
    const seasonId = await getCurrentSeasonId();
    const seasonManche = await previewSeasonManche(seasonId);
    const seasonMancheTotal = computeSeasonMancheTotal(seasonManche);
    const embed = buildZoomEmbed({ seasonId, seasonManche, seasonMancheTotal, gameId, cacheBust: Date.now() });
    const components = buildZoomComponents(gameId);
    const pingRoleId = noPing ? null : await cibleNotification();

    let seasonRecapEmbed = null;
    if (state?.seasonId != null && seasonId != null && state.seasonId !== seasonId) {
      const seasonRanking = await computeSeasonRanking(state.seasonId);
      if (seasonRanking.length > 0) {
        const resolvedRanking = await resolveRankingPseudos(seasonRanking);
        const manchesPlayed = await getSeasonManchesPlayed(state.seasonId);
        seasonRecapEmbed = buildSeasonRecapEmbed(resolvedRanking, state.seasonId, seasonId, manchesPlayed);
      }
    }

    return { dryRun: true, entry: previewEntry, embed, components, seasonRecapEmbed, pingRoleId };
  }

  if (!force && (await alreadyPostedThisWeek())) {
    return { skipped: true, reason: "already-posted-this-week" };
  }

  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");

  const previousState = await readState();
  const newSeasonId = await getCurrentSeasonId();
  // skipSeasonRecap : en alternance avec Trivia (une saison sur deux, voir
  // jeux/services/jeuxclash.js), Zoom ne poste pas CHAQUE saison. Si on se
  // fiait à cette comparaison seule, une reprise après une saison Trivia
  // comparerait previousState.seasonId (vieux d'un
  // cycle complet) au newSeasonId courant et re-déclencherait à tort un
  // récap déjà posté en temps voulu par jeux/scripts/postJeuxClash.js (qui suit
  // sa PROPRE trace de saison, partagée entre les deux jeux, et passe
  // skipSeasonRecap:true ici pour rester la SEULE source du récap).
  // Comportement inchangé pour un appel direct/manuel (skipSeasonRecap reste
  // false par défaut, jeux/scripts/postZoom.js).
  if (
    !skipSeasonRecap &&
    previousState?.seasonId != null &&
    newSeasonId != null &&
    previousState.seasonId !== newSeasonId
  ) {
    await postSeasonRecap(channelId, previousState.seasonId, newSeasonId, { noPing, isPublic });
  }

  const { state, entry } = await startNewGame(channelId);
  const embed = buildZoomEmbed({
    seasonId: state.seasonId,
    seasonManche: state.seasonManche,
    seasonMancheTotal: state.seasonMancheTotal,
    gameId: state.gameId,
    cacheBust: Date.now(),
  });
  const components = buildZoomComponents(state.gameId);
  const roleId = noPing ? null : await cibleNotification();

  const res = await fetchDiscord(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [embed], components, ...champsNotification(roleId) }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
  }

  const message = await res.json();
  state.messageId = message.id;
  state.embed = embed;
  await writeState(state);
  await deletePreviousRoundMessage(previousState, "Zoom");

  return { state, entry, message };
}

// Reposte la manche ACTIVE (même gameId) dans un autre salon, sans faire
// avancer la partie ni toucher aux données déjà enregistrées — voir
// repostFrame dans frames.js pour le raisonnement complet.
export async function repostZoom(channelId) {
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");

  const state = await readState();
  if (!state) throw new Error("Aucune partie active à reposter.");

  const embed = buildZoomEmbed({
    seasonId: state.seasonId,
    seasonManche: state.seasonManche,
    seasonMancheTotal: state.seasonMancheTotal,
    gameId: state.gameId,
    cacheBust: Date.now(),
  });
  const components = buildZoomComponents(state.gameId);

  const res = await fetchDiscord(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [embed], components }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
  }

  const message = await res.json();
  const newState = { ...state, channelId, messageId: message.id, embed };
  await writeState(newState);

  return { state: newState, message };
}

// ── Réponse éphémère (PATCH de la réponse différée) ─────────────

async function postEphemeral(webhookUrl, content) {
  if (!webhookUrl) return;
  try {
    await fetchDiscord(`${webhookUrl}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
  } catch (err) {
    console.error("[Zoom] Échec PATCH réponse éphémère:", err.message);
  }
}

async function postEphemeralEmbed(webhookUrl, embed, components = []) {
  if (!webhookUrl) return;
  try {
    await fetchDiscord(`${webhookUrl}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ embeds: [embed], components }),
    });
  } catch (err) {
    console.error("[Zoom] Échec PATCH réponse éphémère (embed):", err.message);
  }
}

// ── Bouton indice ────────────────────────────────────────────
// Contrairement à Frame (indice textuel), l'indice ici est une IMAGE — le
// message public partagé par tout le salon ne peut pas être modifié par un
// clic individuel, la réponse est donc un embed éphémère avec le crop
// dézoomé, jamais un PATCH du message d'origine.

async function handleHintButtonInterne(webhookUrl, gameId, discordId, username) {
  try {
    const state = await readState();
    if (!state || state.gameId !== gameId) {
      await postEphemeral(webhookUrl, "⚠️ Cette manche est terminée.");
      return;
    }

    // Score déjà figé : l'indice reste visible mais ne coûte plus rien, le
    // message le dit (même parcours que Zoom logo).
    const solved = (await readParticipant(gameId, discordId))?.solved;
    let suffix = "_Tu as déjà trouvé, cet indice ne change plus ton score._";
    if (!solved) {
      const { alreadyUsed } = await recordHintUsed(gameId, discordId, username);
      suffix = alreadyUsed ? "_Indice déjà révélé._" : "_Indice révélé (-3 pts)._";
    }

    await postEphemeralEmbed(webhookUrl, {
      description: `🔍 Un peu moins zoomé…\n${suffix}`,
      image: { url: `${URL_JEUX}/api/zoom/image?gameId=${gameId}&stage=hint&v=${Date.now()}` },
      color: ZOOM_COLOR,
    });
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}

// ── DM de fin de manche ──────────────────────────────────────

// Embed (pas un simple texte) pour pouvoir inclure l'image de révélation de
// l'objet — un DM classique { content } ne permet pas d'image.
function buildDmEmbed({ seasonId, seasonManche, seasonMancheTotal, gameId, answer, score, seasonScore }) {
  return {
    description: [
      `**Zoom truc : ${nomSaison(seasonId)} · Manche ${seasonManche}/${seasonMancheTotal}**`,
      "",
      `🔍 **${answer}**, bien trouvé !`,
      `Score de cette manche : **${score} pts**`,
      `Score total de la saison : **${seasonScore} pts**`,
    ].join("\n"),
    image: { url: `${URL_JEUX}/api/zoom/image?gameId=${gameId}&stage=reveal&v=${Date.now()}` },
    color: ZOOM_COLOR,
  };
}

async function sendZoomDM(discordId, embed) {
  const token = process.env.DISCORD_TOKEN;
  if (!token) return false;
  try {
    const dmRes = await fetchDiscord("https://discord.com/api/v10/users/@me/channels", {
      method: "POST",
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recipient_id: discordId }),
    });
    if (!dmRes.ok) return false;
    const { id: dmChannelId } = await dmRes.json();
    await fetchDiscord(`https://discord.com/api/v10/channels/${dmChannelId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ embeds: [embed] }),
    });
    return true;
  } catch (err) {
    console.error("[Zoom] Échec envoi DM:", err.message);
    return false;
  }
}

// ── Soumission de la modal (réponse du joueur) ──────────────────

async function handleModalSubmitInterne(webhookUrl, gameId, discordId, username, rawAnswer) {
  try {
    const state = await readState();
    if (!state || state.gameId !== gameId) {
      await postEphemeral(webhookUrl, "⚠️ Cette manche est terminée.");
      return;
    }

    const existing = await readParticipant(gameId, discordId);
    if (existing?.solved) {
      await postEphemeral(webhookUrl, "Tu as déjà trouvé la réponse !");
      return;
    }

    const catalog = await loadZoomCatalog();
    const entry = resolveZoomEntry(catalog, gameId);
    const correct = checkAnswer(entry, rawAnswer);

    if (!correct) {
      await recordAttempt(gameId, discordId, username, false);
      await postEphemeral(webhookUrl, "❌ Mauvaise réponse ! (-1 pt). Réessaye avec le bouton Répondre.");
      return;
    }

    const { participant, score } = await markSolved(gameId, discordId, username);
    await archiveSolve(state, entry, discordId, username, score, participant.solvedAt);
    await signalerTrouveManche("zoom", state, discordId, username, participant.solvedAt);

    const seasonRanking = await computeSeasonRanking(state.seasonId);
    const seasonEntry = seasonRanking.find((e) => e.discordId === discordId);

    await postEphemeral(webhookUrl, `🎉 Bravo, c'était bien **${entry.answer}** !`);

    await sendZoomDM(
      discordId,
      buildDmEmbed({
        seasonId: state.seasonId,
        seasonManche: state.seasonManche,
        seasonMancheTotal: state.seasonMancheTotal,
        gameId,
        answer: entry.answer,
        score,
        seasonScore: seasonEntry?.totalScore ?? score,
      }),
    );
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}

// Pied du post public : nombre de participants (participantsManche.js)
const SUIVI_PARTICIPANTS = { readState, compter: countPlayers, label: "Zoom" };

// Bouton « ⏮️ Manche précédente » (voir manchePrecedente.js).
export const handleManchePrecedente = creerHandlerManchePrecedente({
  prefixe: "zoom",
  nom: "Zoom truc",
  couleur: ZOOM_COLOR,
  readState,
  decrire: decrireParReponse({
    prefixe: "zoom",
    reponse: getZoomRoundLabel,
    image: (gameId) => `${URL_JEUX}/api/zoom/image?gameId=${gameId}&stage=reveal`,
  }),
});
export const handleHintButton = suivreParticipants(SUIVI_PARTICIPANTS, handleHintButtonInterne);
export const handleModalSubmit = suivreParticipants(SUIVI_PARTICIPANTS, handleModalSubmitInterne);
