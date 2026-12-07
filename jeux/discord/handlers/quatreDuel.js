// ============================================================
// quatreDuel.js (handler) — Quatre à la suite (`/quatre`), deux modes :
// - contre Kévina, le bot (`/quatre adversaire:bot`) : plateau public
//   dans le salon (suivi par tous) et vue éphémère du joueur (plateau et
//   boutons), édités en place à chaque coup ; Kévina joue aussitôt après
//   le joueur ; résultat publié dans un nouveau message en fin de partie ;
// - 1v1 (`/quatre adversaire:1v1`) : message public dans le salon (bouton
//   Jouer dans le lobby seulement : rejoindre ; plateau visible de tous) et
//   une vue éphémère par joueur, rééditée après chaque coup adverse (webhook
//   mémorisé, valable 15 min, renouvelé à chaque coup du joueur). Une seule partie à la
//   fois, comme Bang!.
// Réservé au rôle MINI-JEUX pour lancer (rejoindre un 1v1 ne l'exige pas).
//
// Plateau en images (quatreImage.js) : bandeau du pion à jouer au-dessus
// de la colonne visée, puis grille. ◀️ ▶️ déplacent le pion (seul le
// bandeau change), ⬇️ le lâche dans la colonne.
//
// custom_id : quatreduel_poser:<colonne>:<coup> (contre Kévina),
// quatreduel_poser:<colonne>:<coup>:pvp (1v1), quatreduel_gauche:<colonne>:<coup>[:pvp] /
// quatreduel_droite:<colonne>:<coup>[:pvp] (pion déplacé vers cette colonne) ;
// <coup> = d.coups à l'affichage : un clic sur une vue dépassée, double clic
// compris, est refusé (sans <coup>, ancien bouton accepté),
// quatreduel_ouvrir (bouton Jouer du message public), quatreduel_regles,
// quatreduel_abandon[:pvp] (🏳️, demande confirmation),
// quatreduel_abandon_ok[:pvp] / quatreduel_abandon_non[:pvp].
//
// Service : jeux/services/quatreDuel.js (Redis),
// règles : jeux/services/quatreRules.js, images : jeux/services/quatreImage.js.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import {
  agirDuel,
  agirPvp,
  enregistrerMessagePvp,
  loadDuelConfig,
  nouveauDuel,
  ouvrirPvp,
  readDuel,
  readPvp,
  rejoindrePvp,
  siegeDe,
} from "../../services/quatreDuel.js";
import { HAUTEUR, NB_COLONNES, adversaire, choixKevina, poser } from "../../services/quatreRules.js";
import { encodeGrille } from "../../services/quatreImage.js";
import {
  getRoleIdByName,
  MINI_JEUX_ROLE_NAME,
} from "@clash/commun/discordRoles.js";
import { URL_JEUX } from "../../services/urlJeux.js";
import { boutonRejouer } from "../rejouerDuel.js";

const QUATRE_COLOR = 0x2f6fd6;
// ④ n'est pas un emoji Discord : symbole de titre seulement
const TITRE = "④ Quatre à la suite";
// Jeton d'interaction Discord valable 15 min : marge d'une minute
const WEBHOOK_VALIDITE_MS = 14 * 60_000;

// Images du plateau (routes jeux/server/imageRoutes.js). Suffixe ?v= :
// Discord met en cache une image par URL EXACTE, à incrémenter quand le
// dessin change.
const QUATRE_IMAGE_VERSION = 3;
// Le pion à jouer part de la colonne centrale à chaque tour
const COLONNE_CENTRALE = Math.floor(NB_COLONNES / 2);
// Contre Kévina : délai avant d'afficher son coup (elle joue en quelques
// millisecondes, un coup instantané paraît mécanique), durée tirée au sort
const REFLEXION_MS = { min: 2000, max: 5000 };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export async function memberHasMiniJeuxRole(body) {
  const roleId = await getRoleIdByName(MINI_JEUX_ROLE_NAME);
  if (!roleId) return false;
  const roles = body.member?.roles;
  return Array.isArray(roles) && roles.includes(roleId);
}

export function extractMember(body) {
  const discordId = body.member?.user?.id;
  const username =
    body.member?.nick ||
    body.member?.user?.global_name ||
    body.member?.user?.username ||
    "Inconnu";
  return { discordId, username };
}

// Messages en Components V2 (conteneur à liseré coloré, comme un embed) :
// plusieurs images empilées possibles (bandeau du pion, grille). Les vues
// sont écrites comme des embeds, converties ici à l'envoi : titre en `###`
// et description, puis `images` (une galerie par image, dans l'ordre),
// texte `apres` les images, enfin boutons dans le conteneur. `content`
// seul : texte nu.
const IS_COMPONENTS_V2 = 1 << 15;
const EPHEMERE = 1 << 6;
// Limite Discord : 4 000 caractères de texte pour tout le message
const TEXTE_MAX = 4000;

export function versV2({ content = null, embeds = [], components = [], ...reste }) {
  const blocs = [];
  if (content) blocs.push({ type: 10, content });
  const [embed] = embeds;
  if (embed) {
    const texte = [embed.title ? `### ${embed.title}` : null, embed.description].filter(Boolean).join("\n");
    const images = (embed.images ?? []).map((url) => ({ type: 12, items: [{ media: { url } }] }));
    const apres = embed.apres ? [{ type: 10, content: embed.apres.slice(0, TEXTE_MAX - texte.length) }] : [];
    blocs.push({
      type: 17,
      accent_color: embed.color ?? QUATRE_COLOR,
      components: [{ type: 10, content: texte.slice(0, TEXTE_MAX) }, ...images, ...apres, ...components],
    });
  } else blocs.push(...components);
  return { ...reste, flags: IS_COMPONENTS_V2, components: blocs };
}

// Message visé : la réponse de l'interaction (`@original`), ou un followup
// si l'URL mémorisée désigne déjà un message (`…/messages/<id>`).
const urlMessage = (webhookUrl) => (webhookUrl.includes("/messages/") ? webhookUrl : `${webhookUrl}/messages/@original`);

async function patchOriginal(webhookUrl, payload) {
  if (!webhookUrl) return;
  try {
    const res = await fetchDiscord(urlMessage(webhookUrl), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(versV2(payload)),
    });
    // Refus de Discord (vue invalide, jeton expiré) : sinon le clic reste sans effet visible
    if (!res.ok) console.error(`[Quatre] PATCH refusé (${res.status}) :`, (await res.text()).slice(0, 300));
  } catch (err) {
    console.error("[Quatre] Échec PATCH:", err.message);
  }
}

