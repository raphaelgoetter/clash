// ============================================================
// yeux.js — Handlers Discord du jeu "Dans les yeux" (devine une personnalité
// à partir d'un gros plan sur ses yeux), groupe "Culture geek" du lundi
// (voir jeux/services/refonte.js). Même parcours que Zoom logo
// (handlers/zoom2.js) : deux indices (domaine, regard moins zoomé), Modal,
// DM. En production, la publication passe par jeux/scripts/postJeuxAveugle.js
// (orchestrateur du groupe, seul à poster le récap de fin de saison).
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import {
  loadYeuxCatalog,
  resolveYeuxEntry,
  gameIdFor,
  getCurrentSeasonId,
  readState,
  writeState,
  readParticipant,
  countPlayers,
  startNewGame,
  pickNextYeuxIndex,
  checkAnswer,
  recordAttempt,
  recordHintUsed,
  recordDomaineHintUsed,
  HINT_COSTS,
  markSolved,
  archiveSolve,
  computeSeasonRanking,
  getSeasonManches,
  getSeasonMancheNumber,
  getYeuxRoundLabel,
  previewSeasonManche,
  computeSeasonMancheTotal,
  findTiedRank,
  alreadyPostedThisWeek,
} from "../../services/yeux.js";
import { nomSaison } from "../../services/saison.js";
import { cibleNotification, champsNotification } from "../../services/notification.js";
import { resolveDisplayName } from "@clash/commun/discordUsers.js";
import { deletePreviousRoundMessage } from "@clash/commun/discordMessages.js";
import { URL_JEUX } from "../../services/urlJeux.js";
import { boutonManchePrecedente, creerHandlerManchePrecedente, decrireParReponse } from "./manchePrecedente.js";
import { piedProchaineManche, suivreParticipants } from "./participantsManche.js";
import { signalerTrouveManche } from "./plusRapides.js";

const YEUX_COLOR = 0x8e44ad;

// gameId= épingle l'image de CETTE manche ; ?v= contourne le cache Discord.
function imageUrl(gameId, stage) {
  const stageParam = stage ? `&stage=${stage}` : "";
  return `${URL_JEUX}/api/yeux/image?gameId=${gameId}${stageParam}&v=${Date.now()}`;
}

// Coût affiché d'un indice (« -1 pt », « -3 pts ») : même format que Plat Pays.
function formatCost(cost) {
  return `-${cost} pt${cost > 1 ? "s" : ""}`;
}

// ── Embed / composants du post ────────────────────────────────

function buildYeuxEmbed({ seasonId, seasonManche, seasonMancheTotal, gameId }) {
  return {
    title: "👀 Le jeu du lundi : Dans les yeux !",
    description: [
      `**${nomSaison(seasonId)} · Manche ${seasonManche}/${seasonMancheTotal}**`,
      "",
      "Un regard vu de très près. Devine de qui il s'agit !",
      "Le nom de famille suffit.",
      "",
      "**Barème**",
      "- Réponse exacte du 1er coup sans indice : **10 pts**",
      "- Chaque tentative incorrecte : **-1 pt**",
      `- Indice 1 (domaine) : **${formatCost(HINT_COSTS.domaine)}**`,
      `- Indice 2 (regard moins zoomé) : **${formatCost(HINT_COSTS.image)}**`,
      "",
      "**Merci de ne pas spoiler, sinon c'est pas drôle !**",
    ].join("\n"),
    image: { url: imageUrl(gameId) },
    color: YEUX_COLOR,
    footer: { text: piedProchaineManche("lundi") },
  };
}

function buildYeuxComponents(gameId) {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 2, label: "🏷️ Indice 1 (domaine)", custom_id: `yeux_domaine:${gameId}` },
        { type: 2, style: 2, label: "🔍 Indice 2 (dézoom)", custom_id: `yeux_hint:${gameId}` },
        { type: 2, style: 1, label: "📝 Répondre", custom_id: `yeux_answer:${gameId}` },
        boutonManchePrecedente("yeux"),
      ],
    },
  ];
}

// Seule une Modal (type 9) permet un champ libre en réponse à un clic.
export function buildAnswerModal(gameId) {
  return {
    custom_id: `yeux_answer_modal:${gameId}`,
    title: "À qui sont ces yeux ?",
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: "yeux_answer_input",
            style: 1,
            label: "Ta réponse",
            placeholder: "Nom de la personnalité",
            required: true,
            max_length: 60,
          },
        ],
      },
    ],
  };
}

// ── Récapitulatif de fin de saison ──────────────────────────────
// Posté uniquement par l'orchestrateur du groupe (jeux/scripts/
// postJeuxAveugle.js) : sous l'alternance, lui seul sait quand récapituler
// la bonne saison.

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
    title: `🏆 Fin de la ${nomSaison(endedSeasonId)} « Dans les yeux » !`,
    description:
      `Merci aux ${seasonRanking.length} joueur${seasonRanking.length > 1 ? "s" : ""} qui ont participé à ce mini-jeu cette saison.\n\n` +
      lines.join("\n"),
    color: YEUX_COLOR,
  };
}

