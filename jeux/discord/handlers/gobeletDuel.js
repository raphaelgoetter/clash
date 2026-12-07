// ============================================================
// gobeletDuel.js — Handlers Discord pour le Jeu du Gobelet, duel autonome
// (1 ou 2 joueurs, N manches), lancé à la demande via /gobelet.
//
// Développé EN PARALLÈLE du jeu spécial (_handlers/gobelet.js), sans aucun
// impact dessus : custom_id préfixés `gobeletduel_*` (jamais `gobelet_*`),
// état Redis dans jeux/services/gobeletDuel.js (`gobeletduel:*`), aucun
// import d'état du service du jeu spécial (seules ses fonctions pures sont
// réutilisées).
//
// Contrairement au jeu spécial, le message public est ÉDITÉ EN PLACE à
// chaque avancée : il n'y a pas de "jour" qui change, seulement des
// manches qui s'enchaînent en direct. En fin de partie, le récapitulatif
// est reposté dans un nouveau message et l'original supprimé.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import { boutonRejouer } from "../rejouerDuel.js";
import {
  enregistrerMessagePublic,
  startGame,
  joinAndDeal,
  toggleKept,
  relance,
  valider,
  choisir,
  checkAndResolveManche,
  listHands,
  readPoints,
  readScores,
  saveHandWebhook,
  readHandWebhooks,
  INACTIVITE_SECONDES,
} from "../../services/gobeletDuel.js";
import {
  COMBINATIONS,
  computeBestCombination,
  formatBaremeLines,
  listChoices,
  JOKER,
  NO_COMBINATION,
} from "../../services/gobelet.js";
import { COURTS, encodeFin, encodeMain, encodeManche, meilleureCombinaison } from "../../services/gobeletImage.js";
import { emojisDesGobeletDisponibles, formatDesGobelet } from "../../services/desGobelet.js";
import {
  getRoleIdByName,
  MINI_JEUX_ROLE_NAME,
} from "@clash/commun/discordRoles.js";
import { resolveDisplayName } from "@clash/commun/discordUsers.js";
import { rangExAequo } from "@clash/commun/classement.js";
import { URL_JEUX } from "../../services/urlJeux.js";

const GOBELETDUEL_COLOR = 0x9b59b6;
// « 2 minutes » : délai d'abandon d'une partie sans action
const DELAI_INACTIVITE = `${INACTIVITE_SECONDES / 60} minutes`;
const NO_KEPT = [false, false, false, false, false];


// Dés en image (gobeletImage.js) : main du joueur, dernière manche (message
// public) et fin de partie. Les boutons de dés gardent la valeur en libellé.

// ── Résolution des rôles/utilisateurs ────────────────────────────────

export function extractMember(body) {
  const discordId = body.member?.user?.id;
  const username =
    body.member?.nick ||
    body.member?.user?.global_name ||
    body.member?.user?.username ||
    "Inconnu";
  return { discordId, username };
}

export async function memberHasMiniJeuxRole(body) {
  const roleId = await getRoleIdByName(MINI_JEUX_ROLE_NAME);
  if (!roleId) return false;
  const roles = body.member?.roles;
  return Array.isArray(roles) && roles.includes(roleId);
}

// ── Édition en place (réponses aux interactions) ──────────────────

async function patchOriginal(webhookUrl, payload) {
  if (!webhookUrl) return;
  try {
    const res = await fetchDiscord(`${webhookUrl}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) console.error(`[GobeletDuel] PATCH refusé (${res.status}) :`, (await res.text()).slice(0, 300));
  } catch (err) {
    console.error("[GobeletDuel] Échec PATCH:", err.message);
  }
}

// Supprime la réponse éphémère différée : une fois la table publiée dans le
// salon, un accusé "Table ouverte" privé ne sert à rien.
async function deleteOriginal(webhookUrl) {
  if (!webhookUrl) return;
  try {
    await fetchDiscord(`${webhookUrl}/messages/@original`, { method: "DELETE" });
  } catch (err) {
    console.error("[GobeletDuel] Échec DELETE:", err.message);
  }
}

async function patchPublicMessage(state, payload) {
  const token = process.env.DISCORD_TOKEN;
  if (!token || !state?.channelId || !state?.messageId) return;
  try {
    const res = await fetchDiscord(
      `https://discord.com/api/v10/channels/${state.channelId}/messages/${state.messageId}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bot ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
    if (!res.ok) {
      console.warn(
        `[GobeletDuel] Échec édition du message public (${res.status}).`,
      );
    }
  } catch (err) {
    console.warn(
      "[GobeletDuel] Erreur réseau à l'édition du message public:",
      err.message,
    );
  }
}

// Fin de partie : le récapitulatif complet est publié dans un NOUVEAU post
// (visible en bas du salon), puis le message de la partie est supprimé.
// Repli : si le nouveau post échoue, on édite l'ancien plutôt que de perdre
// le récapitulatif.
async function postFinalMessage(state, payload) {
  const token = process.env.DISCORD_TOKEN;
  if (!token || !state?.channelId) return;
  const headers = { Authorization: `Bot ${token}` };
  try {
    const res = await fetchDiscord(
      `https://discord.com/api/v10/channels/${state.channelId}/messages`,
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        // Jamais de ping, même si une mention se glissait
        body: JSON.stringify({ allowed_mentions: { parse: [] }, ...payload }),
      },
    );
    if (!res.ok) {
      console.warn(`[GobeletDuel] Échec envoi du récapitulatif (${res.status}).`);
      await patchPublicMessage(state, payload);
      return;
    }
  } catch (err) {
    console.warn("[GobeletDuel] Erreur réseau à l'envoi du récapitulatif:", err.message);
    await patchPublicMessage(state, payload);
    return;
  }
  await deletePublicMessage(state);
}

