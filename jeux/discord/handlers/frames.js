// ============================================================
// frames.js — Handlers Discord pour le jeu "Frame" (devine le film), en
// alternance une saison sur deux avec Trivia sous le nom
// collectif "Mini-jeux de Culture" (voir jeux/services/jeuxculture.js).
// Embed, boutons, modal, DM. En production, la publication passe par
// jeux/scripts/postJeuxCulture.js (orchestrateur de l'alternance, skipSeasonRecap
// true) ; jeux/scripts/postFrame.js reste utile pour tester Frame seul.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import {
  loadFrames,
  getCurrentSeasonId,
  readState,
  writeState,
  readParticipant,
  countPlayers,
  startNewGame,
  pickNextFrameIndex,
  checkAnswer,
  recordAttempt,
  recordHintUsed,
  markSolved,
  archiveSolve,
  computeSeasonRanking,
  getSeasonManches,
  getSeasonMancheNumber,
  getFrameTitle,
  previewSeasonManche,
  computeSeasonMancheTotal,
  findTiedRank,
  alreadyPostedThisWeek,
} from "../../services/frames.js";
import { nomSaison } from "../../services/saison.js";
import { cibleNotification, champsNotification } from "../../services/notification.js";
import { resolveDisplayName } from "@clash/commun/discordUsers.js";
import { deletePreviousRoundMessage } from "@clash/commun/discordMessages.js";
import { URL_JEUX } from "../../services/urlJeux.js";
import { boutonManchePrecedente, creerHandlerManchePrecedente, decrireParReponse } from "./manchePrecedente.js";
import { piedProchaineManche, suivreParticipants } from "./participantsManche.js";
import { signalerTrouveManche } from "./plusRapides.js";

const FRAME_COLOR = 0x2ecc71;

// Remplace le pseudo figé de chaque entrée par le pseudo Discord actuel
// (résolution live, repli sur le pseudo stocké en cas d'échec) — voir
// discordUsers.js. Utilisé uniquement pour l'affichage (récap de saison),
// jamais pour la logique de classement elle-même (discordId reste la clé).
async function resolveRankingPseudos(ranking) {
  return Promise.all(
    ranking.map(async (entry) => ({
      ...entry,
      pseudo: await resolveDisplayName(entry.discordId, entry.pseudo),
    })),
  );
}

const HINT_LABELS = {
  indice1: "Année",
  indice2: "Réalisateur",
};

// ── Embed / composants du post ────────────────────────────────

function buildFrameEmbed({
  seasonId,
  seasonManche,
  seasonMancheTotal,
  gameId,
  cacheBust,
}) {
  return {
    title: "🎬 Le jeu du mercredi : Trouve le film !",
    description:
      `**${nomSaison(seasonId)} · Manche ${seasonManche}/${seasonMancheTotal}**\n\n` +
      "Devine le titre d'un film à partir d'une image.\n\n" +
      "**Barème**\n" +
      "- Réponse exacte du 1er coup sans indice : **10 pts**\n" +
      "- Chaque tentative incorrecte : **-2 pts**\n" +
      "- Chaque indice utilisé : **-3 pts**\n\n" +
      "Le classement de la saison est mis à jour après chaque manche, et un MP te sera envoyé pour récapituler tes points et ton classement.\n\n" +
      "**Merci de ne pas spoiler, sinon c'est pas drôle !**",
    // gameId= épingle l'image de CETTE manche précise, pour que ce post
    // continue d'afficher LA BONNE image même une fois la partie suivante
    // démarrée (sinon la route servirait l'image de la partie active, cf.
    // getFrameImageByGameId dans frames.js — bug réel constaté : d'anciens
    // messages se remettaient à afficher l'image de la manche en cours dès
    // que Discord revalidait son cache). v= reste un simple cache-buster
    // pour forcer un fetch frais au moment de la publication.
    image: {
      url: `${URL_JEUX}/api/frames/image?gameId=${gameId}&v=${cacheBust}`,
    },
    color: FRAME_COLOR,
    footer: {
      text: piedProchaineManche("mercredi"),
    },
  };
}

