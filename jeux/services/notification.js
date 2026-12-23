// ============================================================
// notification.js : rôle des jeux (ROLE_JEUX, jeux/serveur.js), seul point
// d'accès des jeux à ce rôle : qui Kévina notifie, et qui peut lancer un
// duel. Voir « Rôle des jeux » dans jeux/CONTRIBUTING.md.
// ============================================================

import { buildRolePingFields, getRoleIdByName } from "@clash/commun/discordRoles.js";
import { ROLE_JEUX } from "../serveur.js";

// Cible d'une notification : { roles: [id] }, ou null si le rôle est
// introuvable (rien à notifier, jamais d'erreur).
export async function cibleNotification() {
  const roleId = await getRoleIdByName(ROLE_JEUX);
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
  const roleId = await getRoleIdByName(ROLE_JEUX);
  const roles = body?.member?.roles;
  return Boolean(roleId) && Array.isArray(roles) && roles.includes(roleId);
}

// Texte du refus d'un duel (`action` : « lancer une partie »…).
export function texteRefusDuel(action = "lancer une partie") {
  return `Tu n'as pas le rôle nécessaire (${ROLE_JEUX}) pour ${action}.`;
}
