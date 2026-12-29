// ============================================================
// bredele.js (handler) — Fortune Bredele : /bredele affiche une boîte de 3
// bredele (message public, seul le lanceur clique), le choix remplace la
// boîte par la prédiction et le compte des bredele restant dans la boîte
// commune. Une fois par jour et par joueur, sauf dans le salon de test.
// Ticket d'Or : la prédiction l'annonce, une annonce illustrée part dans
// le salon général (SALON_ANNONCE_BREDELE_ID) et le rôle du gagnant
// (ROLE_BREDELE_OR_ID) passe du gagnant précédent au nouveau. Bouton Règles : règles et
// gagnants du Ticket d'Or, en éphémère. Règles : jeux/docs/bredele.md.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import { getGuildRoles } from "@clash/commun/discordRoles.js";
import { estSalonTest } from "../../salonInteraction.js";
import {
  ROLE_BREDELE_OR,
  ROLE_BREDELE_OR_ID,
  SALON_ANNONCE_BREDELE_ID,
  SALON_BREDELE_ID,
} from "../../serveur.js";
import {
  NB_CHOIX,
  TAILLE_BOITE,
  lireBredeleDuJour,
  lireResteBoite,
  lireTicketsOr,
  ouvrirBredele,
  profilDepuisRoles,
} from "../../services/bredele.js";

// Nom affiché sans notification
const SANS_MENTION = { parse: [] };
export const TEXTE_DEJA_OUVERT =
  "🍪 Tu as déjà ouvert ton bredele aujourd'hui. Reviens demain !";

// Historique affiché par le bouton Règles (derniers gagnants)
const TICKETS_AFFICHES = 15;

const idJoueur = (body) => body.member?.user?.id ?? body.user?.id;
// Nom affiché du joueur (surnom du serveur, sinon nom global)
const nomJoueur = (body) => {
  const u = body.member?.user ?? body.user ?? {};
  return body.member?.nick || u.global_name || u.username || "?";
};

// ── Messages (purs) ────────────────────────────────────────────

// Rôle du gagnant : mention (sans notification, SANS_MENTION) ou nom
const ROLE_GAGNANT = ROLE_BREDELE_OR_ID
  ? `<@&${ROLE_BREDELE_OR_ID}>`
  : ROLE_BREDELE_OR;

// Bouton Règles (ouvert à tous, réponse éphémère)
const LIGNE_REGLES = {
  type: 1,
  components: [
    {
      type: 2,
      style: 2,
      label: "Règles",
      emoji: { name: "📖" },
      custom_id: "bredele_regles",
    },
  ],
};

/** Boîte de 3 bredele anonymes, boutons réservés au lanceur (`bredele_choix:<id>:<choix>`). */
export function messageBoite(discordId) {
  return {
    content: `## 🍪 Fortune bredele\n<@${discordId}>, choisis ton bredele du jour !`,
    allowed_mentions: SANS_MENTION,
    components: [
      {
        type: 1,
        components: Array.from({ length: NB_CHOIX }, (_, k) => ({
          type: 2,
          style: 2,
          emoji: { name: "🍪" },
          custom_id: `bredele_choix:${discordId}:${k}`,
        })),
      },
      LIGNE_REGLES,
    ],
  };
}

/** Prédiction à la place de la boîte, avec les bredele restants ou le Ticket d'Or. */
export function messagePrediction(discordId, bredele) {
  const titre = bredele.ticketOr
    ? `## 🎫 <@${discordId}> a trouvé le Ticket d'Or des Fortune Bredele !`
    : `## 🍪 Le bredele de <@${discordId}>`;
  const boite = bredele.ticketOr
    ? `-# La boîte est de nouveau pleine : ${TAILLE_BOITE} bredele.`
    : Number.isFinite(bredele.reste)
      ? `-# Il reste ${bredele.reste} bredele dans la boîte.`
      : null;
  return {
    content: [titre, `> ${bredele.texte}`, boite].filter(Boolean).join("\n"),
    allowed_mentions: SANS_MENTION,
    components: [LIGNE_REGLES],
  };
}