function buildFrameComponents(gameId) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 2,
          label: "💡 Indice 1 (année)",
          custom_id: `frame_hint1:${gameId}`,
        },
        {
          type: 2,
          style: 2,
          label: "💡 Indice 2 (réalisateur)",
          custom_id: `frame_hint2:${gameId}`,
        },
        {
          type: 2,
          style: 1,
          label: "📝 Répondre",
          custom_id: `frame_answer:${gameId}`,
        },
        boutonManchePrecedente("frame"),
      ],
    },
  ];
}

// Contenu de la Modal ouverte par le bouton "Valider" — Discord n'autorise
// pas de champ texte directement sur un message, seule une Modal (type 9)
// permet un "champ libre" en réponse synchrone à un clic de bouton.
export function buildAnswerModal(gameId) {
  return {
    custom_id: `frame_answer_modal:${gameId}`,
    title: "Quel est ce film ?",
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: "frame_answer_input",
            style: 1,
            label: "Ta réponse",
            placeholder: "Titre du film…",
            required: true,
            max_length: 100,
          },
        ],
      },
    ],
  };
}

// ── Récapitulatif de fin de saison ──────────────────────────────
// Posté juste avant la manche 1 d'une nouvelle saison (voir postFrame), pour
// féliciter le vainqueur et rappeler le classement final de la saison
// écoulée. Tronqué à 20 joueurs (au-delà, note "... et X autres joueurs") et
// les scores à 0 pt sont exclus — décisions explicites de l'utilisateur.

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
      const tiedCount = shown.filter(
        (e) => e.totalScore === entry.totalScore,
      ).length;
      const label =
        tiedCount === 1 && rank <= 3
          ? SEASON_RECAP_MEDALS[rank - 1]
          : `${rank}\\.`;
      return `${label} ${entry.pseudo} (${entry.totalScore} pts)`;
    }),
  ];
  if (hiddenCount > 0) {
    lines.push(
      `… et ${hiddenCount} autre${hiddenCount > 1 ? "s" : ""} joueur${hiddenCount > 1 ? "s" : ""}`,
    );
  }
  if (manchesPlayed?.length > 0) {
    lines.push(
      "",
      "**Manches de la saison :**",
      ...manchesPlayed.map((m) => `Manche ${m.seasonManche} : ${m.label}`),
    );
  }
  lines.push(
    "",
    newSeasonId == null ? "Bravo à tous !" : `Bravo à tous ! Rendez-vous juste après pour le lancement de la ${nomSaison(newSeasonId)}.`,
  );

  return {
    title: `🏆 Fin de la ${nomSaison(endedSeasonId)} « Trouve le film » !`,
    description:
      `Merci aux ${seasonRanking.length} joueur${seasonRanking.length > 1 ? "s" : ""} qui ont participé à ce mini-jeu cette saison.\n\n` +
      lines.join("\n"),
    color: FRAME_COLOR,
  };
}

// Liste triée (Manche 1, 2, 3...) des films de la saison écoulée, pour le
// récap de fin de saison — voir getFrameTitle() (jeux/services/frames.js).
async function getSeasonManchesPlayed(seasonId) {
  const gameIds = await getSeasonManches(seasonId);
  const manches = await Promise.all(
    gameIds.map(async (gameId) => ({
      seasonManche: await getSeasonMancheNumber(seasonId, gameId),
      label: await getFrameTitle(gameId),
    })),
  );
  return manches
    .filter((m) => m.seasonManche != null && m.label != null)
    .sort((a, b) => a.seasonManche - b.seasonManche);
}

