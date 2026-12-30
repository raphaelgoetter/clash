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

// Où prendre le rôle des jeux, cité par le récap de la semaine : salon des
// rôles nommé en texte (La Resistance), ou "<id:customize>", lien Discord
// vers « Salons et rôles » (Alsace Commu, le jour de la bascule).
export const OU_PRENDRE_ROLE = "le salon « Rôles-et-notifs »";

// Seul salon où se joue /bredele (Fortune Bredele) en plus du salon de test
// (« 🤖・commandes-bot » d'Alsace Commu) ; null : partout.
export const SALON_BREDELE_ID = "681264407342350379";

// Salon de l'annonce illustrée du Ticket d'Or de Fortune Bredele
// (« 🍻・général » d'Alsace Commu) ; null : pas d'annonce.
export const SALON_ANNONCE_BREDELE_ID = "783659127023992872";

// Rôle du gagnant du Ticket d'Or (« Le bredele d'or » d'Alsace Commu),
// attribué à la main, cité par l'annonce et les Règles ; null : nommé en
// texte (ROLE_BREDELE_OR).
export const ROLE_BREDELE_OR_ID = "1587251552089809159";
export const ROLE_BREDELE_OR = "Bredele d'Or";

// Rôle des vainqueurs de la Carte au trésor (« Chasseur de trésor »
// d'Alsace Commu), donné par Kévina à la révélation publique et retiré aux
// vainqueurs de la partie précédente ; null : nommé en texte
// (ROLE_TRESOR), rien n'est attribué.
export const ROLE_TRESOR_ID = "1584130150579306618";
export const ROLE_TRESOR = "Chasseur de trésor";

// Avant-première de Fortune Bredele (Alsace Commu), avant la bascule de
// Kévina : sur ce serveur, seul /bredele répond ; sur les autres, /bredele
// est refusée, sauf dans le salon de test. null le jour de la bascule.
export const SERVEUR_AVANT_PREMIERE_ID = "679431606078930974";

// Première saison (mois) des jeux sur ce serveur : le script du Boss ignore
// les saisons antérieures (jouées ailleurs, données effacées à la bascule),
// sans rien poster ; la rotation des duels du Boss et celle de la quête du
// mois du passeport partent de là (premier duel de chaque liste). 138 :
// novembre 2026, arrivée du passeport sur La Resistance ; 140 (janvier
// 2027) le jour de la bascule vers Alsace Commu.
export const PREMIERE_SAISON_SERVEUR = 138;