/** Annonce du Ticket d'Or dans le salon général (image jointe `ticket-or.png`). */
export function messageAnnonceTicketOr(discordId) {
  const ou = SALON_BREDELE_ID ? ` dans <#${SALON_BREDELE_ID}>` : "";
  return {
    content: [
      "# 🎫 Ticket d'Or !",
      `<@${discordId}> a trouvé le Ticket d'Or des Fortune Bredele et reçoit le rôle ${ROLE_GAGNANT} !`,
      `La boîte est de nouveau pleine : ${TAILLE_BOITE} bredele à ouvrir avec \`/bredele\`${ou}.`,
    ].join("\n"),
    allowed_mentions: SANS_MENTION,
  };
}

const dateCourte = (jour) => String(jour).split("-").reverse().join("/");

/** Règles et derniers gagnants du Ticket d'Or (`tickets` du premier au dernier). */
export function messageRegles(reste, tickets) {
  const ou = SALON_BREDELE_ID ? ` dans <#${SALON_BREDELE_ID}>` : "";
  const derniers = tickets
    .map((t, k) => `${k + 1}. <@${t.discordId}> (${dateCourte(t.jour)})`)
    .slice(-TICKETS_AFFICHES)
    .reverse();
  return {
    content: [
      "## 📖 Fortune Bredele",
      `- \`/bredele\`${ou} : choisis un bredele parmi 3 et découvre ta prédiction (un par jour).`,
      `- La boîte contient ${TAILLE_BOITE} bredele, partagés par tous les joueurs. L'un d'eux cache le Ticket d'Or.`,
      `- Qui trouve le Ticket d'Or est annoncé à tout le serveur et garde le rôle ${ROLE_GAGNANT} jusqu'au prochain Ticket d'Or, puis la boîte se remplit de nouveau.`,
      `-# Il reste ${reste} bredele dans la boîte.`,
      "## 🎫 Tickets d'Or",
      derniers.length
        ? derniers.join("\n")
        : "Aucun Ticket d'Or trouvé pour l'instant.",
    ].join("\n"),
    allowed_mentions: SANS_MENTION,
    components: [],
  };
}

// ── Discord ────────────────────────────────────────────────────

async function appelWebhook(url, method, payload) {
  try {
    const res = await fetchDiscord(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (!res.ok)
      console.error(
        `[Bredele] ${method} refusé (${res.status}) :`,
        (await res.text()).slice(0, 300),
      );
  } catch (err) {
    console.error(`[Bredele] Échec ${method}:`, err.message);
  }
}

const original = (webhookUrl) => `${webhookUrl}/messages/@original`;

/**
 * Rôle du Ticket d'Or : retiré au gagnant précédent, donné au nouveau
 * (Kévina : « Gérer les rôles », rôle au-dessus de ROLE_BREDELE_OR_ID).
 * Un échec est seulement loggé (attribution à la main en secours).
 */
export async function transfererRoleBredeleOr(guildId, nouveauId, precedentId) {
  const token = process.env.DISCORD_TOKEN;
  if (!token || !guildId || !ROLE_BREDELE_OR_ID) return;
  const appel = async (discordId, method) => {
    try {
      const res = await fetchDiscord(
        `https://discord.com/api/v10/guilds/${guildId}/members/${discordId}/roles/${ROLE_BREDELE_OR_ID}`,
        {
          method,
          headers: {
            Authorization: `Bot ${token}`,
            "X-Audit-Log-Reason": encodeURIComponent(
              "Ticket d'Or des Fortune Bredele",
            ),
          },
        },
      );
      // 404 : membre parti du serveur
      if (!res.ok && res.status !== 404)
        console.error(
          `[Bredele] Rôle du Ticket d'Or : ${method} refusé (${res.status}) :`,
          (await res.text()).slice(0, 300),
        );
    } catch (err) {
      console.error(
        `[Bredele] Rôle du Ticket d'Or : échec ${method}:`,
        err.message,
      );
    }
  };
  if (precedentId && precedentId !== nouveauId)
    await appel(precedentId, "DELETE");
  await appel(nouveauId, "PUT");
}

// Annonce du Ticket d'Or dans le salon général, avec l'image du ticket
// (module d'image chargé seulement ici : la route reste légère).
async function annoncerTicketOr(discordId, bredele) {
  const token = process.env.DISCORD_TOKEN;
  if (!token || !SALON_ANNONCE_BREDELE_ID) return;
  try {
    const { getTicketImage } = await import("../../services/bredeleImage.js");
    const { buffer, mimeType } = await getTicketImage({
      nom: bredele.nom,
      numero: bredele.numero,
      jour: bredele.jour,
    });
    const form = new FormData();
    form.append(
      "payload_json",
      JSON.stringify({
        ...messageAnnonceTicketOr(discordId),
        attachments: [{ id: 0, filename: "ticket-or.png" }],
      }),
    );
    form.append(
      "files[0]",
      new Blob([buffer], { type: mimeType }),
      "ticket-or.png",
    );
    const res = await fetchDiscord(
      `https://discord.com/api/v10/channels/${SALON_ANNONCE_BREDELE_ID}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bot ${token}` },
        body: form,
      },
    );
    if (!res.ok)
      console.error(
        `[Bredele] Annonce du Ticket d'Or refusée (${res.status}) :`,
        (await res.text()).slice(0, 300),
      );
  } catch (err) {
    console.error("[Bredele] Échec annonce du Ticket d'Or:", err.message);
  }
}

