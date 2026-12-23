// ============================================================
// notification.js : qui Kévina notifie, et qui peut lancer un duel.
//
// Liste d'inscrits (si DISCORD_CHANNEL_JEUX_INSCRITS et
// DISCORD_MESSAGE_JEUX_INSCRITS sont renseignées) : les membres qui ont
// réagi ✅ au message d'inscription (tenu par un autre bot), lus au moment
// où Kévina en a besoin (publication, lancement d'un duel), bots exclus.
// Liste illisible ou non configurée : repli sur le rôle MINI-JEUX.
// Voir « Notifications et inscrits » dans jeux/CONTRIBUTING.md.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import {
  buildRolePingFields,
  buildUserPingFields,
  getRoleIdByName,
  MINI_JEUX_ROLE_NAME,
} from "@clash/commun/discordRoles.js";

export const EMOJI_INSCRIPTION = "✅";
// Cache par instance : un duel lancé juste après une inscription relit la
// liste (voir membreAutoriseAuxJeux).
const DUREE_CACHE_MS = 60_000;
// Mentions individuelles d'un message : 2 000 caractères de contenu, environ
// 22 par mention (`<@id> `).
export const MAX_MENTIONS = 90;
const MAX_PAGES = 20;

let cache = null; // { at, ids }

export function viderCacheInscrits() {
  cache = null;
}

const salonInscrits = () => process.env.DISCORD_CHANNEL_JEUX_INSCRITS;
const messageInscrits = () => process.env.DISCORD_MESSAGE_JEUX_INSCRITS;

export const inscritsConfigures = () =>
  Boolean(salonInscrits() && messageInscrits());

// Lien du message d'inscription (texte du refus d'un duel), ou null.
export function lienInscription() {
  const guildId = process.env.DISCORD_GUILD_ID;
  if (!guildId || !inscritsConfigures()) return null;
  return `https://discord.com/channels/${guildId}/${salonInscrits()}/${messageInscrits()}`;
}

// Identifiants des inscrits (bots exclus), ou null si la liste n'est pas
// configurée ou illisible. `frais` ignore le cache.
export async function lireInscrits({
  frais = false,
  now = Date.now(),
  fetchImpl = fetchDiscord,
} = {}) {
  if (!inscritsConfigures()) return null;
  if (!frais && cache && now - cache.at < DUREE_CACHE_MS) return cache.ids;
  try {
    const ids = [];
    let after = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const url =
        `https://discord.com/api/v10/channels/${salonInscrits()}/messages/${messageInscrits()}` +
        `/reactions/${encodeURIComponent(EMOJI_INSCRIPTION)}?limit=100${after ? `&after=${after}` : ""}`;
      const res = await fetchImpl(url, {
        headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const users = await res.json();
      for (const u of users) if (!u.bot) ids.push(String(u.id));
      if (users.length < 100) break;
      after = users.at(-1).id;
    }
    cache = { at: now, ids };
    return ids;
  } catch (err) {
    console.error(
      "[Inscrits] Liste illisible, repli sur le rôle MINI-JEUX :",
      err.message,
    );
    return null;
  }
}

// Cible d'une notification : { users } (inscrits, éventuellement aucun),
// sinon { roles } (repli), sinon null (rien à notifier).
export async function cibleNotification(options) {
  const inscrits = await lireInscrits(options);
  if (inscrits) return { users: inscrits.slice(0, MAX_MENTIONS) };
  const roleId = await getRoleIdByName(MINI_JEUX_ROLE_NAME);
  return roleId ? { roles: [roleId] } : null;
}

// Cible d'un état enregistré avant les inscrits : identifiant de rôle seul.
export function normaliserCible(cible) {
  if (!cible) return null;
  return typeof cible === "string" ? { roles: [cible] } : cible;
}

// Champs `content` / `allowed_mentions` d'un message, ou {} sans notification.
export function champsNotification(cible) {
  const c = normaliserCible(cible);
  if (c?.roles?.length) return buildRolePingFields(c.roles[0]);
  if (c?.users?.length)
    return buildUserPingFields(c.users.slice(0, MAX_MENTIONS));
  return {};
}

// Droit de lancer un duel : inscrit (liste relue sans cache avant un refus),
// sinon, liste non configurée ou illisible, porteur du rôle MINI-JEUX.
export async function membreAutoriseAuxJeux(body, options = {}) {
  const id = body?.member?.user?.id;
  const inscrits = await lireInscrits(options);
  if (inscrits) {
    if (inscrits.includes(id)) return true;
    const frais = await lireInscrits({ ...options, frais: true });
    if (frais) return frais.includes(id);
  }
  const roleId = await getRoleIdByName(MINI_JEUX_ROLE_NAME);
  const roles = body?.member?.roles;
  return Boolean(roleId) && Array.isArray(roles) && roles.includes(roleId);
}

// Texte du refus d'un duel (`action` : « lancer une partie »…).
export function texteRefusDuel(action = "lancer une partie") {
  const lien = lienInscription();
  if (lien)
    return `Inscris-toi aux jeux de Kévina pour ${action} : réaction ${EMOJI_INSCRIPTION} sur [ce message](${lien}).`;
  return `Tu n'as pas le rôle nécessaire (MINI-JEUX) pour ${action}.`;
}