// Supprime la réponse éphémère de l'interaction. Vrai si c'est fait.
async function supprimerOriginal(webhookUrl) {
  if (!webhookUrl) return false;
  try {
    const res = await fetchDiscord(urlMessage(webhookUrl), { method: "DELETE" });
    return res.ok;
  } catch (err) {
    console.error("[Quatre] Échec DELETE:", err.message);
    return false;
  }
}

// Nouveau message éphémère de l'interaction (followup), posté après les
// messages déjà présents. Renvoie l'URL du followup (à mémoriser pour
// l'éditer), null en cas d'échec.
async function envoyerEphemere(webhookUrl, payload) {
  if (!webhookUrl) return null;
  try {
    const v2 = versV2(payload);
    const res = await fetchDiscord(`${webhookUrl}?wait=true`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...v2, flags: v2.flags | EPHEMERE }),
    });
    if (!res.ok) {
      console.error(`[Quatre] Followup refusé (${res.status}) :`, (await res.text()).slice(0, 300));
      return null;
    }
    const { id } = await res.json();
    return id ? `${webhookUrl}/messages/${id}` : null;
  } catch (err) {
    console.error("[Quatre] Échec followup:", err.message);
    return null;
  }
}

// Message public (jeton du bot) : création, édition, suppression.
async function messageSalon(method, channelId, messageId, payload) {
  const token = process.env.DISCORD_TOKEN;
  if (!token || !channelId) return null;
  const url = `https://discord.com/api/v10/channels/${channelId}/messages${messageId ? `/${messageId}` : ""}`;
  try {
    const res = await fetchDiscord(url, {
      method,
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
      // Jamais de ping dans ce jeu, même si une mention se glissait
      ...(payload
        ? { body: JSON.stringify({ allowed_mentions: { parse: [] }, ...versV2(payload) }) }
        : {}),
    });
    if (!res.ok && res.status !== 404) {
      console.warn(`[Quatre] Échec ${method} du message public (${res.status}).`);
      return null;
    }
    return method === "POST" ? await res.json() : {};
  } catch (err) {
    console.warn(`[Quatre] Erreur réseau (${method} message public):`, err.message);
    return null;
  }
}

// ── Mise en forme ────────────────────────────────────────────────────

function plural(n, mot) {
  return `${n} ${mot}${n > 1 ? "s" : ""}`;
}

// Désignation de l'adversaire dans les textes : Kévina (le bot) ou un joueur.
const BOT = { Sujet: "Kévina" };

function nomsJoueur(pseudo) {
  return { Sujet: pseudo };
}

// Adversaire du siège `moi` dans une partie 1v1.
function nomsAdv(partie, moi) {
  return nomsJoueur(partie.noms[partie.sieges[adversaire(moi)]] ?? "?");
}

// Image de la grille vue par le siège `moi` (ses pions en bleu). `noms` :
// { moi, adv } libellés des deux camps, en légende sous la grille.
export function urlGrille(d, moi, noms) {
  return `${URL_JEUX}/api/quatre/grille?d=${encodeGrille(d, moi, noms)}&v=${QUATRE_IMAGE_VERSION}`;
}

// Bandeau du pion à jouer au-dessus de la colonne `colonne` (7 images fixes)
export const urlBandeau = (colonne) => `${URL_JEUX}/api/quatre/bandeau?c=${colonne}&v=${QUATRE_IMAGE_VERSION}`;

// Grille neutre (messages publics) : premier joueur en bleu.
const grillePublique = (d, nomJoueur, nomBot) => urlGrille(d, "joueur", { moi: nomJoueur, adv: nomBot });

// Colonne non pleine la plus proche de `depart` dans le sens `sens` (±1),
// en faisant le tour de la grille ; `depart` lui-même en premier si
// `inclus`. null si la grille est pleine.
export function colonneLibre(d, depart, sens = 1, { inclus = true } = {}) {
  for (let k = inclus ? 0 : 1; k <= NB_COLONNES; k++) {
    const c = (((depart + sens * k) % NB_COLONNES) + NB_COLONNES) % NB_COLONNES;
    if (d.colonnes[c].length < HAUTEUR) return c;
  }
  return null;
}

// Colonne du pion à jouer : la demandée (centrale par défaut), ou la
// suivante non pleine vers la droite.
export const colonneCurseur = (d, curseur = null) =>
  colonneLibre(d, Number.isInteger(curseur) ? curseur : COLONNE_CENTRALE, 1);

// Discord ne règle pas la largeur d'un bouton (celle de son libellé) :
// flèches élargies par des caractères vides (U+3164, rendu comme un blanc
// pleine chasse) de part et d'autre de l'emoji, pour viser sans erreur
// sur mobile. Une seule rangée de 4 boutons (~270 px utiles sur mobile) :
// à baisser si le dernier bouton passe à la ligne.
const VIDE = "\u3164";
const BLANCS_FLECHE = 1;
const flecheLarge = (emoji) => `${VIDE.repeat(BLANCS_FLECHE)}${emoji}${VIDE.repeat(BLANCS_FLECHE)}`;

// Une rangée : ◀️ (large) · ⬇️ N · ▶️ (large) puis `suite` (🏳️). Flèches
// vers la colonne libre voisine (colonnes pleines sautées, tour de la
// grille), grisées s'il ne reste qu'une colonne libre. `ids` :
// { gauche(c), droite(c), poser(c) } → custom_id.
export function boutonsCurseur(d, curseur, ids, suite = []) {
  const gauche = colonneLibre(d, curseur, -1, { inclus: false });
  const droite = colonneLibre(d, curseur, 1, { inclus: false });
  const seule = gauche === curseur;
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 2, label: flecheLarge("◀️"), custom_id: ids.gauche(gauche), disabled: seule },
        { type: 2, style: 1, label: String(curseur + 1), emoji: { name: "⬇️" }, custom_id: ids.poser(curseur) },
        { type: 2, style: 2, label: flecheLarge("▶️"), custom_id: ids.droite(droite), disabled: seule },
        ...suite,
      ],
    },
  ];
}

// Récit d'un coup : « Tu joues en colonne 4. »
function monCoup(coup) {
  return `Tu joues en colonne ${coup.colonne + 1}.`;
}

function coupAdverse(coup, A) {
  return `${A.Sujet} joue en colonne ${coup.colonne + 1}.`;
}