// Noms des rôles du joueur (rôles du serveur de l'interaction, en cache mémoire)
async function nomsRoles(body) {
  const ids = new Set(body.member?.roles ?? []);
  if (!ids.size) return [];
  const roles = await getGuildRoles(body.guild_id);
  return roles.filter((r) => ids.has(r.id)).map((r) => r.name);
}

/** /bredele (après la réponse différée publique) : la boîte, ou le refus du jour. */
export async function handleBredeleCommande(webhookUrl, body) {
  if (!webhookUrl) return;
  const discordId = idJoueur(body);
  try {
    if (!estSalonTest() && (await lireBredeleDuJour(discordId))) {
      // Refus discret : la réponse publique disparaît, le refus est privé
      await appelWebhook(original(webhookUrl), "DELETE");
      await appelWebhook(webhookUrl, "POST", {
        content: TEXTE_DEJA_OUVERT,
        flags: 64,
      });
      return;
    }
    await appelWebhook(original(webhookUrl), "PATCH", messageBoite(discordId));
  } catch (err) {
    console.error("[Bredele] Échec commande:", err.message);
    await appelWebhook(original(webhookUrl), "PATCH", {
      content: "🍪 La boîte à bredele est coincée. Réessaie plus tard !",
      components: [],
    });
  }
}

/** Choix d'un bredele (après la mise à jour différée) : la prédiction. */
export async function handleBredeleChoix(webhookUrl, body) {
  if (!webhookUrl) return;
  const discordId = idJoueur(body);
  const choixIndex = Number(body.data.custom_id.split(":")[2]);
  try {
    const profil = profilDepuisRoles(await nomsRoles(body));
    const { deja, bredele } = await ouvrirBredele(
      discordId,
      profil,
      choixIndex,
      { test: estSalonTest(), nom: nomJoueur(body) },
    );
    if (deja) {
      await appelWebhook(original(webhookUrl), "PATCH", {
        content: TEXTE_DEJA_OUVERT,
        allowed_mentions: SANS_MENTION,
        components: [],
      });
      return;
    }
    await appelWebhook(
      original(webhookUrl),
      "PATCH",
      messagePrediction(discordId, bredele),
    );
    if (bredele.ticketOr) {
      await transfererRoleBredeleOr(
        body.guild_id,
        discordId,
        bredele.precedent,
      );
      await annoncerTicketOr(discordId, bredele);
    }
  } catch (err) {
    console.error("[Bredele] Échec choix:", err.message);
  }
}

/** Bouton Règles (après la réponse différée éphémère) : règles et gagnants. */
export async function handleBredeleRegles(webhookUrl) {
  if (!webhookUrl) return;
  try {
    const [reste, tickets] = await Promise.all([
      lireResteBoite(),
      lireTicketsOr(),
    ]);
    await appelWebhook(
      original(webhookUrl),
      "PATCH",
      messageRegles(reste, tickets),
    );
  } catch (err) {
    console.error("[Bredele] Échec Règles:", err.message);
    await appelWebhook(original(webhookUrl), "PATCH", {
      content: "📖 Les règles sont introuvables. Réessaie plus tard !",
    });
  }
}
