// Mini-jeux hebdomadaires (Frame, Synopsis éclaté, Pendu, Pêle-mêle,
// Zoom truc, Zoom logo, Plat Pays, Trivia, Trivia Geek, Intrus, Sékoidon,
// Cache-cache), /kevina, /kevina-champions et /aide (commandes,
// boutons, modals de réponse).
//
// Routage extrait de api/discord/interactions.js : chaque bloc répond à
// Discord via `res` s'il reconnaît l'interaction, sinon la fonction rend
// la main sans rien envoyer et le routeur essaie le module suivant.

import {
  buildAnswerModal as buildFrameAnswerModal,
  handleHintButton as handleFrameHintButton,
  handleModalSubmit as handleFrameModalSubmit,
} from "../handlers/frames.js";
import {
  buildAnswerModal as buildZoomAnswerModal,
  handleHintButton as handleZoomHintButton,
  handleModalSubmit as handleZoomModalSubmit,
} from "../handlers/zoom.js";
import {
  buildAnswerModal as buildZoom2AnswerModal,
  handleHintButton as handleZoom2HintButton,
  handleDomaineButton as handleZoom2DomaineButton,
  handleModalSubmit as handleZoom2ModalSubmit,
} from "../handlers/zoom2.js";
import {
  buildAnswerModal as buildYeuxAnswerModal,
  handleHintButton as handleYeuxHintButton,
  handleDomaineButton as handleYeuxDomaineButton,
  handleModalSubmit as handleYeuxModalSubmit,
  handleManchePrecedente as yeuxManchePrecedente,
} from "../handlers/yeux.js";
import {
  buildAnswerModal as buildPeleMeleAnswerModal,
  handleModalSubmit as handlePeleMeleModalSubmit,
  buildRulesEmbed as buildPeleMeleRulesEmbed,
  handleJournalButton as handlePeleMeleJournalButton,
} from "../handlers/pelemele.js";
// Publication via les orchestrateurs jeux/scripts/postJeux*.js, jamais
// depuis ce fichier de routing.
import { handleAnswerButton as handleTriviaAnswer } from "../handlers/trivia.js";
import { buildAideMessage } from "../handlers/aide.js";
import { handleAnswerButton as handleTriviaGeekAnswer } from "../handlers/triviageek.js";
import { handleAnswerButton as handleIntrusAnswer } from "../handlers/intrus.js";
import { handleAnswerButton as handleSekoidonAnswer } from "../handlers/sekoidon.js";
import {
  handleJouer as handlePenduJouer,
  handleLettre as handlePenduLettre,
  handleMot as handlePenduMot,
  buildModalMot as buildPenduModalMot,
  handleManchePrecedente as penduManchePrecedente,
} from "../handlers/pendu.js";
import {
  handleHintButton as handleSynopsisHintButton,
  handleModalSubmit as handleSynopsisModalSubmit,
  buildAnswerModal as buildSynopsisAnswerModal,
} from "../handlers/synopsis.js";
import {
  handleHintButton as handlePlatPaysHintButton,
  handleModalSubmit as handlePlatPaysModalSubmit,
  buildAnswerModal as buildPlatPaysAnswerModal,
} from "../handlers/platpays.js";
import {
  reponseBoutonProposer as reponseCacheCacheProposer,
  handleProposerSubmit as handleCacheCacheSubmit,
  handleMesEssais as handleCacheCacheEssais,
  handleManchePrecedente as cacheCacheManchePrecedente,
} from "../handlers/cachecache.js";
import {
  handleMiniJeuxCommand,
  handleMiniJeuxParticipation,
  handleMiniJeuxStats,
} from "../handlers/minijeux.js";
import { handleMiniJeuxChampions } from "../handlers/miniJeuxChampions.js";
import { runBackground, buildDiscordWebhookUrl } from "@clash/commun/discordInteractions.js";
import { handleManchePrecedente as frameManchePrecedente } from "../handlers/frames.js";
import { handleManchePrecedente as synopsisManchePrecedente } from "../handlers/synopsis.js";
import { handleManchePrecedente as peleMeleManchePrecedente } from "../handlers/pelemele.js";
import { handleManchePrecedente as zoomManchePrecedente } from "../handlers/zoom.js";
import { handleManchePrecedente as zoom2ManchePrecedente } from "../handlers/zoom2.js";
import { handleManchePrecedente as platPaysManchePrecedente } from "../handlers/platpays.js";
import { handleManchePrecedente as triviaManchePrecedente } from "../handlers/trivia.js";
import { handleManchePrecedente as triviaGeekManchePrecedente } from "../handlers/triviageek.js";
import { handleManchePrecedente as intrusManchePrecedente } from "../handlers/intrus.js";
import { handleManchePrecedente as sekoidonManchePrecedente } from "../handlers/sekoidon.js";