const ERREURS = {
  termine: "La partie est terminée.",
  pasTonTour: "Ce n'est pas ton tour.",
  pleine: "Cette colonne est pleine.",
  perime: "Le plateau a changé depuis : rejoue sur celui-ci.",
  pasJoueur: "Tu ne joues pas dans ce duel.",
  lobby: "En attente d'un adversaire.",
};

const avertissement = (code) => `⚠️ ${ERREURS[code] || "Action impossible."}`;

// ── Vues ─────────────────────────────────────────────────────────────

const BOUTON_REGLES = {
  type: 2,
  style: 2,
  label: "Règles",
  emoji: { name: "📖" },
  custom_id: "quatreduel_regles",
};

const boutonsFin = () => [{ type: 1, components: [BOUTON_REGLES] }];
// Récapitulatif de fin de partie : 🔁 Rejouer (même duel, même adversaire) et Règles
const boutonsRejouer = (pvp) => [{ type: 1, components: [boutonRejouer("quatreduel", { adversaire: pvp ? "1v1" : "bot" }), BOUTON_REGLES] }];

// 🏳️ : abandon, après confirmation (défaite, la série est perdue)
const boutonAbandon = (sfx) => ({ type: 2, style: 2, emoji: { name: "🏳️" }, custom_id: `quatreduel_abandon${sfx}` });

function boutonsConfirmation(sfx) {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 4, label: "Abandonner", emoji: { name: "🏳️" }, custom_id: `quatreduel_abandon_ok${sfx}` },
        { type: 2, style: 2, label: "Annuler", custom_id: `quatreduel_abandon_non${sfx}` },
      ],
    },
  ];
}

function titreFin(d, moi, A, raison) {
  if (d.gagnant === "nul") return "🤝 Match nul";
  if (d.abandon) return d.gagnant === moi ? `🏆 Victoire ! ${A.Sujet} abandonne.` : "🏳️ Tu abandonnes.";
  if (raison === "delai") {
    return d.gagnant === moi ? `🏆 Victoire ! ${A.Sujet} n'a pas joué à temps.` : "💀 Défaite… tu n'as pas joué à temps.";
  }
  return d.gagnant === moi ? "🏆 Victoire !" : "💀 Défaite…";
}

// Vue de fin : une phrase seulement, le plateau final est déjà dans le
// message public posté au même moment.
function vueFin(d, { moi, A, raison }) {
  const fin = d.abandon
    ? d.gagnant === moi
      ? `${A.Sujet} abandonne.`
      : "Tu abandonnes."
    : raison === "delai"
      ? d.gagnant === moi
        ? `${A.Sujet} n'a pas joué à temps.`
        : "Tu n'as pas joué à temps."
      : d.gagnant === "nul"
        ? "La grille est pleine."
        : d.gagnant === moi
          ? "Tu alignes 4 pions."
          : `${A.Sujet} aligne 4 pions.`;
  const issue =
    d.gagnant === "nul"
      ? "c'est un match nul."
      : d.gagnant === moi
        ? "c'est une victoire pour toi !"
        : "c'est une défaite pour toi…";
  return {
    embeds: [
      {
        title: `${TITRE} · ${titreFin(d, moi, A, raison)}`,
        description: `${fin} La partie est terminée, et ${issue}`,
        color: QUATRE_COLOR,
      },
    ],
    // Pas de bouton Règles : celui du message public posté au même moment suffit
    components: [],
  };
}

// Vue d'un joueur : résultat de la dernière action (`texte`), bandeau du
// pion à jouer et grille, ◀️ ⬇️ ▶️ 🏳️ (à son tour), attente (1v1) ou fin.
// `ctx` : { moi (siège du moteur), A (adversaire), pvp, limite (texte), raison,
// confirmerAbandon (question à la place des boutons de jeu), curseur
// (colonne du pion à jouer, centrale par défaut) }
function buildVue(
  d,
  {
    texte = null,
    moi = "joueur",
    A = BOT,
    pvp = false,
    limite = null,
    raison = null,
    confirmerAbandon = false,
    curseur = null,
  } = {},
) {
  if (d.termine) return vueFin(d, { moi, A, raison });
  const monTour = d.actif === moi;
  const sfx = pvp ? ":pvp" : "";
  const lignes = confirmerAbandon ? ["🏳️ **Abandonner la partie ?** Ce sera une défaite."] : texte ? [texte] : [];
  const titre = `${TITRE} · ${pvp ? (monTour ? "À toi !" : `contre ${A.Sujet}`) : "contre Kévina"}`;
  const colonne = monTour && !confirmerAbandon ? colonneCurseur(d, curseur) : null;
  const grille = urlGrille(d, moi, { moi: "Toi", adv: A.Sujet });
  const embed = {
    title: titre,
    description: lignes.join("\n"),
    images: colonne === null ? [grille] : [urlBandeau(colonne), grille],
    apres: monTour
      ? limite
        ? `⏰ Limite : ${limite}.`
        : null
      : `⏳ Au tour de ${A.Sujet}${limite ? ` (${limite})` : ""}.`,
    color: QUATRE_COLOR,
  };
  if (confirmerAbandon) return { embeds: [embed], components: boutonsConfirmation(sfx) };
  // Contre Kévina, ce n'est jamais son tour qu'en pleine réflexion : pas d'abandon
  // Bouton Règles : sur le message public seulement (jamais en double)
  if (!monTour) return { embeds: [embed], components: pvp ? [{ type: 1, components: [boutonAbandon(sfx)] }] : [] };
  // Numéro du coup affiché : un clic sur une vue dépassée est refusé
  const ids = {
    gauche: (c) => `quatreduel_gauche:${c}:${d.coups}${sfx}`,
    droite: (c) => `quatreduel_droite:${c}:${d.coups}${sfx}`,
    poser: (c) => `quatreduel_poser:${c}:${d.coups}${sfx}`,
  };
  return { embeds: [embed], components: boutonsCurseur(d, colonne, ids, [boutonAbandon(sfx)]) };
}

function buildReglesEmbed(config) {
  return {
    title: "📖 Règles de Quatre à la suite",
    description: [
      "Une grille de 7 colonnes sur 6 rangées. Tes pions sont bleus, ceux de ton adversaire rouges.",
      "",
      "**⬇️ À ton tour** : place ton pion au-dessus d'une colonne avec ◀️ ▶️, puis lâche-le avec ⬇️ : il tombe tout en bas.",
      "**🏆 Victoire** : le premier qui aligne 4 pions (horizontale, verticale ou diagonale) gagne.",
      "**🤝 Match nul** : la grille est pleine sans alignement.",
      "**🏳️ Abandon** : défaite immédiate (après confirmation).",
      "",
      `⏰ ${plural(config.delai_tour_minutes, "minute")} par coup, sinon défaite.`,
    ].join("\n"),
    color: QUATRE_COLOR,
  };
}