// Supprime le message public de la partie (fin de partie, ou partie solo
// remplacée par un nouveau /gobelet).
async function deletePublicMessage(state) {
  const token = process.env.DISCORD_TOKEN;
  if (!token || !state?.channelId || !state?.messageId) return;
  const headers = { Authorization: `Bot ${token}` };
  try {
    const res = await fetchDiscord(
      `https://discord.com/api/v10/channels/${state.channelId}/messages/${state.messageId}`,
      { method: "DELETE", headers },
    );
    if (!res.ok && res.status !== 404) {
      console.warn(`[GobeletDuel] Échec suppression du message de la partie (${res.status}).`);
    }
  } catch (err) {
    console.warn("[GobeletDuel] Erreur réseau à la suppression du message de la partie:", err.message);
  }
}

// ── Embed / composants du message public ──────────────────────────

// Jamais désactivé : le bouton "Jouer" (puis "Reprendre ma partie") sert aussi aux joueurs déjà inscrits
// pour recevoir leur main de la manche courante (à chaque manche). Le refus
// d'un NOUVEAU joueur une fois les inscriptions verrouillées est géré
// côté serveur (joinAndDeal) avec un message de rejet éphémère, pas en
// désactivant le bouton pour tout le monde.
const REGLES_BUTTON = {
  type: 2,
  style: 2,
  label: "Règles",
  emoji: { name: "📖" },
  custom_id: "gobeletduel_regles",
};

// Libellé du bouton de la partie : Jouer tant qu'une place est libre, puis
// Reprendre ma partie (règle commune des duels), même action.
function nomBoutonJouer(state) {
  return state?.rosterLocked ? "Reprendre ma partie" : "Jouer";
}

function buildJoinComponents(state) {
  return [
    {
      type: 1,
      components: [
        state.rosterLocked
          ? {
              type: 2,
              style: 2,
              label: "Reprendre ma partie",
              emoji: { name: "🎮" },
              custom_id: `gobeletduel_jouer:${state.gid}`,
            }
          : {
              type: 2,
              style: 3,
              label: "Jouer",
              emoji: { name: "🎲" },
              custom_id: `gobeletduel_jouer:${state.gid}`,
            },
        REGLES_BUTTON,
      ],
    },
  ];
}

// Récapitulatif de fin de partie : 🔁 Rejouer (même format) et Règles
function buildFinalComponents(state) {
  const options = { adversaire: state.maxPlayers === 1 ? "bot" : "1v1", manches: state.totalManches };
  return [{ type: 1, components: [boutonRejouer("gobeletduel", options), REGLES_BUTTON] }];
}

async function buildPendingLabel(state, hands) {
  const pendingIds = state.players.filter(
    (id) => !hands[id] || hands[id].status !== "termine",
  );
  const missingSeats = state.maxPlayers - state.players.length;
  const lines = [];
  if (pendingIds.length > 0) {
    const names = await Promise.all(
      pendingIds.map((id) => resolveDisplayName(id, hands[id]?.username)),
    );
    lines.push(
      `⏳ ${names.length > 1 ? "Doivent" : "Doit"} encore jouer cette manche (bouton **${nomBoutonJouer(state)}**) : ${names.join(", ")}`,
    );
  }
  // Roster incomplet : la manche attend les places libres avant d'être
  // résolue (voir isMancheReady côté service).
  if (missingSeats > 0) {
    lines.push(
      `⏳ En attente de ${missingSeats} joueur${missingSeats > 1 ? "s" : ""} supplémentaire${missingSeats > 1 ? "s" : ""}`,
    );
  }
  if (lines.length === 0) return "Tout le monde a joué, résolution en cours…";
  return lines.join("\n");
}