// Exportée : appelée directement par jeux/scripts/postJeuxCulture.js, sous
// l'alternance avec Trivia (voir jeux/services/jeuxculture.js) — le jeu
// qui reprend la main après une saison Trivia ne "verrait" sinon la
// transition que 2 saisons plus tard (voir skipSeasonRecap sur postFrame).
export async function postSeasonRecap(channelId, endedSeasonId, newSeasonId, { noPing = false, isPublic = false } = {}) {
  // Verrou : jamais de ping hors salon public, quel que soit noPing
  if (!isPublic) noPing = true;
  const token = process.env.DISCORD_TOKEN;
  const seasonRanking = await computeSeasonRanking(endedSeasonId);
  if (seasonRanking.length === 0) return; // rien à récapituler (saison sans le moindre point marqué)

  const resolvedRanking = await resolveRankingPseudos(seasonRanking);
  const manchesPlayed = await getSeasonManchesPlayed(endedSeasonId);
  const embed = buildSeasonRecapEmbed(
    resolvedRanking,
    endedSeasonId,
    newSeasonId,
    manchesPlayed,
  );
  const roleId = noPing ? null : await cibleNotification();
  const res = await fetchDiscord(
    `https://discord.com/api/v10/channels/${channelId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ embeds: [embed], ...champsNotification(roleId) }),
    },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi récap de saison (${res.status}): ${errText}`);
  }
}

// ── Publication (appelée uniquement par jeux/scripts/postFrame.js) ──
// En dry-run, aucune écriture d'état ni appel Discord — la prochaine image
// est seulement prévisualisée, sans faire avancer la partie.

