// ============================================================
// recordsDuels.js — Records du mois des duels à la demande (voir « Records
// du mois » dans jeux/docs/duels.md) : record contre Kévina (ou solo), une
// entrée par format (5 et 10 manches) ou difficulté (Petit Bac).
//
// Lu par /mini-jeux (bloc des duels) et par le récap hebdomadaire
// (recapSemaine.js). À tenir à jour à chaque ajout ou archivage de duel.
// ============================================================

import * as blackjackDuelSvc from "./blackjackDuel.js";
import * as gobeletDuelSvc from "./gobeletDuel.js";
import * as grilleDuelSvc from "./grilleDuel.js";
import * as quatreDuelSvc from "./quatreDuel.js";
import * as puntoDuelSvc from "./puntoDuel.js";
import * as friseDuelSvc from "./friseDuel.js";
import * as potatoDuelSvc from "./potatoDuel.js";
import * as bacDuelSvc from "./bacDuel.js";
import * as penduDuelSvc from "./penduDuel.js";

// `nom` : nom du duel affiché ; `precision` : format ou difficulté, affiché
// entre parenthèses ; `lire(now)` : record du mois de `now` ({ discordId,
// username, points | serie, at }) ou null.
export const RECORDS_DUELS = [
  { commande: "/blackjack", nom: "Blackjack", precision: "5 manches", lire: (now) => blackjackDuelSvc.lireHighScore(5, now) },
  { commande: "/blackjack", nom: "Blackjack", precision: "10 manches", lire: (now) => blackjackDuelSvc.lireHighScore(10, now) },
  { commande: "/gobelet", nom: "Gobelet", precision: "5 manches", lire: (now) => gobeletDuelSvc.lireHighScore(5, now) },
  { commande: "/gobelet", nom: "Gobelet", precision: "10 manches", lire: (now) => gobeletDuelSvc.lireHighScore(10, now) },
  { commande: "/bang", nom: "Bang!", lire: (now) => grilleDuelSvc.lireRecord("bot", now) },
  { commande: "/quatre", nom: "Quatre à la suite", lire: (now) => quatreDuelSvc.lireRecord("bot", now) },
  { commande: "/punto", nom: "Punto", lire: (now) => puntoDuelSvc.lireRecord("bot", now) },
  { commande: "/frise", nom: "Frise", lire: (now) => friseDuelSvc.lireRecord("bot", now) },
  { commande: "/potato", nom: "Potato", lire: (now) => potatoDuelSvc.lireRecord("bot", now) },
  { commande: "/bac", nom: "Petit Bac", precision: "normal", lire: (now) => bacDuelSvc.lireRecord("bot", "normal", now) },
  { commande: "/bac", nom: "Petit Bac", precision: "difficile", lire: (now) => bacDuelSvc.lireRecord("bot", "difficile", now) },
  { commande: "/pendu", nom: "Pendu", lire: (now) => penduDuelSvc.lireRecord("solo", now) },
];

/** Records du mois de `now`, dans l'ordre de RECORDS_DUELS : [{ ...entrée,
 * record }] (record null s'il n'y en a pas ou s'il est illisible). */
export async function lireRecordsDuels(now = new Date()) {
  return Promise.all(
    RECORDS_DUELS.map(async (entree) => ({
      ...entree,
      // Un record illisible ne doit pas casser l'appelant.
      record: await entree.lire(now).catch(() => null),
    })),
  );
}