async function getSeasonManchesPlayed(seasonId) {
  const gameIds = await getSeasonManches(seasonId);
  const manches = await Promise.all(
    gameIds.map(async (gameId) => ({
      seasonManche: await getSeasonMancheNumber(seasonId, gameId),
      label: await getYeuxRoundLabel(gameId),
    })),
  );
  return manches.filter((m) => m.seasonManche != null && m.label != null).sort((a, b) => a.seasonManche - b.seasonManche);
}

export async function postSeasonRecap(channelId, endedSeasonId, newSeasonId, { noPing = false, isPublic = false } = {}) {
  // Verrou : jamais de ping hors salon public, quel que soit noPing
  if (!isPublic) noPing = true;
  const seasonRanking = await computeSeasonRanking(endedSeasonId);
  if (seasonRanking.length === 0) return; // rien à récapituler

  const resolvedRanking = await Promise.all(
    seasonRanking.map(async (entry) => ({ ...entry, pseudo: await resolveDisplayName(entry.discordId, entry.pseudo) })),
  );
  const manchesPlayed = await getSeasonManchesPlayed(endedSeasonId);
  const embed = buildSeasonRecapEmbed(resolvedRanking, endedSeasonId, newSeasonId, manchesPlayed);
  const roleId = noPing ? null : await cibleNotification();
  const res = await fetchDiscord(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [embed], ...champsNotification(roleId) }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi récap de saison (${res.status}): ${errText}`);
  }
}

// ── Publication d'une manche ────────────────────────────────────
// `force` ignore le garde-fou anti-double-post — rattrapage manuel
// uniquement. `skipSeasonRecap` : accepté pour l'homogénéité avec
// l'orchestrateur, ignoré (pas de logique de récap interne).
export async function postYeux(channelId, { dryRun = false, noPing = false, isPublic = false, force = false, skipSeasonRecap = false } = {}) {
  // Verrou : jamais de ping hors salon public, quel que soit noPing
  if (!isPublic) noPing = true;
  void skipSeasonRecap;

  if (dryRun) {
    const catalog = await loadYeuxCatalog();
    const entry = catalog[pickNextYeuxIndex(await readState(), catalog)];
    const gameId = gameIdFor(entry);
    const seasonId = await getCurrentSeasonId();
    const seasonManche = await previewSeasonManche(seasonId);
    const embed = buildYeuxEmbed({
      seasonId,
      seasonManche,
      seasonMancheTotal: computeSeasonMancheTotal(seasonManche),
      gameId,
    });
    const pingRoleId = noPing ? null : await cibleNotification();
    return { dryRun: true, entry, embed, components: buildYeuxComponents(gameId), pingRoleId };
  }

  if (!force && (await alreadyPostedThisWeek())) {
    return { skipped: true, reason: "already-posted-this-week" };
  }

  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");

  const previousState = await readState();
  const { state, entry } = await startNewGame(channelId);
  const embed = buildYeuxEmbed({
    seasonId: state.seasonId,
    seasonManche: state.seasonManche,
    seasonMancheTotal: state.seasonMancheTotal,
    gameId: state.gameId,
  });
  const roleId = noPing ? null : await cibleNotification();

  const res = await fetchDiscord(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [embed], components: buildYeuxComponents(state.gameId), ...champsNotification(roleId) }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
  }

  const message = await res.json();
  state.messageId = message.id;
  state.embed = embed;
  await writeState(state);
  await deletePreviousRoundMessage(previousState, "Dans les yeux");

  return { state, entry, message };
}

// ── Réponse éphémère (PATCH de la réponse différée) ─────────────

async function patchOriginal(webhookUrl, body) {
  if (!webhookUrl) return;
  try {
    await fetchDiscord(`${webhookUrl}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error("[Dans les yeux] Échec PATCH réponse éphémère:", err.message);
  }
}

function postEphemeral(webhookUrl, content) {
  return patchOriginal(webhookUrl, { content });
}

// ── Bouton indice ────────────────────────────────────────────
// L'indice est une image : réponse éphémère avec le crop dézoomé, jamais une
// modification du message public partagé par tout le salon.