// `force` ignore le garde-fou anti-double-post (alreadyPostedThisWeek) —
// utile pour rattraper un créneau manqué à la main, jamais depuis le cron.
export async function postFrame(channelId, { dryRun = false, noPing = false, isPublic = false, force = false, skipSeasonRecap = false } = {}) {
  // Verrou : jamais de ping hors salon public, quel que soit noPing
  if (!isPublic) noPing = true;
  if (dryRun) {
    const frames = await loadFrames();
    const state = await readState();
    const currentIndex = pickNextFrameIndex(state, frames);
    const frameEntry = frames[currentIndex];
    const gameId = frameEntry.image.replace(/\.[^.]+$/, "");
    const seasonId = await getCurrentSeasonId();
    const seasonManche = await previewSeasonManche(seasonId);
    const seasonMancheTotal = computeSeasonMancheTotal(seasonManche);
    const embed = buildFrameEmbed({
      seasonId,
      seasonManche,
      seasonMancheTotal,
      gameId,
      cacheBust: Date.now(),
    });
    const components = buildFrameComponents(gameId);
    const pingRoleId = noPing ? null : await cibleNotification();

    let seasonRecapEmbed = null;
    if (
      state?.seasonId != null &&
      seasonId != null &&
      state.seasonId !== seasonId
    ) {
      const seasonRanking = await computeSeasonRanking(state.seasonId);
      if (seasonRanking.length > 0) {
        const resolvedRanking = await resolveRankingPseudos(seasonRanking);
        const manchesPlayed = await getSeasonManchesPlayed(state.seasonId);
        seasonRecapEmbed = buildSeasonRecapEmbed(
          resolvedRanking,
          state.seasonId,
          seasonId,
          manchesPlayed,
        );
      }
    }

    return { dryRun: true, frameEntry, embed, components, seasonRecapEmbed, pingRoleId };
  }

  if (!force && (await alreadyPostedThisWeek())) {
    return { skipped: true, reason: "already-posted-this-week" };
  }

  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");

  const previousState = await readState();
  const newSeasonId = await getCurrentSeasonId();
  // skipSeasonRecap : depuis l'alternance avec Trivia (une saison sur deux
  // — voir jeux/services/jeuxculture.js), Frame ne poste plus forcément
  // CHAQUE saison. Si on se fiait à cette comparaison seule, une reprise
  // après une saison Trivia comparerait previousState.seasonId (vieux d'un
  // cycle complet) au newSeasonId courant et re-déclencherait à tort un
  // récap déjà posté en temps voulu par jeux/scripts/postJeuxCulture.js (qui suit
  // sa PROPRE trace de saison, partagée entre les deux jeux, et passe
  // skipSeasonRecap:true ici pour rester la SEULE source du récap).
  // Comportement inchangé pour un appel direct/manuel (skipSeasonRecap reste
  // false par défaut, jeux/scripts/postFrame.js).
  if (
    !skipSeasonRecap &&
    previousState?.seasonId != null &&
    newSeasonId != null &&
    previousState.seasonId !== newSeasonId
  ) {
    await postSeasonRecap(channelId, previousState.seasonId, newSeasonId, { noPing, isPublic });
  }

  const { state, frameEntry } = await startNewGame(channelId);
  const embed = buildFrameEmbed({
    seasonId: state.seasonId,
    seasonManche: state.seasonManche,
    seasonMancheTotal: state.seasonMancheTotal,
    gameId: state.gameId,
    cacheBust: Date.now(),
  });
  const components = buildFrameComponents(state.gameId);
  const roleId = noPing ? null : await cibleNotification();

  const res = await fetchDiscord(
    `https://discord.com/api/v10/channels/${channelId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ embeds: [embed], components, ...champsNotification(roleId) }),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
  }

  const message = await res.json();
  state.messageId = message.id;
  state.embed = embed;
  await writeState(state);
  await deletePreviousRoundMessage(previousState, "Frame");

  return { state, frameEntry, message };
}

// Reposte la manche ACTIVE (même gameId) dans un autre salon, sans faire
// avancer la partie ni toucher aux données déjà enregistrées (participants,
// indices, tentatives, résultats archivés) — utile pour déplacer le post
// vers un nouveau salon sans rien perdre. L'ancien message reste
// fonctionnel (les boutons ne vérifient que le gameId, pas le salon), à
// supprimer/éditer manuellement si besoin d'éviter la confusion.
export async function repostFrame(channelId) {
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");

  const state = await readState();
  if (!state) throw new Error("Aucune partie active à reposter.");

  const frames = await loadFrames();
  const frameEntry = frames[state.currentIndex];

  const embed = buildFrameEmbed({
    seasonId: state.seasonId,
    seasonManche: state.seasonManche,
    seasonMancheTotal: state.seasonMancheTotal,
    gameId: state.gameId,
    cacheBust: Date.now(),
  });
  const components = buildFrameComponents(state.gameId);

  const res = await fetchDiscord(
    `https://discord.com/api/v10/channels/${channelId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ embeds: [embed], components }),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
  }

  const message = await res.json();
  const newState = { ...state, channelId, messageId: message.id, embed };
  await writeState(newState);

  return { state: newState, frameEntry, message };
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
    console.error("[Frame] Échec PATCH réponse éphémère:", err.message);
  }
}

// ── Bouton indice ────────────────────────────────────────────