// Image de la dernière manche terminée (gobeletImage.js) : dés finaux,
// combinaison et total de chaque joueur, dans l'ordre des sièges. Titre :
// les points en solo, le meilleur score de la manche à 2.
async function urlImageManche(state, results) {
  const totaux = await readPoints(state.gid);
  const rang = (r) => (state.players.includes(r.discordId) ? state.players.indexOf(r.discordId) : state.players.length);
  const joueurs = await Promise.all(
    [...results]
      .sort((x, y) => rang(x) - rang(y))
      .map(async (r) => ({
        nom: await resolveDisplayName(r.discordId, r.username),
        des: r.dice,
        category: r.category,
        points: r.points,
        total: totaux[r.discordId] ?? 0,
      })),
  );
  const numero = state.manche - 1;
  let titre;
  if (joueurs.length === 1) {
    titre = `Manche ${numero} : ${joueurs[0].points > 0 ? `+${joueurs[0].points}` : "0 pt"}`;
  } else {
    const max = Math.max(...joueurs.map((j) => j.points));
    const tete = joueurs.filter((j) => j.points === max);
    titre = tete.length > 1 ? `Manche ${numero} : égalité à ${max}` : `Manche ${numero} : ${tete[0].nom} +${max}`;
  }
  return `${URL_JEUX}/api/gobelet/manche?d=${encodeManche({ titre, joueurs })}`;
}

// Sans `previousResults` explicite (rafraîchissement après un clic Jouer,
// Relancer…), le bilan est relu depuis l'état : il reste affiché pendant
// toute la manche suivante au lieu de disparaître au premier clic.
async function buildTableEmbed(
  state,
  { previousResults = state.lastResults } = {},
) {
  const hands = await listHands(state.gid, state.manche);
  const lines = [];

  // Bilan de la manche précédente : en image (pas d'image en manche 1)
  const imageManche = previousResults?.length ? await urlImageManche(state, previousResults) : null;

  // Pas de "Manche X/Y" ici : déjà dans le titre de l'embed (buildTableEmbed
  // est utilisé pour le body) — même principe que buildTodaySection du jeu
  // spécial (_handlers/gobelet.js).
  const seatsLabel = `${state.players.length}/${state.maxPlayers} joueur${state.maxPlayers > 1 ? "s" : ""} inscrit${state.players.length > 1 ? "s" : ""}`;
  // Inscriptions closes : pas d'appel générique (il laisserait croire qu'on
  // peut encore rejoindre), la ligne d'attente nomme les joueurs concernés.
  lines.push(
    "## 🎲 À vos dés !",
    ...(state.rosterLocked ? [] : ["Clique sur **Jouer** pour lancer tes 5 dés."]),
    "",
    seatsLabel,
  );

  if (state.players.length > 0) {
    lines.push(await buildPendingLabel(state, hands));
  } else {
    lines.push(
      "Clique sur **Jouer** pour t'inscrire et lancer ta première main.",
    );
  }

  // Pas de cron : le message d'une partie expirée resterait figé, d'où le
  // rappel du délai (relancé à chaque action). Texte fixe plutôt qu'un
  // horodatage relatif <t:…:R>, affiché dans la langue du client Discord.
  lines.push("", `⏰ Sans action pendant ${DELAI_INACTIVITE}, partie abandonnée.`);

  return {
    title: `🎲 Gobelet Duel (Manche ${state.manche}/${state.totalManches})`,
    description: lines.join("\n"),
    ...(imageManche ? { image: { url: imageManche } } : {}),
    color: GOBELETDUEL_COLOR,
    footer: {
      text: state.rosterLocked
        ? "Inscriptions closes, la partie a commencé."
        : `Places restantes : ${state.maxPlayers - state.players.length}`,
    },
  };
}

// Image de fin (gobeletImage.js) : pour chaque joueur, son total, les
// points de chaque manche et sa meilleure combinaison avec ses dés.
async function urlImageFin(state, ranking, pseudos) {
  const history = state.history || [];
  const points = Object.fromEntries(ranking.map((r) => [r.discordId, r.points]));
  const joueurs = await Promise.all(
    state.players.map(async (discordId) => {
      const manches = history
        .map((h) => h.results.find((r) => r.discordId === discordId))
        .filter(Boolean)
        .map((r) => ({ points: r.points, category: r.category, des: r.dice }));
      const best = meilleureCombinaison(manches);
      return {
        nom: await resolveDisplayName(discordId, pseudos.get(discordId)),
        points: points[discordId] ?? 0,
        manches,
        meilleure: best ? { des: best.des, category: best.category, points: best.points } : null,
      };
    }),
  );
  return `${URL_JEUX}/api/gobelet/fin?d=${encodeFin({ joueurs, totalManches: state.totalManches })}`;
}

