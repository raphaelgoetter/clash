// ============================================================
// pendu.js — Handlers Discord du mini-jeu « Pendu » (groupe « Jeux de mots »
// du samedi, voir jeux/services/refonte.js) : le même mot pour tous, une
// partie par joueur et par manche, dans une vue éphémère (mêmes boutons et
// mêmes images que le duel `/pendu`). En production, la publication passe
// par jeux/scripts/postJeuxDeLettres.js (orchestrateur du groupe, qui
// poste aussi le récap de fin de saison).
//
// custom_id : pendu_jouer:<gameId> (post public : ouvre ou reprend sa
// partie), pendu_lettre:<gameId>:<lettre> (voyelles), pendu_consonne:<gameId>
// (menu, lettre dans values), pendu_proposer:<gameId> (ouvre la fenêtre de
// saisie, réponse synchrone dans la route), pendu_mot:<gameId> (fenêtre
// soumise), pendu_precedente (manche précédente).
//
// 1 minute par proposition, sinon pendu : l'invocation de chaque action
// attend l'échéance du joueur puis l'applique si rien n'a bougé
// (surveiller()).
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import {
  DELAI_ACTION_SECONDES,
  agir,
  computeSeasonMancheTotal,
  computeSeasonRanking,
  countPlayers,
  findTiedRank,
  getPenduLabel,
  getSeasonMancheNumber,
  getSeasonManches,
  motAffiche,
  ouvrirPartie,
  previewNextGame,
  readState,
  startNewGame,
  writeState,
  alreadyPostedThisWeek,
} from "../../services/pendu.js";
import { CONSONNES, ERREURS_MAX, ERREURS_MOT_FAUX, VOYELLES, echeance, lettresFausses, motif, normaliser, proposerLettre, proposerMot } from "../../services/penduRules.js";
import { encodeVue } from "../../services/penduImage.js";
import { versV2 } from "./penduDuel.js";
import { nomSaison } from "../../services/saison.js";
import { cibleNotification, champsNotification } from "../../services/notification.js";
import { resolveDisplayName } from "@clash/commun/discordUsers.js";
import { deletePreviousRoundMessage } from "@clash/commun/discordMessages.js";
import { URL_JEUX } from "../../services/urlJeux.js";
import { boutonManchePrecedente, creerHandlerManchePrecedente, decrireParReponse } from "./manchePrecedente.js";
import { piedProchaineManche, suivreParticipants } from "./participantsManche.js";
import { signalerTrouve } from "./plusRapides.js";

const PENDU_COLOR = 0x8d6e63;
const TITRE_VUE = "🪢 Pendu";
// Jeton d'interaction Discord valable 15 min : marge d'une minute
const WEBHOOK_VALIDITE_MS = 14 * 60_000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const plural = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
// Limite en texte fixe : un horodatage relatif <t:…:R> s'afficherait dans la
// langue du client Discord
const LIMITE = DELAI_ACTION_SECONDES % 60 === 0 ? plural(DELAI_ACTION_SECONDES / 60, "minute") : plural(DELAI_ACTION_SECONDES, "seconde");

const urlVue = ({ motif: m, fausses = [], erreurs = 0, fin = null }) => `${URL_JEUX}/api/pendu/vue?d=${encodeVue({ motif: m, fausses, erreurs, fin })}`;
const urlVuePartie = (d) =>
  urlVue({ motif: motif(d, "joueur"), fausses: lettresFausses(d, "joueur"), erreurs: d.joueurs.joueur.erreurs, fin: d.joueurs.joueur.fin });

// ── Post public de la manche ────────────────────────────────────

function buildPenduEmbed({ longueur, seasonId, seasonManche, seasonMancheTotal }) {
  return {
    title: "🪢 Le jeu du samedi : Pendu !",
    description: [
      `**${nomSaison(seasonId)} · Manche ${seasonManche}/${seasonMancheTotal}**`,
      "",
      `Trouve le mot de la semaine (**${longueur} lettres**), le même pour tous.`,
      "",
      "**Règles**",
      "- Une seule partie par manche",
      `- ⏰ ${LIMITE} par proposition, sinon pendu`,
      `- 💀 ${ERREURS_MAX} erreurs : pendu (un mot faux compte ${ERREURS_MOT_FAUX} erreurs)`,
      "",
      "**Barème**",
      "- Mot trouvé sans erreur : **10 pts**",
      "- Chaque erreur : **-1 pt**",
      "- Pendu : **0 pt**",
      "",
      "**Merci de ne pas spoiler, sinon c'est pas drôle !**",
    ].join("\n"),
    // Potence vide et cases du mot : seule la longueur est dans l'URL
    image: { url: urlVue({ motif: "_".repeat(longueur) }) },
    color: PENDU_COLOR,
    footer: { text: piedProchaineManche("samedi") },
  };
}