async function handleHintButtonInterne(
  webhookUrl,
  gameId,
  hintKey,
  discordId,
  username,
) {
  try {
    const state = await readState();
    if (!state || state.gameId !== gameId) {
      await postEphemeral(webhookUrl, "⚠️ Cette manche est terminée.");
      return;
    }

    const frames = await loadFrames();
    const frameEntry = frames[state.currentIndex];
    const label = HINT_LABELS[hintKey] || hintKey;
    const value = frameEntry[hintKey];

    // Score déjà figé par markSolved() — cliquer un indice après coup ne
    // déduit plus rien, mais le message ne doit pas laisser croire le
    // contraire (pas d'appel à recordHintUsed, inutile une fois résolu).
    const existing = await readParticipant(gameId, discordId);
    if (existing?.solved) {
      await postEphemeral(
        webhookUrl,
        `💡 **${label}** : ${value}\n_Tu as déjà trouvé, cet indice ne change plus ton score._`,
      );
      return;
    }

    const { alreadyUsed } = await recordHintUsed(
      gameId,
      discordId,
      username,
      hintKey,
    );

    const suffix = alreadyUsed
      ? "_Indice déjà révélé._"
      : "_Indice révélé (-3 pts)._";

    await postEphemeral(webhookUrl, `💡 **${label}** : ${value}\n${suffix}`);
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}

// ── DM de fin de manche ──────────────────────────────────────

function buildDmText({
  seasonId,
  seasonManche,
  seasonMancheTotal,
  titre,
  score,
  seasonScore,
}) {
  return [
    `**Trouve le film : ${nomSaison(seasonId)} · Manche ${seasonManche}/${seasonMancheTotal}**`,
    "",
    `🎬 **${titre}**, bien trouvé !`,
    `Score de cette manche : **${score} pts**`,
    `Score total de la saison : **${seasonScore} pts**`,
  ].join("\n");
}

async function sendFrameDM(discordId, text) {
  const token = process.env.DISCORD_TOKEN;
  if (!token) return false;
  try {
    const dmRes = await fetchDiscord(
      "https://discord.com/api/v10/users/@me/channels",
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ recipient_id: discordId }),
      },
    );
    if (!dmRes.ok) return false;
    const { id: dmChannelId } = await dmRes.json();
    await fetchDiscord(
      `https://discord.com/api/v10/channels/${dmChannelId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ content: text }),
      },
    );
    return true;
  } catch (err) {
    console.error("[Frame] Échec envoi DM:", err.message);
    return false;
  }
}

// ── Soumission de la modal (réponse du joueur) ──────────────────

async function handleModalSubmitInterne(
  webhookUrl,
  gameId,
  discordId,
  username,
  rawAnswer,
) {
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

    const frames = await loadFrames();
    const frameEntry = frames[state.currentIndex];
    const correct = checkAnswer(frameEntry, rawAnswer);

    if (!correct) {
      await recordAttempt(gameId, discordId, username, false);
      await postEphemeral(
        webhookUrl,
        "❌ Mauvaise réponse ! (-2 pts). Réessaye avec le bouton Répondre.",
      );
      return;
    }

    const { participant, score } = await markSolved(
      gameId,
      discordId,
      username,
    );
    await archiveSolve(
      state,
      frameEntry,
      discordId,
      username,
      score,
      participant.solvedAt,
    );
    await signalerTrouveManche("frame", state, discordId, username, participant.solvedAt);

    const seasonRanking = await computeSeasonRanking(state.seasonId);
    const seasonEntry = seasonRanking.find((e) => e.discordId === discordId);

    await postEphemeral(
      webhookUrl,
      `🎉 Bravo, c'était bien **${frameEntry.titre}** !`,
    );

    await sendFrameDM(
      discordId,
      buildDmText({
        seasonId: state.seasonId,
        seasonManche: state.seasonManche,
        seasonMancheTotal: state.seasonMancheTotal,
        titre: frameEntry.titre,
        score,
        seasonScore: seasonEntry?.totalScore ?? score,
      }),
    );
  } catch (err) {
    await postEphemeral(webhookUrl, `⚠️ ${err.message}`);
  }
}

// Pied du post public : nombre de participants (participantsManche.js)
const SUIVI_PARTICIPANTS = { readState, compter: countPlayers, label: "Frame" };

// Bouton « ⏮️ Manche précédente » (voir manchePrecedente.js).
export const handleManchePrecedente = creerHandlerManchePrecedente({
  prefixe: "frame",
  nom: "Trouve le film",
  couleur: FRAME_COLOR,
  readState,
  decrire: decrireParReponse({
    prefixe: "frame",
    reponse: getFrameTitle,
    image: (gameId) => `${URL_JEUX}/api/frames/image?gameId=${gameId}`,
  }),
});
export const handleHintButton = suivreParticipants(SUIVI_PARTICIPANTS, handleHintButtonInterne);
export const handleModalSubmit = suivreParticipants(SUIVI_PARTICIPANTS, handleModalSubmitInterne);