// Le détail des manches est dans l'image : le texte se limite au total
// (solo) ou au classement (1v1) et au high score.
async function buildFinalEmbed(state, results, ranking, highScore) {
  // Pseudos de la partie (mains jouées), en repli de l'affichage Discord
  const pseudos = new Map(
    [...(state.history || []).flatMap((h) => h.results), ...results].map((r) => [r.discordId, r.username]),
  );
  const resolvedRanking = await Promise.all(
    ranking.map(async (r) => ({
      ...r,
      username: await resolveDisplayName(r.discordId, r.username ?? pseudos.get(r.discordId)),
    })),
  );
  const ptsLabel = (n) => `${n} pt${n > 1 ? "s" : ""}`;
  const isSolo = state.maxPlayers === 1;
  const partie = `Partie en ${state.totalManches} manches.`;
  const lines = isSolo
    ? [`${partie} Total : **${ptsLabel(resolvedRanking[0]?.points ?? 0)}**`]
    : [
        partie,
        ...(resolvedRanking.length
          ? resolvedRanking.map((r, i, list) => `${rangExAequo(list, i)}\\. ${r.username} (${ptsLabel(r.points)})`)
          : ["Personne n'a marqué de point."]),
      ];

  if (highScore) {
    const name = await resolveDisplayName(highScore.discordId, highScore.username);
    lines.push(`<:topplayers:1563107730397601792> High score : ${name} (${ptsLabel(highScore.points)})`);
  }

  // Titre au format des autres duels, joueurs dans l'ordre des sièges
  const noms = await Promise.all(state.players.map((id) => resolveDisplayName(id, pseudos.get(id))));
  const titre = isSolo ? `${noms[0]} en solo` : noms.join(" contre ");

  return {
    title: `🎲 Gobelet · ${titre}`,
    description: lines.join("\n"),
    image: { url: await urlImageFin(state, ranking, pseudos) },
    color: GOBELETDUEL_COLOR,
  };
}

// ── Commande /gobelet ──────────────────────────────────────────────

export async function handleGobeletCommand(
  webhookUrl,
  body,
  { maxPlayers, totalManches },
) {
  try {
    const channelId = body.channel_id;
    const { discordId } = extractMember(body);
    const result = await startGame(channelId, discordId, { maxPlayers, totalManches });

    if (result.alreadyActive) {
      await patchOriginal(webhookUrl, {
        content: `Un duel 1v1 est déjà en cours dans <#${result.state.channelId}> : attends qu'il se termine (ou qu'il soit abandonné après ${DELAI_INACTIVITE} sans action).`,
        embeds: [],
        components: [],
      });
      return;
    }
    if (result.replaced) await deletePublicMessage(result.replaced);

    const embed = await buildTableEmbed(result.state);
    const components = buildJoinComponents(result.state);

    const token = process.env.DISCORD_TOKEN;
    const res = await fetchDiscord(
      `https://discord.com/api/v10/channels/${channelId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ allowed_mentions: { parse: [] }, embeds: [embed], components }),
      },
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Erreur envoi salon Discord (${res.status}): ${errText}`);
    }
    const message = await res.json();
    await enregistrerMessagePublic(result.state.gid, message.id);

    await deleteOriginal(webhookUrl);
  } catch (err) {
    console.error("[GobeletDuel] Échec lancement:", err.message);
    await patchOriginal(webhookUrl, {
      content: "⚠️ Erreur lors du lancement de la partie.",
      embeds: [],
      components: [],
    });
  }
}

export async function handleGobeletRoleRejected(webhookUrl) {
  await patchOriginal(webhookUrl, {
    content:
      "Tu n'as pas le rôle nécessaire (MINI-JEUX) pour lancer une partie.",
    embeds: [],
    components: [],
  });
}

// ── Main du joueur — Jouer / conserver un dé / Relancer ─────────────

function buildHandStatusMessage(hand, manche) {
  if (hand.status === "termine") {
    return `🎯 Combinaison retenue : **${hand.category}**.\nTu gagnes **${hand.points} point${hand.points > 1 ? "s" : ""}** cette manche !`;
  }
  if (hand.status === "choix") {
    return "🎯 Plusieurs combinaisons possibles : choisis celle à retenir dans la liste pour terminer ta main.";
  }
  const rerollsLeft = 3 - hand.tirage;
  // Consigne détaillée à la première manche seulement, ensuite le joueur sait quoi faire
  if (manche > 1) {
    return `Tirage ${hand.tirage}/3. Il te reste ${rerollsLeft} lancer${rerollsLeft > 1 ? "s" : ""}.`;
  }
  return `Tirage ${hand.tirage}/3 : sélectionne les dés à conserver (🔒) puis clique sur **Relancer** pour relancer les autres. Il te reste ${rerollsLeft} relance${rerollsLeft > 1 ? "s" : ""}.`;
}

// Image de la main (gobeletImage.js) : dés (gardés cadenassés), tirages,
// combinaison retenue, grille des combinaisons (réalisées barrées, celles
// de l'adversaire marquées : chacune ne rapporte qu'une fois par partie).
function urlImageMain(state, hand, used, opponents = []) {
  const adv = opponents[0];
  const param = encodeMain({
    nom: hand.username ?? "Toi",
    des: hand.dice,
    tirage: hand.tirage,
    statut: hand.status,
    category: hand.category,
    points: hand.points,
    used: used ?? [],
    adversaire: adv ? { nom: adv.username || "Adversaire", used: adv.used } : null,
    legende: `Manche ${state.manche}/${state.totalManches}`,
  });
  return `${URL_JEUX}/api/gobelet/main?d=${param}`;
}