// Bouton « ⏮️ Manche précédente » de chaque mini-jeu hebdomadaire
// (custom_id `<jeu>_precedente`, voir handlers/manchePrecedente.js).
const MANCHE_PRECEDENTE = {
  frame_precedente: frameManchePrecedente,
  synopsis_precedente: synopsisManchePrecedente,
  pendu_precedente: penduManchePrecedente,
  pelemele_precedente: peleMeleManchePrecedente,
  zoom_precedente: zoomManchePrecedente,
  zoom2_precedente: zoom2ManchePrecedente,
  platpays_precedente: platPaysManchePrecedente,
  trivia_precedente: triviaManchePrecedente,
  triviageek_precedente: triviaGeekManchePrecedente,
  intrus_precedente: intrusManchePrecedente,
  yeux_precedente: yeuxManchePrecedente,
  sekoidon_precedente: sekoidonManchePrecedente,
  cachecache_precedente: cacheCacheManchePrecedente,
};

export async function routeMiniJeux(body, res) {
  // ── Mini-jeux hebdomadaires : bouton « Manche précédente » ──
  const manchePrecedente = body.type === 3 && Object.hasOwn(MANCHE_PRECEDENTE, body.data?.custom_id ?? "")
    ? MANCHE_PRECEDENTE[body.data.custom_id]
    : null;
  if (manchePrecedente) {
    const discordId = body.member?.user?.id;
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => manchePrecedente(webhookUrl, discordId));
    return;
  }

  // ── Jeu Frame : boutons indices ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    (body.data.custom_id.startsWith("frame_hint1:") ||
      body.data.custom_id.startsWith("frame_hint2:"))
  ) {
    const [prefix, gameId] = body.data.custom_id.split(":");
    const hintKey = prefix === "frame_hint1" ? "indice1" : "indice2";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";

    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() =>
      handleFrameHintButton(webhookUrl, gameId, hintKey, discordId, username),
    );
    return;
  }

  // ── Jeu Synopsis éclaté : boutons indice (année, réalisation) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    (body.data.custom_id.startsWith("synopsis_hint1:") ||
      body.data.custom_id.startsWith("synopsis_hint2:"))
  ) {
    const [prefix, gameId] = body.data.custom_id.split(":");
    const hintKey = prefix === "synopsis_hint1" ? "indice1" : "indice2";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleSynopsisHintButton(webhookUrl, gameId, hintKey, discordId, username));
    return;
  }

  // ── Jeu Synopsis éclaté : bouton "Répondre" → ouverture de la Modal (synchrone) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("synopsis_answer:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    return res.status(200).json({ type: 9, data: buildSynopsisAnswerModal(gameId) });
  }

  // ── Jeu Synopsis éclaté : soumission de la Modal (body.type 5 = MODAL_SUBMIT) ──
  if (
    body.type === 5 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("synopsis_answer_modal:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const rawAnswer = body.data.components?.[0]?.components?.[0]?.value || "";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleSynopsisModalSubmit(webhookUrl, gameId, discordId, username, rawAnswer));
    return;
  }

  // ── Jeu Plat Pays : boutons indice (ingrédients, continent) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    (body.data.custom_id.startsWith("platpays_hint1:") ||
      body.data.custom_id.startsWith("platpays_hint2:"))
  ) {
    const [prefix, gameId] = body.data.custom_id.split(":");
    const hintKey = prefix === "platpays_hint1" ? "indice1" : "indice2";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handlePlatPaysHintButton(webhookUrl, gameId, hintKey, discordId, username));
    return;
  }

  // ── Jeu Plat Pays : bouton "Répondre" → ouverture de la Modal (synchrone) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("platpays_answer:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    return res.status(200).json({ type: 9, data: buildPlatPaysAnswerModal(gameId) });
  }

  // ── Jeu Plat Pays : soumission de la Modal (body.type 5 = MODAL_SUBMIT) ──
  if (
    body.type === 5 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("platpays_answer_modal:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const rawAnswer = body.data.components?.[0]?.components?.[0]?.value || "";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handlePlatPaysModalSubmit(webhookUrl, gameId, discordId, username, rawAnswer));
    return;
  }

  // ── Cache-cache : bouton "Proposer" → Modal, ou message privé si déjà joué
  // aujourd'hui (une lecture Redis, dans le délai de 3 s de Discord) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("cachecache_proposer:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    return res.status(200).json(await reponseCacheCacheProposer(gameId, body.member?.user?.id));
  }

  // ── Cache-cache : soumission de la Modal (body.type 5 = MODAL_SUBMIT) ──
  if (
    body.type === 5 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("cachecache_proposer_modal:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const saisie = body.data.components?.[0]?.components?.[0]?.value || "";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleCacheCacheSubmit(webhookUrl, gameId, discordId, username, saisie));
    return;
  }

  // ── Cache-cache : bouton "Mes essais" (éphémère) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("cachecache_essais:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const discordId = body.member?.user?.id;
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleCacheCacheEssais(webhookUrl, gameId, discordId));
    return;
  }

  // ── Jeu Pendu : [Jouer] du post public → vue éphémère du joueur ──
  if (body.type === 3 && typeof body.data?.custom_id === "string" && body.data.custom_id.startsWith("pendu_jouer:")) {
    const gameId = body.data.custom_id.split(":")[1];
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handlePenduJouer(webhookUrl, gameId, discordId, username));
    return;
  }

  // ── Jeu Pendu : [Proposer le mot] → fenêtre de saisie (synchrone) ──
  if (body.type === 3 && typeof body.data?.custom_id === "string" && body.data.custom_id.startsWith("pendu_proposer:")) {
    const gameId = body.data.custom_id.split(":")[1];
    return res.status(200).json({ type: 9, data: buildPenduModalMot(gameId) });
  }

  // ── Jeu Pendu : voyelle (bouton) ou consonne (menu), vue éditée en place ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    (body.data.custom_id.startsWith("pendu_lettre:") || body.data.custom_id.startsWith("pendu_consonne:"))
  ) {
    const [action, gameId, lettre] = body.data.custom_id.split(":");
    const discordId = body.member?.user?.id;
    res.status(200).json({ type: 6 });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handlePenduLettre(webhookUrl, gameId, discordId, action === "pendu_lettre" ? lettre : body.data.values?.[0]));
    return;
  }

  // ── Jeu Pendu : fenêtre de saisie soumise (body.type 5 = MODAL_SUBMIT),
  // vue éditée en place (réponse 6, la fenêtre vient d'un bouton de la vue) ──
  if (body.type === 5 && typeof body.data?.custom_id === "string" && body.data.custom_id.startsWith("pendu_mot:")) {
    const gameId = body.data.custom_id.split(":")[1];
    const mot = body.data.components?.[0]?.components?.[0]?.value ?? "";
    const discordId = body.member?.user?.id;
    res.status(200).json({ type: 6 });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handlePenduMot(webhookUrl, gameId, discordId, mot));
    return;
  }

  // ── Jeu Frame : bouton "Valider" → ouverture de la Modal ──
  // Réponse synchrone immédiate obligatoire : l'ouverture d'une Modal ne
  // peut pas être différée (pas de runBackground ici).
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("frame_answer:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    return res
      .status(200)
      .json({ type: 9, data: buildFrameAnswerModal(gameId) });
  }

  // ── Jeu Frame : soumission de la Modal (réponse du joueur) ──
  // body.type === 5 ici est un MODAL_SUBMIT (InteractionType), à ne pas
  // confondre avec le type de réponse 5 (DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE)
  // utilisé plus haut dans ce fichier — deux enums Discord distinctes qui
  // partagent des valeurs numériques.
  if (
    body.type === 5 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("frame_answer_modal:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const rawAnswer = body.data.components?.[0]?.components?.[0]?.value || "";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";

    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() =>
      handleFrameModalSubmit(
        webhookUrl,
        gameId,
        discordId,
        username,
        rawAnswer,
      ),
    );
    return;
  }

  // ── Jeu Zoom truc : bouton indice ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("zoom_hint:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";

    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() =>
      handleZoomHintButton(webhookUrl, gameId, discordId, username),
    );
    return;
  }

  // ── Jeu Zoom truc : bouton "Répondre" → ouverture de la Modal ──
  // Réponse synchrone immédiate obligatoire : l'ouverture d'une Modal ne
  // peut pas être différée (pas de runBackground ici).
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("zoom_answer:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    return res
      .status(200)
      .json({ type: 9, data: buildZoomAnswerModal(gameId) });
  }

  // ── Jeu Zoom truc : soumission de la Modal (réponse du joueur) ──
  // body.type === 5 ici est un MODAL_SUBMIT (InteractionType), à ne pas
  // confondre avec le type de réponse 5 (DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE)
  // utilisé plus haut dans ce fichier — deux enums Discord distinctes qui
  // partagent des valeurs numériques.
  if (
    body.type === 5 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("zoom_answer_modal:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const rawAnswer = body.data.components?.[0]?.components?.[0]?.value || "";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";

    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() =>
      handleZoomModalSubmit(
        webhookUrl,
        gameId,
        discordId,
        username,
        rawAnswer,
      ),
    );
    return;
  }

  // ── Jeu Zoom logo : bouton indice ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("zoom2_hint:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleZoom2HintButton(webhookUrl, gameId, discordId, username));
    return;
  }

  // ── Jeu Zoom logo : bouton indice « domaine d'activité » ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("zoom2_domaine:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleZoom2DomaineButton(webhookUrl, gameId, discordId, username));
    return;
  }

  // ── Jeu Zoom logo : bouton "Répondre" → ouverture de la Modal (synchrone) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("zoom2_answer:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    return res.status(200).json({ type: 9, data: buildZoom2AnswerModal(gameId) });
  }

  // ── Jeu Zoom logo : soumission de la Modal (body.type 5 = MODAL_SUBMIT) ──
  if (
    body.type === 5 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("zoom2_answer_modal:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const rawAnswer = body.data.components?.[0]?.components?.[0]?.value || "";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleZoom2ModalSubmit(webhookUrl, gameId, discordId, username, rawAnswer));
    return;
  }

  // ── Jeu Dans les yeux : bouton indice ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("yeux_hint:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleYeuxHintButton(webhookUrl, gameId, discordId, username));
    return;
  }

  // ── Jeu Dans les yeux : bouton indice « domaine » ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("yeux_domaine:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleYeuxDomaineButton(webhookUrl, gameId, discordId, username));
    return;
  }

  // ── Jeu Dans les yeux : bouton "Répondre" → ouverture de la Modal (synchrone) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("yeux_answer:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    return res.status(200).json({ type: 9, data: buildYeuxAnswerModal(gameId) });
  }

  // ── Jeu Dans les yeux : soumission de la Modal (body.type 5 = MODAL_SUBMIT) ──
  if (
    body.type === 5 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("yeux_answer_modal:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const rawAnswer = body.data.components?.[0]?.components?.[0]?.value || "";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleYeuxModalSubmit(webhookUrl, gameId, discordId, username, rawAnswer));
    return;
  }

  // ── /kevina : état des lieux des mini-jeux réguliers + jeu spécial
  // du moment — réponse publique (pas de flags: 64), c'est un tableau de
  // bord partagé, pas une info personnelle.
  if (body.type === 2 && body.data?.name === "kevina") {
    res.status(200).json({ type: 5 });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleMiniJeuxCommand(webhookUrl));
    return;
  }

  // ── /kevina : bouton "Mon passeport" ──
  // Les anciens messages /kevina portent encore "minijeux_refresh" :
  // même traitement, le bouton ouvrant de toute façon un message à part.
  if (
    body.type === 3 &&
    (body.data?.custom_id === "minijeux_participation" ||
      body.data?.custom_id === "minijeux_refresh")
  ) {
    const discordId = body.member?.user?.id ?? body.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    // type 5 + flags 64 : NOUVEAU message éphémère (personnel), le tableau
    // de bord public reste inchangé.
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() =>
      handleMiniJeuxParticipation(webhookUrl, discordId, username),
    );
    return;
  }

  // ── /kevina : bouton "📊 Stats" (message éphémère, stats globales) ──
  if (body.type === 3 && body.data?.custom_id === "minijeux_stats") {
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleMiniJeuxStats(webhookUrl));
    return;
  }

  // ── /aide : liste des commandes de Kévina (statique, éphémère) ──
  if (body.type === 2 && body.data?.name === "aide") {
    return res.status(200).json({ type: 4, data: buildAideMessage() });
  }

  // ── /kevina-champions : palmarès des Boss de fin de saison ──
  if (body.type === 2 && body.data?.name === "kevina-champions") {
    res.status(200).json({ type: 5 });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleMiniJeuxChampions(webhookUrl));
    return;
  }

  // ── Jeu Pêle-mêle : bouton "Proposer un mot" → Modal ──
  // Le MÊME bouton sert à toutes les tentatives (pas de bouton "Reproposer"
  // séparé) puisqu'il n'y a pas de notion de victoire qui change son libellé.
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("pelemele_answer:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    return res
      .status(200)
      .json({ type: 9, data: buildPeleMeleAnswerModal(gameId) });
  }

  // ── Jeu Pêle-mêle : bouton "Règles" ──
  // Contenu 100% statique (aucune lecture d'état/Redis) : réponse synchrone
  // directe, pas besoin du différé+webhook utilisé pour la soumission de mot.
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id === "pelemele_rules"
  ) {
    return res
      .status(200)
      .json({ type: 4, data: { embeds: [buildPeleMeleRulesEmbed()], flags: 64 } });
  }

  // ── Jeu Pêle-mêle : bouton "Journal" ──
  // Lecture Redis (participant + historique de saison) : différé + webhook,
  // même mécanique que la soumission de mot ci-dessous.
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id === "pelemele_journal"
  ) {
    const discordId = body.member?.user?.id;
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handlePeleMeleJournalButton(webhookUrl, discordId));
    return;
  }

  // ── Jeu Pêle-mêle : soumission de la Modal ──
  if (
    body.type === 5 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("pelemele_answer_modal:")
  ) {
    const gameId = body.data.custom_id.split(":")[1];
    const rawAnswer = body.data.components?.[0]?.components?.[0]?.value || "";
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";

    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() =>
      handlePeleMeleModalSubmit(
        webhookUrl,
        gameId,
        discordId,
        username,
        rawAnswer,
      ),
    );
    return;
  }

  // ── Jeu Trivia : boutons de réponse A/B/C/D ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("trivia_answer:")
  ) {
    const [, gameId, letter] = body.data.custom_id.split(":");
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    // type 5 = DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE (éphémère) : réponse
    // définitive au premier clic, un simple QCM ne nécessite pas de Modal.
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleTriviaAnswer(webhookUrl, gameId, letter, discordId, username));
    return;
  }

  // ── Jeu Trivia Geek : boutons de réponse A/B/C/D (même ACK que Trivia) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("triviageek_answer:")
  ) {
    const [, gameId, letter] = body.data.custom_id.split(":");
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleTriviaGeekAnswer(webhookUrl, gameId, letter, discordId, username));
    return;
  }

  // ── Jeu L'Intrus du Pokédex : boutons de réponse A/B/C/D (même ACK que Trivia) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("intrus_answer:")
  ) {
    const [, gameId, letter] = body.data.custom_id.split(":");
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleIntrusAnswer(webhookUrl, gameId, letter, discordId, username));
    return;
  }

  // ── Jeu Sékoidon : boutons de réponse A/B/C/D (même ACK que Trivia) ──
  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("sekoidon_answer:")
  ) {
    const [, gameId, letter] = body.data.custom_id.split(":");
    const discordId = body.member?.user?.id;
    const username =
      body.member?.nick ||
      body.member?.user?.global_name ||
      body.member?.user?.username ||
      "Inconnu";
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleSekoidonAnswer(webhookUrl, gameId, letter, discordId, username));
    return;
  }
}
