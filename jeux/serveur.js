// ============================================================
// serveur.js : réglages propres au serveur Discord de Kévina (sans
// dépendance).
// ============================================================

// Rôle des joueurs : notifié par les jeux, exigé pour lancer un duel.
// Identifiant du rôle (insensible aux renommages) ; null : rôle cherché par
// son nom exact ROLE_JEUX (casse et espaces ignorés, voir getRoleIdByName).
// Un rôle introuvable coupe toutes les notifications et bloque les duels,
// sans erreur visible.
export const ROLE_JEUX_ID = null;
export const ROLE_JEUX = "MINI-JEUX";

// Seul salon où se joue /bredele (Fortune Bredele) en plus du salon de test ;
// null : partout.
export const SALON_BREDELE_ID = null;