// Ligne de score sous le statut de la main : le sien seul contre
// Kévina/le Croupier, les deux en 1v1 (le joueur d'abord).
// `scores` déjà lus avec la main : pas de nouvel aller-retour Redis.
async function scoreLine(state, discordId, scores = null) {
  scores ??= await readScores(state);
  const moi = scores.find((s) => s.discordId === discordId)?.points ?? 0;
  const pts = (n) => `${n} pt${n > 1 ? "s" : ""}`;
  if (state.maxPlayers === 1) return `🏆 Score : **${pts(moi)}**`;
  const autres = scores.filter((s) => s.discordId !== discordId).map((s) => `${s.username ?? "Adversaire"} **${s.points}**`);
  return `🏆 Score : toi **${moi}**${autres.length ? `, ${autres.join(", ")}` : ""}`;
}

// Repli tant que les emojis de dés ne sont pas uploadés : image de la main.
// Indépendant des dés gardés (affichés par les boutons) : un clic sur un dé
// n'édite que les composants, sans recharger l'image.
async function buildHandEmbed(state, hand, used, opponents, discordId, scores = null) {
  return {
    title: `🎲 Ta main (Manche ${state.manche})`,
    description: `${buildHandStatusMessage(hand, state.manche)}\n${await scoreLine(state, discordId, scores)}`,
    image: { url: urlImageMain(state, hand, used, opponents) },
    color: GOBELETDUEL_COLOR,
  };
}

// Grille des combinaisons en texte (vue en emojis) : libellés courts de
// l'image, réalisées barrées, 🟠 devant celles de l'adversaire, retenue en
// gras ; Joker sans points (valeur variable). Lignes de 4, 5 et 4.
const GRILLE_TEXTE = [...COMBINATIONS.map((c) => ({ label: c.label, points: c.points })), { label: JOKER, points: null }];
const COUPES_GRILLE = [4, 5, 4];

function lignesCombinaisons(hand, used, adversaire) {
  const retenue = hand.status === "termine" ? hand.category : null;
  const cases = GRILLE_TEXTE.map((c) => {
    const texte = `${COURTS[c.label] ?? c.label}${c.points == null ? "" : ` ${c.points}`}`;
    const marque = adversaire?.used?.includes(c.label) ? "🟠 " : "";
    if (c.label === retenue) return `${marque}**${texte}**`;
    return `${marque}${(used ?? []).includes(c.label) ? `~~${texte}~~` : texte}`;
  });
  const lignes = [];
  let debut = 0;
  for (const n of COUPES_GRILLE) {
    lignes.push(cases.slice(debut, debut + n).join(" · "));
    debut += n;
  }
  const legende = adversaire ? ` (🟠 déjà faite par ${adversaire.username || "l'adversaire"})` : "";
  return [`**Combinaisons**${legende}`, ...lignes];
}

// Vue de main en emojis de dés (desGobelet.js) à la place de l'image (rendu
// resvg, CPU Vercel) : les 5 dés seuls dans `content` (taille géante), puis
// statut, score et grille dans l'embed. Dés gardés visibles sur les seuls
// boutons, comme avec l'image. Repli sur l'image tant que les emojis ne
// sont pas uploadés. À étaler dans le PATCH : { content, embeds }.
async function buildHandMessage(state, hand, used, opponents, discordId, scores = null) {
  if (!emojisDesGobeletDisponibles()) {
    return { content: "", embeds: [await buildHandEmbed(state, hand, used, opponents, discordId, scores)] };
  }
  return {
    content: formatDesGobelet(hand.dice),
    embeds: [
      {
        title: `🎲 Ta main (Manche ${state.manche})`,
        description: [
          buildHandStatusMessage(hand, state.manche),
          await scoreLine(state, discordId, scores),
          "",
          ...lignesCombinaisons(hand, used, opponents?.[0]),
        ].join("\n"),
        color: GOBELETDUEL_COLOR,
      },
    ],
  };
}

function relancerLabel(kept) {
  const count = kept.filter((k) => !k).length;
  return count === 0
    ? "Passer au tirage suivant"
    : `Relancer (${count} dé${count > 1 ? "s" : ""})`;
}

// Bouton de dé : 🔒 gardé / 🎲 relancé, la valeur en libellé.
function buildDieEmoji(kept) {
  return { name: kept ? "🔒" : "🎲" };
}

// Le bouton Valider n'apparaît que si les dés COURANTS forment déjà une
// combinaison pas encore réalisée, dès le 1ᵉʳ tirage — même règle que le
// jeu spécial (_handlers/gobelet.js). Le libellé ne nomme volontairement
// pas la combinaison : à chacun de la repérer.
// Main terminée : « Manche suivante » reste grisé jusqu'à la résolution de
// la manche (activé ensuite par activateNextButtons), pour enchaîner depuis
// l'éphémère sans remonter jusqu'au message public. Rien après la dernière
// manche.
function buildNextComponents(gid, manche, totalManches, ready) {
  if (manche >= totalManches) return [];
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: "Manche suivante",
          emoji: { name: "🎲" },
          custom_id: `gobeletduel_suivante:${manche + 1}:${gid}`,
          disabled: !ready,
        },
      ],
    },
  ];
}