function buildPenduComponents(gameId) {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 3, label: "Jouer", emoji: { name: "🪢" }, custom_id: `pendu_jouer:${gameId}` },
        boutonManchePrecedente("pendu"),
      ],
    },
  ];
}

// ── Récapitulatif de fin de saison ──────────────────────────────
// Posté uniquement par l'orchestrateur du groupe (postJeuxDeLettres.js).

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
  if (hiddenCount > 0) lines.push(`… et ${hiddenCount} autre${hiddenCount > 1 ? "s" : ""} joueur${hiddenCount > 1 ? "s" : ""}`);
  if (manchesPlayed?.length > 0) {
    lines.push("", "**Mots de la saison :**", ...manchesPlayed.map((m) => `Manche ${m.seasonManche} : ${m.label}`));
  }
  lines.push("", newSeasonId == null ? "Bravo à tous !" : `Bravo à tous ! Rendez-vous juste après pour le lancement de la ${nomSaison(newSeasonId)}.`);
  return {
    title: `🏆 Fin de la ${nomSaison(endedSeasonId)} « Pendu » !`,
    description:
      `Merci aux ${seasonRanking.length} joueur${seasonRanking.length > 1 ? "s" : ""} qui ont participé à ce mini-jeu cette saison.\n\n` +
      lines.join("\n"),
    color: PENDU_COLOR,
  };
}

async function getSeasonManchesPlayed(seasonId) {
  const gameIds = await getSeasonManches(seasonId);
  const manches = await Promise.all(
    gameIds.map(async (gameId) => ({ seasonManche: await getSeasonMancheNumber(seasonId, gameId), label: await getPenduLabel(gameId) })),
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
  const embed = buildSeasonRecapEmbed(resolvedRanking, endedSeasonId, newSeasonId, await getSeasonManchesPlayed(endedSeasonId));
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
// `force` ignore le garde-fou anti-double-post (rattrapage manuel).
// `skipSeasonRecap` : accepté pour l'homogénéité avec l'orchestrateur,
// ignoré (pas de logique de récap interne).
export async function postPendu(channelId, { dryRun = false, noPing = false, isPublic = false, force = false, skipSeasonRecap = false, rng = Math.random } = {}) {
  // Verrou : jamais de ping hors salon public, quel que soit noPing
  if (!isPublic) noPing = true;
  void skipSeasonRecap;

  if (dryRun) {
    const apercu = await previewNextGame({ rng });
    const embed = buildPenduEmbed({
      longueur: normaliser(apercu.mot).length,
      seasonId: apercu.seasonId,
      seasonManche: apercu.seasonManche,
      seasonMancheTotal: computeSeasonMancheTotal(apercu.seasonManche),
    });
    const pingRoleId = noPing ? null : await cibleNotification();
    return { dryRun: true, mot: apercu.mot, embed, components: buildPenduComponents(apercu.gameId), pingRoleId };
  }

  if (!force && (await alreadyPostedThisWeek())) return { skipped: true, reason: "already-posted-this-week" };

  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN manquant.");

  const previousState = await readState();
  const { state } = await startNewGame(channelId, { rng });
  const embed = buildPenduEmbed({
    longueur: normaliser(state.mot).length,
    seasonId: state.seasonId,
    seasonManche: state.seasonManche,
    seasonMancheTotal: state.seasonMancheTotal,
  });
  const roleId = noPing ? null : await cibleNotification();
  const res = await fetchDiscord(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [embed], components: buildPenduComponents(state.gameId), ...champsNotification(roleId) }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
  }
  const message = await res.json();
  state.messageId = message.id;
  state.embed = embed;
  await writeState(state);
  await deletePreviousRoundMessage(previousState, "Pendu");
  return { state, mot: state.mot, message };
}

// ── Vue éphémère du joueur ──────────────────────────────────────

const urlMessage = (webhookUrl) => (webhookUrl.includes("/messages/") ? webhookUrl : `${webhookUrl}/messages/@original`);

async function patchVue(webhookUrl, payload) {
  if (!webhookUrl) return;
  try {
    const res = await fetchDiscord(urlMessage(webhookUrl), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(versV2(payload)),
    });
    if (!res.ok) console.error(`[Pendu] PATCH refusé (${res.status}) :`, (await res.text()).slice(0, 300));
  } catch (err) {
    console.error("[Pendu] Échec PATCH:", err.message);
  }
}

const boutonVoyelle = (gameId, l, jouee) => ({ type: 2, style: 2, label: l, custom_id: `pendu_lettre:${gameId}:${l}`, disabled: jouee });