// ── Coups (communs aux deux modes) ───────────────────────────────────

// Vue cliquée dépassée : `coup` (d.coups à l'affichage) ne correspond plus.
// null pour un ancien bouton sans numéro (accepté).
const vuePerimee = (d, coup) => !d.termine && coup !== null && coup !== d.coups;

function actionPoser(d, moi, colonne, coup = null) {
  if (vuePerimee(d, coup)) return { erreur: "perime" };
  const r = poser(d, moi, colonne);
  if (r.erreur) {
    return { erreur: d.termine ? "termine" : d.actif !== moi ? "pasTonTour" : "pleine" };
  }
  return { texte: monCoup(r) };
}

// ── Contre Kévina ────────────────────────────────────────────────────

export async function handleQuatreRoleRejected(webhookUrl) {
  await patchOriginal(webhookUrl, {
    content: "Tu n'as pas le rôle nécessaire (MINI-JEUX) pour lancer une partie.",
  });
}

// Limite d'un coup en texte fixe (« 2 minutes ») : un horodatage relatif
// <t:…:R> s'afficherait dans la langue du client Discord
const dureeLimite = (config) => plural(config.delai_tour_minutes, "minute");

// Échéance du coup du joueur contre Kévina (secondes)
const echeanceSolo = (d, config) => Math.floor(((d.tourDepuis ?? Date.now()) + config.delai_tour_minutes * 60_000) / 1000);

// Vue du joueur contre Kévina : limite de son coup (à son tour seulement),
// raison de la fin.
const vueSolo = (d, config, opts = {}) =>
  buildVue(d, { ...opts, limite: d.actif === "joueur" ? dureeLimite(config) : null, raison: d.delai ? "delai" : null });

// Plateau public d'une partie contre Kévina, en cours : suivi par le salon,
// le joueur joue depuis sa vue éphémère. Limite du coup rappelée.
function messageSolo(d, pseudo, config) {
  return {
    embeds: [
      {
        title: `${TITRE} · ${pseudo} contre Kévina`,
        description: d.actif === "bot" ? "⏳ Kévina réfléchit…" : `Au tour de **${pseudo}** (${dureeLimite(config)}).`,
        images: [grillePublique(d, pseudo, "Kévina")],
        color: QUATRE_COLOR,
      },
    ],
    components: boutonsFin(),
  };
}

// Édite le plateau public (partie lancée avant ce message : rien).
async function majSalonSolo(d, pseudo, config) {
  if (d.salon) await messageSalon("PATCH", d.salon.channelId, d.salon.messageId, messageSolo(d, pseudo ?? "?", config));
}

// Lance une nouvelle partie (remplace une éventuelle partie en cours) :
// plateau public dans le salon, puis vue éphémère du joueur EN DESSOUS. La
// réponse différée, créée dès la commande (au-dessus du plateau), est
// supprimée et la vue renvoyée en followup ; les clics éditent ensuite ce
// followup (message du bouton). Repli : vue dans la réponse différée.
export async function handleQuatreCommand(webhookUrl, body) {
  try {
    const { discordId, username } = extractMember(body);
    const { duel, ancien } = await nouveauDuel(discordId);
    // Partie remplacée : son plateau public, figé, est retiré du salon
    if (ancien?.salon && !ancien.termine) await messageSalon("DELETE", ancien.salon.channelId, ancien.salon.messageId);
    const config = await loadDuelConfig();
    const message = await messageSalon("POST", body.channel_id, null, messageSolo(duel, username, config));
    // Échec du POST : partie jouable quand même, résultat publié à la fin
    const enregistre = message?.id
      ? await agirDuel(discordId, (d) => {
          d.salon = { channelId: body.channel_id, messageId: message.id };
        })
      : null;
    const vue = vueSolo(enregistre?.duel ?? duel, config, { texte: "Nouvelle partie contre Kévina ! Tu commences." });
    const followup = enregistre && (await supprimerOriginal(webhookUrl)) ? await envoyerEphemere(webhookUrl, vue) : null;
    if (!followup) await patchOriginal(webhookUrl, vue);
    // Premier coup jamais joué : partie close au délai
    await surveillerDelaiSolo(followup ?? webhookUrl, discordId, duel, config, { channelId: body.channel_id, pseudo: username });
  } catch (err) {
    console.error("[Quatre] Échec lancement:", err.message);
  }
}

// ── Séries de victoires (messages de fin) ────────────────────────────

// Série cassée signalée à partir de 2 victoires (« 💔 Fin de la série… »)
const SERIE_CASSEE_MIN = 2;
const victoires = (n) => (n > 1 ? `${n} victoires d'affilée` : `${n} victoire`);
const deNom = (pseudo) => (/^[aeiouyhàâéèêëîïôûAEIOUYHÀÂÉÈÊËÎÏÔÛ]/.test(pseudo) ? `d'${pseudo}` : `de ${pseudo}`);

// « 🔥 Série de X : 4 victoires d'affilée · Record : Y (7) », puis
// « 💔 Fin de la série de Z (5) ». `gagnant` : { nom, serie } ou null,
// `perdant` : { nom, avant } ou null, `libelleSerie(nom)`.
function lignesSeries({ gagnant, perdant, record, libelleSerie, libelleRecord }) {
  const rec = record ? `${libelleRecord} : ${record.username ?? "?"} (${record.serie})` : null;
  const lignes = [];
  if (gagnant) lignes.push([`🔥 ${libelleSerie(gagnant.nom)} : ${victoires(gagnant.serie)}`, rec].filter(Boolean).join(" · "));
  else if (rec) lignes.push(rec);
  if (perdant && perdant.avant >= SERIE_CASSEE_MIN) lignes.push(`💔 Fin de la série ${deNom(perdant.nom)} (${perdant.avant})`);
  return lignes;
}