// Main en attente de choix : un select avec chaque combinaison possible
// (Joker compris s'il est libre), la plus payante en premier — même rendu
// que le jeu spécial (dupliqué, voir _handlers/gobelet.js).
function buildChoiceComponents(customId, hand, used) {
  const choices = listChoices(hand.dice, used);
  return [
    {
      type: 1,
      components: [
        {
          type: 3,
          custom_id: customId,
          placeholder: "Choisis ta combinaison",
          options: choices.map((c, i) => ({
            label: `${c.category} (${c.points} pt${c.points > 1 ? "s" : ""})`,
            value: c.category,
            emoji: { name: c.category === JOKER ? "🃏" : "🎯" },
            ...(i === 0 ? { description: "Le plus de points" } : {}),
          })),
        },
      ],
    },
  ];
}

function buildHandComponents(state, hand, kept, used) {
  const manche = state.manche;
  if (hand.status === "choix") {
    return buildChoiceComponents(`gobeletduel_choix:${manche}:${state.gid}`, hand, used);
  }
  if (hand.status !== "en_cours") return buildNextComponents(state.gid, manche, state.totalManches, false);
  const { category } = computeBestCombination(hand.dice, used, {
    allowJoker: false,
  });
  const canValider = category !== NO_COMBINATION;
  const secondRow = [
    {
      type: 2,
      style: 1,
      label: relancerLabel(kept),
      emoji: { name: kept.every(Boolean) ? "➡️" : "🔁" },
      custom_id: `gobeletduel_relancer:${manche}:${state.gid}`,
    },
  ];
  if (canValider) {
    secondRow.push({
      type: 2,
      style: 3,
      label: "Valider",
      emoji: { name: "👍" },
      custom_id: `gobeletduel_valider:${manche}:${state.gid}`,
    });
  }
  return [
    {
      type: 1,
      components: hand.dice.map((value, i) => ({
        type: 2,
        style: kept[i] ? 3 : 2,
        label: String(value),
        emoji: buildDieEmoji(kept[i]),
        custom_id: `gobeletduel_toggle:${manche}:${i}:${state.gid}`,
      })),
    },
    { type: 1, components: secondRow },
  ];
}

// Après une relance qui peut terminer une main (3ᵉ tirage atteint) : vérifie
// si la manche (ou la partie) doit se résoudre, puis rafraîchit le message
// public en place. Seule la fin de partie est repostée (postFinalMessage).
async function refreshPublicMessage(gid, manche = null) {
  const outcome = await checkAndResolveManche(gid, { manche });
  if (outcome.inactive) return outcome;

  if (!outcome.resolved) {
    // Rien à résoudre pour l'instant (ou résolution déjà prise par un autre
    // clic concurrent) : on rafraîchit juste le compteur "en attente de".
    const embed = await buildTableEmbed(outcome.state);
    await patchPublicMessage(outcome.state, {
      embeds: [embed],
      components: buildJoinComponents(outcome.state),
    });
    return outcome;
  }

  if (outcome.final) {
    const embed = await buildFinalEmbed(
      outcome.state,
      outcome.results,
      outcome.ranking,
      outcome.highScore,
    );
    await postFinalMessage(outcome.state, {
      embeds: [embed],
      components: buildFinalComponents(outcome.state),
    });
    return outcome;
  }

  const embed = await buildTableEmbed(outcome.state, {
    previousResults: outcome.results,
  });
  await patchPublicMessage(outcome.state, {
    embeds: [embed],
    components: buildJoinComponents(outcome.state),
  });
  return outcome;
}

// Après une action sur la main : PATCH de l'éphémère du joueur et
// rafraîchissement du message public. Main terminée : la manche est d'abord
// résolue si possible, puis l'éphémère n'est édité qu'UNE fois, avec
// « Manche suivante » déjà dans son état final (deux PATCH rapprochés sur le
// même jeton d'interaction : le second, celui qui activait le bouton, était
// refusé par Discord). Les éphémères des autres joueurs sont activés ensuite.
// `result.scores` : lus avec la main, réutilisés tant qu'elle n'est pas
// terminée (une main terminée peut résoudre la manche et changer les points).
async function afterHandAction(webhookUrl, discordId, result, kept, { refresh = true } = {}) {
  const { state, hand, used, opponents, scores } = result;
  if (hand.status !== "termine") {
    const vue = await buildHandMessage(state, hand, used, opponents, discordId, scores);
    await patchOriginal(webhookUrl, { ...vue, components: buildHandComponents(state, hand, kept, used) });
    if (refresh) await refreshPublicMessage(state.gid, state.manche);
    return;
  }
  await saveHandWebhook(state.gid, state.manche, discordId, webhookUrl);
  const outcome = await refreshPublicMessage(state.gid, state.manche);
  // Résolution prise par un clic concurrent : la manche est close aussi.
  const ready = !outcome.inactive && (outcome.resolved || Boolean(outcome.alreadyResolving));
  // Fin de partie : le récap est posté en public, les éphémères de main ne
  // servent plus. Celui qui résout supprime ceux de tous les joueurs
  // (webhooks de la dernière manche) ; un clic concurrent supprime le sien.
  if (!outcome.inactive && state.manche >= state.totalManches && (outcome.final || outcome.alreadyResolving)) {
    const webhooks = outcome.final ? await readHandWebhooks(state.gid, state.manche) : {};
    await Promise.all([...new Set([webhookUrl, ...Object.values(webhooks)])].map(deleteOriginal));
    return;
  }
  // Après la résolution : le score inclut la manche qui vient de finir.
  const vue = await buildHandMessage(state, hand, used, opponents, discordId);
  await patchOriginal(webhookUrl, {
    ...vue,
    components: buildNextComponents(state.gid, state.manche, state.totalManches, ready),
  });
  if (!outcome.resolved || outcome.final) return;
  const webhooks = await readHandWebhooks(state.gid, state.manche);
  delete webhooks[discordId];
  await activateNextButtons(state, Object.values(webhooks));
}