// Voyelles A E I O U en boutons, puis Y et Proposer le mot ; consonnes
// restantes dans un menu (au plus 20 options, sous la limite de 25).
function boutonsJeu(gameId, j) {
  const jouee = (l) => j.lettres.includes(l);
  const [y, autres] = [VOYELLES.at(-1), VOYELLES.slice(0, -1)];
  const restantes = CONSONNES.filter((l) => !jouee(l));
  return [
    { type: 1, components: autres.map((l) => boutonVoyelle(gameId, l, jouee(l))) },
    {
      type: 1,
      components: [
        boutonVoyelle(gameId, y, jouee(y)),
        { type: 2, style: 1, label: "Proposer le mot", emoji: { name: "✏️" }, custom_id: `pendu_proposer:${gameId}` },
      ],
    },
    ...(restantes.length
      ? [{ type: 1, components: [{ type: 3, custom_id: `pendu_consonne:${gameId}`, placeholder: "Choisir une consonne", options: restantes.map((l) => ({ label: l, value: l })) }] }]
      : []),
  ];
}

const FINS = {
  trouve: (j, score) => `🎉 Trouvé avec ${plural(j.erreurs, "erreur")} : **${plural(score, "pt")}** !`,
  pendu: () => "💀 Pendu ! Le mot sera dévoilé à la prochaine manche.",
  temps: () => "⏰ Temps écoulé : pendu ! Le mot sera dévoilé à la prochaine manche.",
};

// Vue d'une partie (en cours ou finie), `texte` : retour de la dernière action.
export function buildVue(partie, { texte = null } = {}) {
  const d = partie.duel;
  const j = d.joueurs.joueur;
  const faux = j.motsFaux.length ? [`Mots refusés : ${j.motsFaux.map((m) => `~~${m}~~`).join(", ")}`] : [];
  if (j.fin) {
    const fin = j.fin === "trouve" ? [`Le mot était **${motAffiche(d.mot)}**.`] : [];
    return {
      embeds: [{ title: TITRE_VUE, description: [...(texte ? [texte] : []), FINS[j.fin](j, partie.score ?? 0), ...fin, ...faux].join("\n"), image: { url: urlVuePartie(d) }, color: PENDU_COLOR }],
      components: [],
    };
  }
  return {
    embeds: [
      {
        title: TITRE_VUE,
        description: [`Mot de **${d.cible.length} lettres** · ${plural(j.erreurs, "erreur")} sur ${ERREURS_MAX}`, ...(texte ? [texte] : []), ...faux, `⏰ Limite : ${LIMITE}.`].join("\n"),
        image: { url: urlVuePartie(d) },
        color: PENDU_COLOR,
      },
    ],
    components: boutonsJeu(partie.gameId, j),
  };
}

// Fenêtre de saisie (réponse synchrone de la route, sans état lu)
export function buildModalMot(gameId) {
  return {
    custom_id: `pendu_mot:${gameId}`,
    title: "Proposer le mot",
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: "pendu_mot_input",
            style: 1,
            label: `Ton mot (faux : +${ERREURS_MOT_FAUX} erreurs)`,
            placeholder: "Accents et majuscules ignorés",
            required: true,
            max_length: 30,
          },
        ],
      },
    ],
  };
}

const MANCHE_TERMINEE = { content: "⚠️ Cette manche est terminée." };

// ── DM de fin de manche (mot trouvé) ────────────────────────────

async function sendPenduDM(discordId, text) {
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
      body: JSON.stringify({ content: text }),
    });
    return true;
  } catch (err) {
    console.error("[Pendu] Échec envoi DM:", err.message);
    return false;
  }
}

async function apresFin(partie, resultat) {
  if (!resultat.vientDeFinir || !resultat.participant?.solved) return;
  await signalerTrouve({
    prefixe: "pendu",
    gameId: partie.gameId,
    channelId: partie.channelId,
    debut: partie.postedAt,
    discordId: partie.discordId,
    pseudo: partie.username,
    at: resultat.participant.solvedAt,
  });
  const [state, ranking] = await Promise.all([readState(), computeSeasonRanking(partie.seasonId)]);
  const seasonScore = ranking.find((e) => e.discordId === partie.discordId)?.totalScore ?? partie.score;
  const manche = state?.gameId === partie.gameId ? ` · Manche ${state.seasonManche}/${state.seasonMancheTotal}` : "";
  await sendPenduDM(
    partie.discordId,
    [
      `**Pendu : ${nomSaison(partie.seasonId)}${manche}**`,
      "",
      `🪢 **${motAffiche(partie.duel.mot)}**, bien trouvé !`,
      `Score de cette manche : **${partie.score} pts**`,
      `Score total de la saison : **${seasonScore} pts**`,
    ].join("\n"),
  );
}