// Fin d'une partie contre Kévina : message public (non éphémère) dans le
// salon, plateau final et série compris. Pseudo en clair, jamais de mention.
function messageFinalSolo(d, pseudo) {
  const s = d.series;
  const series = s
    ? lignesSeries({
        // Match nul : série intacte, rappelée si elle est en cours
        gagnant: d.gagnant !== "bot" && s.serie > 0 ? { nom: pseudo, serie: s.serie } : null,
        perdant: d.gagnant === "bot" ? { nom: pseudo, avant: s.avant } : null,
        record: s.record,
        libelleSerie: () => "Série",
        libelleRecord: "Record",
      })
    : [];
  const resultat = d.abandon
    ? `🏳️ ${pseudo} abandonne face à Kévina.`
    : d.delai
      ? `⏰ ${pseudo} n'a pas joué à temps : Kévina gagne.`
      : d.gagnant === "nul"
      ? `🤝 Match nul entre ${pseudo} et Kévina, la grille est pleine.`
      : d.gagnant === "joueur"
        ? `🏆 ${pseudo} aligne 4 pions et bat Kévina !`
        : `🤖 Kévina aligne 4 pions et bat ${pseudo}.`;
  return {
    embeds: [
      {
        title: `${TITRE} · ${pseudo} contre Kévina`,
        description: resultat,
        images: [grillePublique(d, pseudo, "Kévina")],
        apres: series.length ? series.join("\n") : null,
        color: QUATRE_COLOR,
      },
    ],
    components: boutonsRejouer(false),
  };
}

async function executerSolo(webhookUrl, discordId, colonne, coup, { channelId, pseudo } = {}) {
  const config = await loadDuelConfig();
  // Réflexion de Kévina tirée d'avance : le chrono du joueur repart après
  const reflexion = REFLEXION_MS.min + Math.random() * (REFLEXION_MS.max - REFLEXION_MS.min);
  const { duel, resultat } = await agirDuel(discordId, (d) => {
    const r = actionPoser(d, "joueur", colonne, coup);
    if (r.erreur) return r;
    const lignes = [r.texte];
    // Plateau après le coup du joueur, affiché pendant la réflexion de Kévina
    let avantKevina = null;
    // Kévina joue dans la foulée (sous le même verrou)
    if (!d.termine && d.actif === "bot") {
      avantKevina = structuredClone(d);
      poser(d, "bot", choixKevina(d, "bot", {
        profondeur: config.profondeur_kevina,
        marge: config.marge_kevina,
        ouverture: config.ouverture_kevina,
      }));
      lignes.push(coupAdverse(d.dernier, BOT));
    }
    return {
      texte: lignes.join("\n"),
      vientDeFinir: d.termine,
      avantKevina,
      texteJoueur: r.texte,
      coup: true,
      decalageMs: avantKevina ? reflexion : 0,
    };
  }, { nom: pseudo });
  if (!duel) {
    await patchOriginal(webhookUrl, AUCUNE_PARTIE_SOLO);
    return;
  }
  if (resultat.avantKevina) {
    // Coup du joueur affiché d'abord, celui de Kévina après sa réflexion
    await Promise.all([
      patchOriginal(webhookUrl, vueSolo(resultat.avantKevina, config, { texte: resultat.texteJoueur })),
      majSalonSolo(resultat.avantKevina, pseudo, config),
    ]);
    await pause(reflexion);
  }
  if ((resultat.vientDeFinir || resultat.delai) && (await publierFinSolo(webhookUrl, channelId, duel, pseudo))) return;
  await Promise.all([
    patchOriginal(webhookUrl, vueSolo(duel, config, { texte: resultat.erreur ? avertissement(resultat.erreur) : resultat.texte })),
    // Fin (repli) : plateau public déjà remplacé par le récapitulatif
    ...(resultat.erreur || duel.termine ? [] : [majSalonSolo(duel, pseudo, config)]),
  ]);
  if (resultat.coup) await surveillerDelaiSolo(webhookUrl, discordId, duel, config, { channelId, pseudo });
}

// Fin au délai sans attendre un clic : l'invocation attend l'échéance puis
// clôt la partie si le joueur n'a pas joué (comme surveillerDelai() en 1v1).
async function surveillerDelaiSolo(webhookUrl, discordId, d, config, { channelId, pseudo }) {
  if (d.termine) return;
  await pause(Math.max(0, echeanceSolo(d, config) * 1000 - Date.now()) + 1000);
  const { duel, resultat } = await agirDuel(discordId, () => ({}), { nom: pseudo });
  if (duel && resultat.delai && !(await publierFinSolo(webhookUrl, channelId, duel, pseudo))) {
    await patchOriginal(webhookUrl, vueSolo(duel, config));
  }
}

const AUCUNE_PARTIE_SOLO = {
  embeds: [
    {
      description: "⏰ Aucune partie en cours. Relance `/quatre` !",
      color: QUATRE_COLOR,
    },
  ],
  components: [],
};

// Fin contre Kévina : récapitulatif dans un NOUVEAU message (visible en bas
// du salon), plateau public supprimé (repli : édité en récapitulatif), vue
// éphémère supprimée. Faux si le POST ou la suppression de la vue a échoué
// (l'appelant affiche alors la vue de fin).
async function publierFinSolo(webhookUrl, channelId, duel, pseudo) {
  const final = messageFinalSolo(duel, pseudo ?? "?");
  const { salon } = duel;
  const ok = await messageSalon("POST", salon?.channelId ?? channelId, null, final);
  if (salon) {
    if (ok) await messageSalon("DELETE", salon.channelId, salon.messageId);
    else await messageSalon("PATCH", salon.channelId, salon.messageId, final);
  }
  return Boolean(ok) && (await supprimerOriginal(webhookUrl));
}

// [🏳️] confirmé contre Kévina : défaite, série perdue.
async function abandonSolo(webhookUrl, discordId, { channelId, pseudo } = {}) {
  const { duel, resultat } = await agirDuel(
    discordId,
    (d) => {
      if (d.termine) return { erreur: "termine" };
      Object.assign(d, { termine: true, gagnant: "bot", abandon: "joueur" });
      return {};
    },
    { nom: pseudo },
  );
  if (!duel) {
    await patchOriginal(webhookUrl, AUCUNE_PARTIE_SOLO);
    return;
  }
  if (!resultat.erreur && (await publierFinSolo(webhookUrl, channelId, duel, pseudo))) return;
  await patchOriginal(webhookUrl, vueSolo(duel, await loadDuelConfig()));
}

// ── 1v1 ──────────────────────────────────────────────────────────────

function memoriserWebhook(partie, discordId, webhookUrl) {
  if (webhookUrl) partie.webhooks[discordId] = { url: webhookUrl, at: Date.now() };
}

function webhookValide(partie, discordId) {
  const w = partie.webhooks?.[discordId];
  return w && Date.now() - w.at < WEBHOOK_VALIDITE_MS ? w.url : null;
}