// PATCH des seuls composants : l'embed de la main reste affiché.
async function activateNextButtons(state, webhookUrls) {
  const components = buildNextComponents(state.gid, state.manche, state.totalManches, true);
  await Promise.all(webhookUrls.map((url) => patchOriginal(url, { components })));
}

const MESSAGE_INACTIVE = `⏰ Aucune partie en cours (abandonnée après ${DELAI_INACTIVITE} sans action). Relance \`/gobelet\` !`;

export async function handleJouer(webhookUrl, gid, discordId, username) {
  try {
    const result = await joinAndDeal(gid, discordId, username);
    // Clic simultané d'un même joueur : le clic en cours repeint le message.
    if (result.busy) return;

    if (result.inactive) {
      await patchOriginal(webhookUrl, { content: MESSAGE_INACTIVE, embeds: [], components: [] });
      return;
    }
    if (result.notYours) {
      await patchOriginal(webhookUrl, {
        content: "Cette partie solo n'est pas la tienne : lance la tienne avec `/gobelet` !",
        embeds: [],
        components: [],
      });
      return;
    }
    if (result.rosterLocked) {
      await patchOriginal(webhookUrl, {
        content:
          "Cette partie a déjà commencé (ou les sièges sont tous pris), tu ne peux pas rejoindre.",
        embeds: [],
        components: [],
      });
      return;
    }

    // Main déjà en cours : rien à rafraîchir côté public.
    await afterHandAction(webhookUrl, discordId, result, result.kept, {
      refresh: result.isNew || result.hand.status !== "en_cours",
    });
  } catch (err) {
    console.error("[GobeletDuel] Échec Jouer:", err.message);
  }
}

// `manche` : celle du bouton cliqué. Bouton d'une vue périmée (manche
// passée, ou vue en double après « Reprendre ma partie ») : rien n'est joué,
// la vue affiche la main de la manche en cours, comme « Reprendre ma partie ».
export async function handleToggle(webhookUrl, gid, discordId, index, { manche, username } = {}) {
  try {
    const result = await toggleKept(gid, discordId, Number(index), manche);

    if (result.inactive) {
      await patchOriginal(webhookUrl, { content: MESSAGE_INACTIVE, embeds: [], components: [] });
      return;
    }
    if (result.noHand) {
      await handleJouer(webhookUrl, gid, discordId, username);
      return;
    }
    if (result.alreadyDone) {
      await patchOriginal(webhookUrl, {
        ...(await buildHandMessage(result.state, result.hand, result.used, result.opponents, discordId, result.scores)),
        components: result.hand.status === "choix" ? buildHandComponents(result.state, result.hand, NO_KEPT, result.used) : [],
      });
      return;
    }

    // Composants seuls : l'embed (et son image) ne bouge pas
    await patchOriginal(webhookUrl, {
      components: buildHandComponents(result.state, result.hand, result.kept, result.used),
    });
  } catch (err) {
    console.error("[GobeletDuel] Échec sélection de dé:", err.message);
  }
}

export async function handleRelancer(webhookUrl, gid, discordId, { manche, username } = {}) {
  try {
    const result = await relance(gid, discordId, manche);
    // Clic simultané d'un même joueur : le clic en cours repeint le message.
    if (result.busy) return;

    if (result.inactive) {
      await patchOriginal(webhookUrl, { content: MESSAGE_INACTIVE, embeds: [], components: [] });
      return;
    }
    if (result.noHand) {
      await handleJouer(webhookUrl, gid, discordId, username);
      return;
    }
    if (result.alreadyDone) {
      await patchOriginal(webhookUrl, {
        ...(await buildHandMessage(result.state, result.hand, result.used, result.opponents, discordId, result.scores)),
        components: result.hand.status === "choix" ? buildHandComponents(result.state, result.hand, NO_KEPT, result.used) : [],
      });
      return;
    }

    await afterHandAction(webhookUrl, discordId, result, result.kept);
  } catch (err) {
    console.error("[GobeletDuel] Échec Relancer:", err.message);
  }
}