async function handleHintButtonInterne(webhookUrl, gameId, discordId, username) {
  try {
    const state = await readState();
    if (!state || state.gameId !== gameId) {
      await postEphemeral(webhookUrl, "⚠️ Cette manche est terminée.");
      return;
    }

    // Score déjà figé : l'indice ne coûte plus rien, le message le dit.
    const solved = (await readParticipant(gameId, discordId))?.solved;
    let suffix = "_Tu as déjà trouvé, cet indice ne change plus ton score._";
    if (!solved) {
      const { alreadyUsed } = await recordHintUsed(gameId, discordId, username);
      suffix = alreadyUsed ? "_Indice déjà révélé._" : `_Indice révélé (${formatCost(HINT_COSTS.image)})._`;
    }

    await patchOriginal(webhookUrl, {
      embeds: [{ description: `👀 Un peu moins zoomé…\n${suffix}`, image: { url: imageUrl(gameId, "hint") }, color: YEUX_COLOR }],
    });
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}

// ── Bouton indice « domaine » (texte éphémère) ─────────

async function handleDomaineButtonInterne(webhookUrl, gameId, discordId, username) {
  try {
    const state = await readState();
    if (!state || state.gameId !== gameId) {
      await postEphemeral(webhookUrl, "⚠️ Cette manche est terminée.");
      return;
    }

    const entry = resolveYeuxEntry(await loadYeuxCatalog(), gameId);
    const hintText = `🏷️ **Domaine** : ${entry.domaine}`;

    const solved = (await readParticipant(gameId, discordId))?.solved;
    if (solved) {
      await postEphemeral(webhookUrl, `${hintText}\n_Tu as déjà trouvé, cet indice ne change plus ton score._`);
      return;
    }

    const { alreadyUsed } = await recordDomaineHintUsed(gameId, discordId, username);
    const suffix = alreadyUsed ? "_Indice déjà révélé._" : `_Indice révélé (${formatCost(HINT_COSTS.domaine)})._`;
    await postEphemeral(webhookUrl, `${hintText}\n${suffix}`);
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}

// ── DM de fin de manche ──────────────────────────────────────
// Embed (et non un simple texte) pour inclure la photo entière.

function buildDmEmbed({ seasonId, seasonManche, seasonMancheTotal, gameId, answer, score, seasonScore }) {
  return {
    description: [
      `**Dans les yeux : ${nomSaison(seasonId)} · Manche ${seasonManche}/${seasonMancheTotal}**`,
      "",
      `👀 **${answer}**, bien trouvé !`,
      `Score de cette manche : **${score} pts**`,
      `Score total de la saison : **${seasonScore} pts**`,
    ].join("\n"),
    image: { url: imageUrl(gameId, "reveal") },
    color: YEUX_COLOR,
  };
}

async function sendYeuxDM(discordId, embed) {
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
    console.error("[Dans les yeux] Échec envoi DM:", err.message);
    return false;
  }
}

// ── Soumission de la Modal (réponse du joueur) ──────────────────

async function handleModalSubmitInterne(webhookUrl, gameId, discordId, username, rawAnswer) {
  try {
    const state = await readState();
    if (!state || state.gameId !== gameId) {
      await postEphemeral(webhookUrl, "⚠️ Cette manche est terminée.");
      return;
    }

    if ((await readParticipant(gameId, discordId))?.solved) {
      await postEphemeral(webhookUrl, "Tu as déjà trouvé la réponse !");
      return;
    }

    const entry = resolveYeuxEntry(await loadYeuxCatalog(), gameId);
    if (!checkAnswer(entry, rawAnswer)) {
      await recordAttempt(gameId, discordId, username);
      await postEphemeral(webhookUrl, "❌ Mauvaise réponse ! (-1 pt). Réessaye avec le bouton Répondre.");
      return;
    }

    const { participant, score } = await markSolved(gameId, discordId, username);
    await archiveSolve(state, entry, discordId, username, score, participant.solvedAt);
    await signalerTrouveManche("yeux", state, discordId, username, participant.solvedAt);

    const seasonRanking = await computeSeasonRanking(state.seasonId);
    const seasonEntry = seasonRanking.find((e) => e.discordId === discordId);

    await postEphemeral(webhookUrl, `🎉 Bravo, c'était bien **${entry.nom}** !`);

    await sendYeuxDM(
      discordId,
      buildDmEmbed({
        seasonId: state.seasonId,
        seasonManche: state.seasonManche,
        seasonMancheTotal: state.seasonMancheTotal,
        gameId,
        answer: entry.nom,
        score,
        seasonScore: seasonEntry?.totalScore ?? score,
      }),
    );
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}

// Pied du post public : nombre de participants (participantsManche.js)
const SUIVI_PARTICIPANTS = { readState, compter: countPlayers, label: "Dans les yeux" };

// Bouton « ⏮️ Manche précédente » (voir manchePrecedente.js).
export const handleManchePrecedente = creerHandlerManchePrecedente({
  prefixe: "yeux",
  nom: "Dans les yeux",
  couleur: YEUX_COLOR,
  readState,
  decrire: decrireParReponse({
    prefixe: "yeux",
    reponse: getYeuxRoundLabel,
    image: (gameId) => imageUrl(gameId, "reveal"),
  }),
});
export const handleHintButton = suivreParticipants(SUIVI_PARTICIPANTS, handleHintButtonInterne);
export const handleDomaineButton = suivreParticipants(SUIVI_PARTICIPANTS, handleDomaineButtonInterne);
export const handleModalSubmit = suivreParticipants(SUIVI_PARTICIPANTS, handleModalSubmitInterne);