// Vue éphémère d'un joueur du 1v1 (lobby, partie, fin). Sans `texte`, le
// dernier coup adverse est raconté.
function vuePvp(partie, config, discordId, texte = null, { confirmerAbandon = false, curseur = null } = {}) {
  if (partie.statut === "lobby") {
    return {
      embeds: [
        {
          title: `${TITRE} · 1v1`,
          description: [
            ...(texte ? [texte, ""] : []),
            "⏳ En attente d'un adversaire : le premier qui clique sur **Jouer** dans le salon relève le défi.",
          ].join("\n"),
          color: QUATRE_COLOR,
        },
      ],
      // Pas de bouton Règles : celui du message public suffit
      components: [],
    };
  }
  const moi = siegeDe(partie, discordId);
  const A = nomsAdv(partie, moi);
  const d = partie.duel;
  const recit = texte ?? (d.dernier && d.dernier.id !== moi ? coupAdverse(d.dernier, A) : null);
  return buildVue(d, {
    texte: recit,
    moi,
    A,
    pvp: true,
    limite: dureeLimite(config),
    raison: partie.raisonFin,
    confirmerAbandon,
    curseur,
  });
}

const BOUTON_JOUER = {
  type: 2,
  style: 3,
  label: "Jouer",
  custom_id: "quatreduel_ouvrir",
};

// Message public : lobby, puis plateau en direct (au tour de qui, délai,
// plateau neutre).
// [🎮 Reprendre ma partie] pendant la partie : même action que Jouer (un joueur assis
// reçoit sa vue)
const BOUTON_MA_VUE = { type: 2, style: 2, label: "Reprendre ma partie", emoji: { name: "🎮" }, custom_id: "quatreduel_ouvrir" };

function messagePublic(partie, config) {
  if (partie.statut === "lobby") {
    const components = [{ type: 1, components: [BOUTON_JOUER, BOUTON_REGLES] }];
    return {
      embeds: [
        {
          title: `${TITRE} · 1v1`,
          description: `${partie.noms?.[partie.lanceur] ?? "?"} lance un duel ! Qui relève le défi ? Clique sur **Jouer** pour l'affronter.`,
          color: QUATRE_COLOR,
        },
      ],
      components,
    };
  }
  const d = partie.duel;
  const nom = (siege) => partie.noms[partie.sieges[siege]] ?? "?";
  return {
    embeds: [
      {
        title: `${TITRE} · ${nom("joueur")} contre ${nom("bot")}`,
        // Plateau neutre, suivi par le salon ; chaque joueur joue depuis sa
        // vue éphémère
        description: `Au tour de **${nom(d.actif)}** (${dureeLimite(config)}).`,
        images: [grillePublique(d, nom("joueur"), nom("bot"))],
        color: QUATRE_COLOR,
      },
    ],
    // Partie lancée : [🎮 Reprendre ma partie] renvoie sa vue éphémère à chaque joueur
    // (vue du lanceur postée au défi, plus haut dans le salon ; autre appareil)
    components: [{ type: 1, components: [BOUTON_MA_VUE, BOUTON_REGLES] }],
  };
}

// Fin du 1v1 : récapitulatif dans un NOUVEAU message (visible en bas du
// salon), puis suppression du message de la partie (comme Bang!).
// Titre de fin du 1v1 : gagnant en premier (ordre des sièges si match nul)
const titreGagnant = (g, nom) =>
  g === "nul" ? `${nom("joueur")} contre ${nom("bot")}` : `${nom(g)} contre ${nom(adversaire(g))}`;

function messageFinal(partie) {
  const d = partie.duel;
  // Pseudos en clair, jamais de mention (pas de ping)
  const nom = (siege) => partie.noms?.[partie.sieges[siege]] ?? "?";
  const g = d.gagnant;
  const resultat =
    partie.raisonFin === "abandon"
      ? `🏳️ ${nom(adversaire(g))} abandonne : ${nom(g)} remporte le duel.`
      : g === "nul"
      ? `🤝 Match nul entre ${nom("joueur")} et ${nom("bot")}, la grille est pleine.`
      : partie.raisonFin === "delai"
        ? `🏆 ${nom(g)} remporte le duel : ${nom(adversaire(g))} n'a pas joué à temps.`
        : `🏆 ${nom(g)} aligne 4 pions et bat ${nom(adversaire(g))} !`;
  const s = partie.series;
  const series = s
    ? lignesSeries({
        gagnant: g !== "nul" ? { nom: nom(g), serie: s[g].serie } : null,
        perdant: g !== "nul" ? { nom: nom(adversaire(g)), avant: s[adversaire(g)].avant } : null,
        record: s.record,
        libelleSerie: (n) => `Série ${deNom(n)}`,
        libelleRecord: "Record 1v1",
      })
    : [];
  return {
    embeds: [
      {
        title: `${TITRE} · ${titreGagnant(g, nom)}`,
        description: resultat,
        images: [grillePublique(d, nom("joueur"), nom("bot"))],
        apres: series.length ? series.join("\n") : null,
        color: QUATRE_COLOR,
      },
    ],
    components: boutonsRejouer(true),
  };
}

// Après un coup : vue de l'auteur, vue de l'adversaire (webhook encore
// valable), message public ; en fin de partie, récapitulatif seul (vues
// supprimées).
async function diffuserPvp(partie, config, discordId, webhookUrl, texte) {
  const autres = Object.values(partie.sieges ?? {}).filter((id) => id !== discordId);
  if (partie.statut === "fini") {
    const ok = await messageSalon("POST", partie.channelId, null, messageFinal(partie));
    if (ok) await messageSalon("DELETE", partie.channelId, partie.messageId);
    else await messageSalon("PATCH", partie.channelId, partie.messageId, messageFinal(partie));
    // Le récapitulatif suffit : vues éphémères supprimées (repli : vue de fin)
    const vues = [[discordId, webhookUrl, texte], ...autres.map((id) => [id, webhookValide(partie, id), null])];
    await Promise.all(
      vues.map(async ([id, url, t]) => {
        if (ok && (await supprimerOriginal(url))) return;
        await patchOriginal(url, vuePvp(partie, config, id, t));
      }),
    );
    return;
  }
  await Promise.all([
    patchOriginal(webhookUrl, vuePvp(partie, config, discordId, texte)),
    ...autres.map((id) => patchOriginal(webhookValide(partie, id), vuePvp(partie, config, id))),
  ]);
  await messageSalon("PATCH", partie.channelId, partie.messageId, messagePublic(partie, config));
  await rattraperPvp(partie, config);
}

