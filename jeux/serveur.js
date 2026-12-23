// ============================================================
// serveur.js : réglages propres au serveur Discord de Kévina (sans
// dépendance, lu aussi par scripts/registerCommands.js).
// ============================================================

// Rôle des joueurs : notifié par les jeux, exigé pour lancer un duel.
// Nom exact du rôle sur le serveur (casse, espaces et tirets ignorés à la
// recherche : voir getRoleIdByName). Un nom faux coupe toutes les
// notifications et bloque les duels, sans erreur visible.
export const ROLE_JEUX = "MINI-JEUX";