// Fin du délai sans clic : l'invocation attend l'échéance du joueur, puis
// applique le délai s'il n'a rien joué entre-temps (sa vue passe au pendu).
async function surveiller(partie) {
  const fin = echeance(partie.duel, "joueur", DELAI_ACTION_SECONDES * 1000);
  if (fin === null) return;
  await pause(Math.max(0, fin - Date.now()) + 1000);
  const { partie: p, resultat } = await agir(partie.gameId, partie.discordId, () => ({}));
  if (!p || !resultat.vientDeFinir) return;
  const w = p.webhook;
  if (w && Date.now() - w.at < WEBHOOK_VALIDITE_MS) await patchVue(w.url, buildVue(p));
}

// La manche `gameId` est-elle toujours celle en cours ?
async function mancheEnCours(gameId) {
  const state = await readState();
  return state?.gameId === gameId ? state : null;
}

// [Jouer] du post public : partie du joueur (créée au premier clic, puis
// reprise telle quelle, chrono compris) dans la réponse éphémère.
async function handleJouerInterne(webhookUrl, gameId, discordId, username, { attendre = true } = {}) {
  try {
    const state = await mancheEnCours(gameId);
    if (!state) {
      await patchVue(webhookUrl, MANCHE_TERMINEE);
      return;
    }
    const { partie, nouvelle, resultat } = await ouvrirPartie(state, discordId, username, webhookUrl);
    const texte = nouvelle ? null : partie.fini ? "Tu as déjà joué cette manche." : "Reprise de ta partie.";
    await patchVue(webhookUrl, buildVue(partie, { texte }));
    await apresFin(partie, resultat);
    if (attendre && !partie.fini) await surveiller(partie);
  } catch (err) {
    console.error("[Pendu] Échec Jouer:", err.message);
    await patchVue(webhookUrl, { content: `⚠️ ${err.message}` });
  }
}

function retour(action, r) {
  if (action.type === "lettre") return r.present ? `✅ **${action.lettre}** : ${r.nb} fois dans le mot.` : `❌ Pas de **${action.lettre}** dans le mot.`;
  return r.juste ? null : `❌ **${action.mot}** n'est pas le mot (+${ERREURS_MOT_FAUX} erreurs).`;
}

const AVERTISSEMENTS = { lettre: "Lettre invalide.", dejaJouee: "Lettre déjà proposée.", vide: "Mot vide." };

// Proposition : { type: "lettre", lettre } | { type: "mot", mot }.
async function executer(webhookUrl, gameId, discordId, action, { attendre = true } = {}) {
  if (!(await mancheEnCours(gameId))) {
    await patchVue(webhookUrl, MANCHE_TERMINEE);
    return;
  }
  const { partie, resultat } = await agir(gameId, discordId, (p) => {
    p.webhook = { url: webhookUrl, at: Date.now() };
    // Délai dépassé (appliqué juste avant par agir()) ou partie finie : vue de fin
    if (p.duel.joueurs.joueur.fin) return {};
    const r = action.type === "lettre" ? proposerLettre(p.duel, "joueur", action.lettre) : proposerMot(p.duel, "joueur", action.mot);
    return r.erreur ? { texte: `⚠️ ${AVERTISSEMENTS[r.erreur] ?? "Action impossible."}` } : { coup: true, texte: retour(action, r) };
  });
  if (!partie) {
    await patchVue(webhookUrl, { content: "Clique sur **Jouer** sous le message du Pendu pour commencer." });
    return;
  }
  await patchVue(webhookUrl, buildVue(partie, { texte: resultat.texte ?? null }));
  await apresFin(partie, resultat);
  if (attendre && resultat.coup && !partie.fini) await surveiller(partie);
}

// [Voyelle] ou menu des consonnes
export async function handleLettre(webhookUrl, gameId, discordId, lettre, options) {
  try {
    await executer(webhookUrl, gameId, discordId, { type: "lettre", lettre: String(lettre ?? "").slice(0, 1).toUpperCase() }, options);
  } catch (err) {
    console.error("[Pendu] Échec lettre:", err.message);
  }
}

// Fenêtre de saisie soumise
export async function handleMot(webhookUrl, gameId, discordId, mot, options) {
  try {
    await executer(webhookUrl, gameId, discordId, { type: "mot", mot: String(mot ?? "").slice(0, 30) }, options);
  } catch (err) {
    console.error("[Pendu] Échec proposition:", err.message);
  }
}

// Pied du post public : nombre de participants (participantsManche.js)
const SUIVI_PARTICIPANTS = { readState, compter: countPlayers, label: "Pendu" };
export const handleJouer = suivreParticipants(SUIVI_PARTICIPANTS, handleJouerInterne);

// Bouton « ⏮️ Manche précédente » (voir manchePrecedente.js).
export const handleManchePrecedente = creerHandlerManchePrecedente({
  prefixe: "pendu",
  nom: "Pendu",
  couleur: PENDU_COLOR,
  readState,
  decrire: decrireParReponse({ prefixe: "pendu", reponse: getPenduLabel }),
});