// Les PATCH d'invocations concurrentes arrivent dans n'importe quel ordre :
// une vue peut être écrasée par un état plus ancien (le joueur au trait
// voit alors « au tour de l'adversaire », sans boutons, jusqu'au délai).
// Après sa diffusion, l'invocation relit la partie : si elle a changé
// entre-temps, vues et message public sont rééditées avec l'état frais.
const empreinte = ({ webhooks, ...etat }) => JSON.stringify(etat);

async function rattraperPvp(partie, config) {
  const fraiche = await readPvp();
  if (fraiche?.statut !== "enCours" || empreinte(fraiche) === empreinte(partie)) return;
  await Promise.all([
    ...Object.values(fraiche.sieges).map((id) => patchOriginal(webhookValide(fraiche, id), vuePvp(fraiche, config, id))),
    messageSalon("PATCH", fraiche.channelId, fraiche.messageId, messagePublic(fraiche, config)),
  ]);
}

// Fin au délai sans attendre un clic : sinon le message public reste figé
// « au tour de X » jusqu'à la prochaine interaction. Après
// un coup, l'invocation attend l'échéance (+1 s) puis clôt la partie si
// personne n'a joué entre-temps (`verifierDelai()` dans `agirPvp`).
async function surveillerDelai(partie, config, discordId, webhookUrl) {
  if (partie.statut !== "enCours") return;
  await pause(Math.max(0, partie.dernierCoupAt + config.delai_tour_minutes * 60_000 - Date.now()) + 1000);
  const r = await agirPvp(() => ({}));
  if (r.partie && r.resultat.vientDeFinir) await diffuserPvp(r.partie, r.config, discordId, webhookUrl, null);
}

const AUCUNE_PARTIE_PVP = {
  embeds: [
    {
      description: "⏰ Aucun duel 1v1 en cours. Lance-en un avec `/quatre` (1v1) !",
      color: QUATRE_COLOR,
    },
  ],
  components: [],
};

// `/quatre adversaire:1v1` : ouvre le lobby (message public), la réponse
// éphémère devient la vue du lanceur.
export async function handleQuatrePvpCommand(webhookUrl, body) {
  try {
    const { discordId, username } = extractMember(body);
    const r = await ouvrirPvp({ channelId: body.channel_id, lanceur: discordId, nom: username });
    if (r.dejaEnCours) {
      await patchOriginal(webhookUrl, {
        content: `Un duel 1v1 est déjà en cours dans <#${r.dejaEnCours.channelId}> : attends qu'il se termine.`,
      });
      return;
    }
    // Lobby sans adversaire ou partie au délai dépassé, remplacés
    if (r.ancienne?.messageId) await messageSalon("DELETE", r.ancienne.channelId, r.ancienne.messageId);
    const config = await loadDuelConfig();
    const message = await messageSalon("POST", body.channel_id, null, messagePublic(r.partie, config));
    if (!message?.id) throw new Error("message public non créé");
    await enregistrerMessagePvp(message.id);
    // Vue du lanceur SOUS le message public : réponse différée (créée dès
    // la commande, au-dessus) supprimée, vue renvoyée en followup, dont
    // l'URL est mémorisée pour les mises à jour. Repli : réponse différée.
    const vue = vuePvp(r.partie, config, discordId, "④ Défi lancé dans le salon !");
    const followup = (await supprimerOriginal(webhookUrl)) ? await envoyerEphemere(webhookUrl, vue) : null;
    const { partie } = await agirPvp((p) => {
      memoriserWebhook(p, discordId, followup ?? webhookUrl);
    });
    // Adversaire arrivé entre-temps : sa diffusion n'a pas pu atteindre cette vue
    const aJour = partie && partie.statut !== "lobby" ? vuePvp(partie, config, discordId) : null;
    if (!followup) await patchOriginal(webhookUrl, aJour ?? vue);
    else if (aJour) await patchOriginal(followup, aJour);
  } catch (err) {
    console.error("[Quatre] Échec lancement 1v1:", err.message);
    await patchOriginal(webhookUrl, { content: "⚠️ Erreur lors du lancement du duel." });
  }
}

// [Jouer] du message public : rejoindre (2ᵉ joueur), sinon afficher sa
// vue (nouvel éphémère, mémorisé pour les mises à jour). L'ancienne vue du
// joueur est supprimée : seule la dernière est rééditée, une vue restée
// au-dessus afficherait sinon un tour figé.
export async function handleQuatreOuvrir(webhookUrl, body) {
  try {
    const { discordId, username } = extractMember(body);
    let ancienneVue = null;
    const { partie, config, resultat } = await agirPvp((p) => {
      if (p.statut === "lobby" && discordId !== p.lanceur) {
        rejoindrePvp(p, discordId, username);
        memoriserWebhook(p, discordId, webhookUrl);
        return { rejoint: true, coup: true };
      }
      if (p.statut !== "lobby" && !siegeDe(p, discordId)) return { erreur: "pasJoueur" };
      ancienneVue = webhookValide(p, discordId);
      memoriserWebhook(p, discordId, webhookUrl);
      return {};
    });
    if (!partie) {
      await patchOriginal(webhookUrl, AUCUNE_PARTIE_PVP);
      return;
    }
    if (resultat.erreur) {
      const [a, b] = Object.values(partie.sieges);
      await patchOriginal(webhookUrl, {
        content: `Ce duel oppose ${partie.noms[a]} et ${partie.noms[b]}. Lance le tien avec \`/quatre\` (1v1) une fois qu'il est terminé !`,
      });
      return;
    }
    if (resultat.rejoint || resultat.vientDeFinir) {
      await supprimerOriginal(ancienneVue);
      const texte = resultat.rejoint
        ? `⚔️ ${username} relève le défi ! Tirage au sort : ${partie.noms[partie.sieges.joueur]} commence.`
        : null;
      // Le lanceur voit aussi l'arrivée de son adversaire
      await diffuserPvp(partie, config, discordId, webhookUrl, texte);
      if (resultat.rejoint) await surveillerDelai(partie, config, discordId, webhookUrl);
      return;
    }
    // Ancienne vue supprimée APRÈS l'édition de la nouvelle (aller-retour
    // Discord de moins avant d'afficher le bon état), puis rattrapage
    await patchOriginal(webhookUrl, vuePvp(partie, config, discordId));
    await supprimerOriginal(ancienneVue);
    await rattraperPvp(partie, config);
  } catch (err) {
    console.error("[Quatre] Échec Jouer 1v1:", err.message);
  }
}

