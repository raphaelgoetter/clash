// ============================================================
// notification.js : rôle des jeux (jeux/serveur.js), seul point
// d'accès des jeux à ce rôle : qui Kévina notifie, et qui peut lancer un
// duel. Voir « Rôle des jeux » dans jeux/CONTRIBUTING.md.
// ============================================================

import { buildRolePingFields, getRoleIdByName } from "@clash/commun/discordRoles.js";
import { ROLE_JEUX, ROLE_JEUX_ID } from "../serveur.js";

// Identifiant du rôle des jeux : réglé, sinon cherché par son nom (ou null).
export async function roleJeuxId() {
  return ROLE_JEUX_ID ?? (await getRoleIdByName(ROLE_JEUX));
}

// Rôle des jeux dans un texte : sa mention si l'identifiant est réglé
// (Discord affiche le nom à jour), sinon son nom. Le message qui la contient
// doit fixer `allowed_mentions: { parse: [] }` pour ne notifier personne.
export function texteRoleJeux(id = ROLE_JEUX_ID) {
  return id ? `<@&${id}>` : ROLE_JEUX;
}

// Cible d'une notification : { roles: [id] }, ou null si le rôle est
// introuvable (rien à notifier, jamais d'erreur).
export async function cibleNotification() {
  const roleId = await roleJeuxId();
  return roleId ? { roles: [roleId] } : null;
}

// Cible d'un état enregistré avant les cibles : identifiant de rôle seul.
export function normaliserCible(cible) {
  if (!cible) return null;
  return typeof cible === "string" ? { roles: [cible] } : cible;
}

// Champs `content` / `allowed_mentions` d'un message, ou {} sans notification.
export function champsNotification(cible) {
  const roleId = normaliserCible(cible)?.roles?.[0];
  return roleId ? buildRolePingFields(roleId) : {};
}

// Droit de lancer un duel : porteur du rôle des jeux.
export async function membreAutoriseAuxJeux(body) {
  const roleId = await roleJeuxId();
  const roles = body?.member?.roles;
  return Boolean(roleId) && Array.isArray(roles) && roles.includes(roleId);
}

// Texte du refus d'un duel (`action` : « lancer une partie »…).
export function texteRefusDuel(action = "lancer une partie", id = ROLE_JEUX_ID) {
  return `Tu n'as pas le rôle nécessaire (${texteRoleJeux(id)}) pour ${action}.`;
}

// Refus d'un duel : contenu du message, sans notifier le rôle mentionné.
export function refusDuel(action) {
  return { content: texteRefusDuel(action), allowed_mentions: { parse: [] } };
}
