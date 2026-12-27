// ============================================================
// discordRoles.js — Résolution d'un rôle Discord par son nom, avec cache
// mémoire (un seul appel par process). Même principe que getClanRoleId()
// dans scripts/notifyRules.js, généralisé à un nom de rôle quelconque —
// évite de dupliquer la logique de fetch/cache dans chaque handler de jeu.
// ============================================================

import { fetchDiscord } from "./discordFetch.js";

let rolesCache = null; // Role[] | null

function normalizeRoleName(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

async function loadGuildRoles() {
  if (rolesCache) return rolesCache;

  const guildId = process.env.DISCORD_GUILD_ID;
  const token = process.env.DISCORD_TOKEN;
  if (!guildId || !token) {
    rolesCache = [];
    return rolesCache;
  }

  try {
    const res = await fetchDiscord(`https://discord.com/api/v10/guilds/${guildId}/roles`, {
      headers: { Authorization: `Bot ${token}` },
    });
    rolesCache = res.ok ? await res.json() : [];
  } catch {
    rolesCache = [];
  }
  return rolesCache;
}

const rolesParServeur = new Map(); // guildId → Promise<Role[]>

// Tous les rôles d'un serveur (DISCORD_GUILD_ID par défaut), en cache
// mémoire par serveur : liste vide en cas d'erreur, jamais d'exception.
export async function getGuildRoles(guildId = process.env.DISCORD_GUILD_ID) {
  if (!guildId || guildId === process.env.DISCORD_GUILD_ID) return loadGuildRoles();
  if (!rolesParServeur.has(guildId)) {
    rolesParServeur.set(
      guildId,
      (async () => {
        try {
          const res = await fetchDiscord(`https://discord.com/api/v10/guilds/${guildId}/roles`, {
            headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` },
          });
          if (res.ok) return await res.json();
        } catch {
          // liste vide ci-dessous
        }
        rolesParServeur.delete(guildId); // pas de cache d'un échec
        return [];
      })(),
    );
  }
  return rolesParServeur.get(guildId);
}

// Renvoie null si le rôle n'existe pas (ou en cas d'erreur réseau) — jamais
// d'exception, un ping manqué ne doit jamais empêcher la publication d'un
// message.
export async function getRoleIdByName(roleName) {
  const roles = await loadGuildRoles();
  const match = roles.find((r) => normalizeRoleName(r?.name) === normalizeRoleName(roleName));
  return match?.id ?? null;
}

// Fragments `content`/`allowed_mentions` à fusionner dans un payload de
// message Discord pour pinger un rôle. `allowed_mentions.parse: []` bloque
// toute mention implicite (ex: @everyone présent par erreur dans un texte) —
// seul le rôle explicitement listé est notifié. roleId null (rôle introuvable,
// --no-ping) → objet vide, le message part sans ping, jamais d'erreur.
export function buildRolePingFields(roleId) {
  if (!roleId) return {};
  return {
    content: `<@&${roleId}>`,
    allowed_mentions: { parse: [], roles: [roleId] },
  };
}

// Vrai si le membre (body.member d'une interaction) possède au moins un rôle
// dont le nom commence par `prefix` (insensible à la casse, emojis et
// suffixes ignorés : « STAFF 🛠️ », « STAFF La Resistance »…). Faux hors
// serveur (DM) ou si la liste des rôles du serveur est indisponible.
export async function memberHasRolePrefix(member, prefix) {
  const memberRoleIds = member?.roles;
  if (!Array.isArray(memberRoleIds) || memberRoleIds.length === 0) return false;
  const wanted = normalizeRoleName(prefix);
  const roles = await loadGuildRoles();
  return roles.some(
    (r) =>
      memberRoleIds.includes(r?.id) &&
      normalizeRoleName(r?.name).replace(/^@/, "").startsWith(wanted),
  );
}

// Mention individuelle des joueurs (lancement du Jour 1 des jeux à
// inscriptions : Meow). Seuls les vrais
// identifiants Discord sont gardés (pas de PNJ) ; Discord autorise 100
// utilisateurs au plus dans `allowed_mentions.users`.
export function buildUserPingFields(userIds) {
  const ids = [...new Set((userIds ?? []).map(String))]
    .filter((id) => /^\d{17,20}$/.test(id))
    .slice(0, 100);
  if (!ids.length) return {};
  return {
    content: ids.map((id) => `<@${id}>`).join(" "),
    allowed_mentions: { parse: [], users: ids },
  };
}