async function executerPvp(webhookUrl, discordId, colonne, coup) {
  const { partie, config, resultat } = await agirPvp((p) => {
    const moi = siegeDe(p, discordId);
    if (!moi) return { erreur: p.statut === "lobby" ? "lobby" : "pasJoueur" };
    memoriserWebhook(p, discordId, webhookUrl);
    if (p.statut !== "enCours") return { erreur: "termine" };
    const r = actionPoser(p.duel, moi, colonne, coup);
    return r.erreur ? r : { ...r, coup: true };
  });
  if (!partie) {
    await patchOriginal(webhookUrl, AUCUNE_PARTIE_PVP);
    return;
  }
  if (resultat.erreur === "pasJoueur") {
    await patchOriginal(webhookUrl, { content: avertissement("pasJoueur") });
    return;
  }
  const texte = resultat.erreur ? avertissement(resultat.erreur) : resultat.texte;
  if (resultat.coup || resultat.vientDeFinir) {
    await diffuserPvp(partie, config, discordId, webhookUrl, texte);
    if (resultat.coup) await surveillerDelai(partie, config, discordId, webhookUrl);
    return;
  }
  await patchOriginal(webhookUrl, vuePvp(partie, config, discordId, texte));
}

// [🏳️] confirmé en 1v1 : défaite, l'adversaire remporte le duel.
async function abandonPvp(webhookUrl, discordId) {
  const { partie, config, resultat } = await agirPvp((p) => {
    const moi = siegeDe(p, discordId);
    if (!moi) return { erreur: "pasJoueur" };
    memoriserWebhook(p, discordId, webhookUrl);
    if (p.statut !== "enCours") return { erreur: "termine" };
    Object.assign(p.duel, { termine: true, gagnant: adversaire(moi), abandon: moi });
    p.raisonFin = "abandon";
    return {};
  });
  if (!partie) {
    await patchOriginal(webhookUrl, AUCUNE_PARTIE_PVP);
    return;
  }
  if (resultat.erreur === "pasJoueur") {
    await patchOriginal(webhookUrl, { content: avertissement("pasJoueur") });
    return;
  }
  // Fin par abandon (ou par délai dépassé constaté au même moment)
  if (resultat.vientDeFinir) {
    await diffuserPvp(partie, config, discordId, webhookUrl, null);
    return;
  }
  await patchOriginal(webhookUrl, vuePvp(partie, config, discordId, avertissement("termine")));
}

// [🏳️] (`etape` "demande") : question de confirmation à la place des
// boutons de jeu ; "non" : retour à la vue ; "ok" : abandon.
export async function handleQuatreAbandon(webhookUrl, discordId, etape, { pvp = false, channelId, pseudo } = {}) {
  try {
    if (etape === "ok") {
      if (pvp) await abandonPvp(webhookUrl, discordId);
      else await abandonSolo(webhookUrl, discordId, { channelId, pseudo });
      return;
    }
    const confirmerAbandon = etape === "demande";
    if (!pvp) {
      const duel = await readDuel(discordId);
      await patchOriginal(webhookUrl, duel ? vueSolo(duel, await loadDuelConfig(), { confirmerAbandon }) : AUCUNE_PARTIE_SOLO);
      return;
    }
    const partie = await readPvp();
    if (!partie) {
      await patchOriginal(webhookUrl, AUCUNE_PARTIE_PVP);
      return;
    }
    if (!siegeDe(partie, discordId)) {
      await patchOriginal(webhookUrl, { content: avertissement("pasJoueur") });
      return;
    }
    const config = await loadDuelConfig();
    await patchOriginal(webhookUrl, vuePvp(partie, config, discordId, null, { confirmerAbandon }));
  } catch (err) {
    console.error("[Quatre] Échec abandon:", err.message);
  }
}

// ◀️ ▶️ : pion à jouer déplacé vers `colonne`, sans rien écrire (la
// colonne est dans le custom_id) ; seul le bandeau change d'image. La vue
// rappelle le dernier coup adverse. Vue dépassée (`coup` ≠ d.coups) :
// refusée comme un coup, pion remis au centre.
export async function handleQuatreCurseur(webhookUrl, discordId, colonne, { pvp = false, coup = null } = {}) {
  try {
    if (!pvp) {
      const duel = await readDuel(discordId);
      if (!duel) return await patchOriginal(webhookUrl, AUCUNE_PARTIE_SOLO);
      const config = await loadDuelConfig();
      if (vuePerimee(duel, coup)) return await patchOriginal(webhookUrl, vueSolo(duel, config, { texte: avertissement("perime") }));
      const texte = duel.dernier?.id === "bot" ? coupAdverse(duel.dernier, BOT) : null;
      await patchOriginal(webhookUrl, vueSolo(duel, config, { texte, curseur: colonne }));
      return;
    }
    const partie = await readPvp();
    if (!partie) return await patchOriginal(webhookUrl, AUCUNE_PARTIE_PVP);
    if (!siegeDe(partie, discordId)) return await patchOriginal(webhookUrl, { content: avertissement("pasJoueur") });
    const config = await loadDuelConfig();
    if (partie.duel && vuePerimee(partie.duel, coup)) {
      return await patchOriginal(webhookUrl, vuePvp(partie, config, discordId, avertissement("perime")));
    }
    await patchOriginal(webhookUrl, vuePvp(partie, config, discordId, null, { curseur: colonne }));
  } catch (err) {
    console.error("[Quatre] Échec déplacement du pion:", err.message);
  }
}

// ── Points d'entrée des composants ───────────────────────────────────

// `coup` : numéro du coup affiché par la vue cliquée (d.coups), null pour
// un ancien bouton sans numéro.
export async function handleQuatrePoser(webhookUrl, discordId, colonne, { pvp = false, coup = null, channelId, pseudo } = {}) {
  try {
    if (pvp) await executerPvp(webhookUrl, discordId, colonne, coup);
    else await executerSolo(webhookUrl, discordId, colonne, coup, { channelId, pseudo });
  } catch (err) {
    console.error("[Quatre] Échec poser:", err.message);
  }
}

// [📖 Règles] : nouvel éphémère.
export async function handleQuatreRegles(webhookUrl) {
  try {
    await patchOriginal(webhookUrl, { embeds: [buildReglesEmbed(await loadDuelConfig())] });
  } catch (err) {
    console.error("[Quatre] Échec Règles:", err.message);
  }
}