export async function handleValider(webhookUrl, gid, discordId, { manche, username } = {}) {
  try {
    const result = await valider(gid, discordId, manche);
    // Clic simultané d'un même joueur : le clic en cours repeint le message.
    if (result.busy) return;

    if (result.inactive) {
      await patchOriginal(webhookUrl, { content: MESSAGE_INACTIVE, embeds: [], components: [] });
      return;
    }
    if (result.noHand) {
      await handleJouer(webhookUrl, gid, discordId, username);
      return;
    }
    if (result.alreadyDone) {
      await patchOriginal(webhookUrl, {
        ...(await buildHandMessage(result.state, result.hand, result.used, result.opponents, discordId, result.scores)),
        components: result.hand.status === "choix" ? buildHandComponents(result.state, result.hand, NO_KEPT, result.used) : [],
      });
      return;
    }

    if (result.notEligible) {
      // Garde-fou : le bouton ne devrait normalement pas être cliquable
      // dans ce cas (voir buildHandComponents) — on repeint juste l'état réel.
      await patchOriginal(webhookUrl, {
        ...(await buildHandMessage(result.state, result.hand, result.used, result.opponents, discordId, result.scores)),
        components: buildHandComponents(result.state, result.hand, result.kept, result.used),
      });
      return;
    }

    await afterHandAction(webhookUrl, discordId, result, result.kept);
  } catch (err) {
    console.error("[GobeletDuel] Échec Valider:", err.message);
  }
}

// Select de fin de main : fige la combinaison choisie par le joueur.
export async function handleChoisir(webhookUrl, gid, discordId, category, { manche, username } = {}) {
  try {
    const result = await choisir(gid, discordId, category, manche);
    // Clic simultané d'un même joueur : le clic en cours repeint le message.
    if (result.busy) return;

    if (result.inactive) {
      await patchOriginal(webhookUrl, { content: MESSAGE_INACTIVE, embeds: [], components: [] });
      return;
    }
    if (result.noHand) {
      await handleJouer(webhookUrl, gid, discordId, username);
      return;
    }

    if (result.alreadyDone) {
      await patchOriginal(webhookUrl, {
        ...(await buildHandMessage(result.state, result.hand, result.used, result.opponents, discordId, result.scores)),
        components: buildHandComponents(result.state, result.hand, NO_KEPT, result.used),
      });
      return;
    }

    await afterHandAction(webhookUrl, discordId, result, NO_KEPT);
  } catch (err) {
    console.error("[GobeletDuel] Échec choix de combinaison:", err.message);
  }
}

// ── Bouton [📖 Règles] — éphémère, statique ────────────────────────

function buildReglesEmbed() {
  return {
    title: "📖 Règles du Jeu du Gobelet Duel",
    description: [
      "En solo (défi de score) ou à 2 joueurs, sur plusieurs manches.",
      "",
      "**Inscription :** clique sur **Jouer** pour rejoindre. Dès que tous les sièges sont pris, les inscriptions sont définitivement closes. En solo, seul celui qui a lancé la partie peut jouer.",
      "",
      "**Déroulement (1 main par manche) :**",
      "🎲 **Jouer** (puis **Reprendre ma partie**) : lance tes 5 dés.",
      "🔒 **Clique sur un dé** pour le conserver (ou le relâcher) avant la relance.",
      "🔁 **Relancer** : relance tous les dés non conservés. Possible 2 fois, donc 3 tirages au total.",
      "👍 **Valider** : dès que tes dés forment une combinaison encore libre (hors Joker), arrête tes relances immédiatement.",
      "🎯 **Choix de la combinaison** : si tes dés en forment plusieurs encore libres (Joker compris), choisis celle à retenir dans la liste, par exemple pour garder la plus payante pour une autre manche.",
      "",
      "**Une combinaison différente à chaque manche :** chaque combinaison ne rapporte des points qu'une seule fois par partie. Les combinaisons déjà réalisées ne sont plus proposées ; s'il n'en reste aucune dans tes dés : 0 pt. Ta main affiche aussi celles déjà réalisées par tes adversaires.",
      "",
      "**Barème :**",
      ...formatBaremeLines(),
      "",
      `Une manche se termine dès que toutes les places sont prises et que chaque joueur a fini sa main (combinaison choisie). Le classement cumulé à la fin de la dernière manche désigne le(s) vainqueur(s) de la partie. Sans action pendant ${DELAI_INACTIVITE}, la partie est abandonnée.`,
    ].join("\n"),
    color: GOBELETDUEL_COLOR,
  };
}

export async function handleRegles(webhookUrl) {
  try {
    await patchOriginal(webhookUrl, {
      embeds: [buildReglesEmbed()],
      components: [],
    });
  } catch (err) {
    console.error("[GobeletDuel] Échec Règles:", err.message);
  }
}
