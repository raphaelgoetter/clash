// ============================================================
// bredele.js (handler) — Fortune Bredele : /bredele affiche une boîte de 3
// bredele (message public, seul le lanceur clique), le choix remplace la
// boîte par la prédiction. Une fois par jour et par joueur, sauf dans le
// salon de test. Règles : jeux/docs/bredele.md.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import { getGuildRoles } from "@clash/commun/discordRoles.js";
import { estSalonTest } from "../../salonInteraction.js";
import {
  VARIETES,
  lireBredeleDuJour,
  ouvrirBredele,
  profilDepuisRoles,
  tirerVarietes,
} from "../../services/bredele.js";

// Nom affiché sans notification
const SANS_MENTION = { parse: [] };
export const TEXTE_DEJA_OUVERT =
  "🍪 Tu as déjà ouvert ton bredele aujourd'hui. Reviens demain !";

const idJoueur = (body) => body.member?.user?.id ?? body.user?.id;

// ── Messages (purs) ────────────────────────────────────────────

/** Boîte de 3 bredele, boutons réservés au lanceur (`bredele_choix:<id>:<variété>`). */
export function messageBoite(discordId, varietes) {
  return {
    content: `## 🍪 Fortune bredele\n<@${discordId}>, choisis ton bredele du jour !`,
    allowed_mentions: SANS_MENTION,
    components: [
      {
        type: 1,
        components: varietes.map((v) => ({
          type: 2,
          style: 2,
          label: VARIETES[v].nom,
          emoji: { name: VARIETES[v].emoji },
          custom_id: `bredele_choix:${discordId}:${v}`,
        })),
      },
    ],
  };
}

/** Prédiction à la place de la boîte. */
export function messagePrediction(discordId, bredele) {
  const v = VARIETES[bredele.variete] ?? VARIETES[0];
  return {
    content: `## ${v.emoji} Le ${v.nom} de <@${discordId}>\n> ${bredele.texte}`,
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
    await appelWebhook(
      original(webhookUrl),
      "PATCH",
      messageBoite(discordId, tirerVarietes()),
    );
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
  const varieteIndex = Number(body.data.custom_id.split(":")[2]);
  try {
    const profil = profilDepuisRoles(await nomsRoles(body));
    const { deja, bredele } = await ouvrirBredele(
      discordId,
      profil,
      varieteIndex,
      { test: estSalonTest() },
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
  } catch (err) {
    console.error("[Bredele] Échec choix:", err.message);
  }
}
