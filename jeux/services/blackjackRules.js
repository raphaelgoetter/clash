// ============================================================
// blackjackRules.js — Règles pures du Blackjack (Blackjack Duel) : tirage
// des cartes, valeur d'une main, Croupier, issue face au Croupier, barème,
// classement. Aucun I/O : testé unitairement (blackjackRules.test.js).
//
// ⚠️ Sabot virtuel PAR JOUEUR (pas un deck de 52 cartes partagé qui
// s'épuiserait) : chaque tirage est un rang uniforme parmi les 13
// (probabilité 4/52 = 1/13 chacun, identique à un vrai deck), rejoué à
// l'infini. Un deck partagé imposerait un ordre de tirage entre joueurs
// concurrents, sans bénéfice réel.
// ============================================================

// ── Cartes ──

const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS = ["♠️", "♥️", "♦️", "♣️"];
const FACE_VALUES = { A: 11, J: 10, Q: 10, K: 10 };

function rankValue(rank) {
  return FACE_VALUES[rank] ?? Number(rank);
}

// Rang uniforme parmi les 13 (chacun a exactement 4 exemplaires sur 52,
// donc 4/52 = 1/13 — un tirage uniforme du rang reproduit fidèlement la
// probabilité d'un vrai deck sans avoir à modéliser les 52 cartes une à
// une). La couleur, elle, est purement cosmétique (aucun impact sur le
// score) et tirée indépendamment.
export function drawCard(rng = Math.random) {
  const rank = RANKS[Math.floor(rng() * RANKS.length)];
  const suit = SUITS[Math.floor(rng() * SUITS.length)];
  return { rank, suit, value: rankValue(rank) };
}

function cardSignature(card) {
  return `${card.rank}${card.suit}`;
}

// Comme drawCard, mais exclut les cartes (rang+couleur EXACTS) déjà
// présentes dans la main — un rang qui revient est normal (4 exemplaires
// sur 52, voir drawCard ci-dessus), mais la carte identique (ex. deux As de
// Pique) n'existe qu'en un seul exemplaire dans un vrai deck. Le tirage du
// RANG reste uniforme (aucun rang n'est exclu, seule la combinaison
// rang+couleur déjà vue est réessayée) — la distribution des rangs n'est
// donc pas affectée par ce garde-fou. `attempts` borné : filet de sécurité
// théorique, jamais atteint en pratique (52 combinaisons possibles pour une
// main d'une poignée de cartes).
export function drawUniqueCard(existingCards, rng = Math.random) {
  const used = new Set(existingCards.map(cardSignature));
  let card;
  let attempts = 0;
  do {
    card = drawCard(rng);
    attempts += 1;
  } while (used.has(cardSignature(card)) && attempts < 100);
  return card;
}

// As compté à 11 par défaut, ramené à 1 tant que le total dépasse 21 et
// qu'il reste un As encore compté à 11 ("main dure" une fois tous les As
// ramenés à 1, ou s'il n'y en a aucun).
export function computeHandValue(cards) {
  let total = cards.reduce((sum, c) => sum + c.value, 0);
  let acesAsEleven = cards.filter((c) => c.rank === "A").length;
  while (total > 21 && acesAsEleven > 0) {
    total -= 10;
    acesAsEleven -= 1;
  }
  return total;
}

// ── Règles officielles (Croupier, Blackjack naturel, Doubler) ──────────
// Simulées avant adoption : jeux/outils/blackjack-simulation/simulation.mjs.

// Blackjack naturel : 21 avec les 2 cartes de départ (jamais après Doubler,
// qui ajoute une 3ᵉ carte).
export function isNatural(cards) {
  return Array.isArray(cards) && cards.length === 2 && computeHandValue(cards) === 21;
}

// Croupier officiel : 2 cartes (la première visible, la seconde cachée),
// puis il pioche jusqu'à 17 et reste sur tout 17, souple compris. Sa main
// est tirée en entier à l'ouverture (sabot infini, indépendant des joueurs)
// et dévoilée après les joueurs. Il peut dépasser 21.
export function dealerPlay(rng = Math.random) {
  const cards = [drawCard(rng)];
  cards.push(drawUniqueCard(cards, rng));
  while (computeHandValue(cards) < 17) cards.push(drawUniqueCard(cards, rng));
  return { cards, score: computeHandValue(cards) };
}

export function dealerHasNatural(dealer) {
  return Boolean(dealer) && isNatural(dealer.cards);
}

// Issue d'une main face au Croupier : `blackjack` (naturel du joueur seul),
// `win`, `push` ou `lose`. Un dépassement du joueur perd toujours, même si
// le Croupier dépasse aussi. Naturel contre naturel : égalité.
export function compareToDealer(hand, dealer) {
  if (hand.status === "bust" || hand.score > 21) return "lose";
  const joueurNaturel = isNatural(hand.cards) && !hand.double;
  const croupierNaturel = dealerHasNatural(dealer);
  if (joueurNaturel && croupierNaturel) return "push";
  if (joueurNaturel) return "blackjack";
  if (croupierNaturel) return "lose";
  if (dealer.score > 21 || hand.score > dealer.score) return "win";
  if (hand.score === dealer.score) return "push";
  return "lose";
}

// Barème : victoire 2, égalité 1 (une égalité ne compte pas comme une
// défaite), Blackjack naturel 3 (le « paie 3 pour 2 »), défaite 0. Une main
// doublée compte double (victoire 4, égalité 2).
export function pointsForResult(result, double = false) {
  const base = { blackjack: 3, win: 2, push: 1 }[result] ?? 0;
  return double ? base * 2 : base;
}

// Main de départ : 2 cartes. Elle s'arrête d'office sur un 21, ou si le
// Croupier a un Blackjack (il le vérifie avant que les joueurs jouent :
// aucune décision ne changerait l'issue). `dealer` null en 1v1.
export function dealHand(username, dealer, rng = Math.random) {
  const first = drawCard(rng);
  const cards = [first, drawUniqueCard([first], rng)];
  const score = computeHandValue(cards);
  const status = score === 21 || dealerHasNatural(dealer) ? "stand" : "en_cours";
  return { cards, score, status, username };
}

// Doubler : seulement sur les 2 cartes de départ.
export function canDouble(hand) {
  return hand.status === "en_cours" && hand.cards.length === 2 && !hand.double;
}

// Action sur une main en cours : `piocher`, `arreter` ou `doubler` (une
// seule carte de plus, puis la main s'arrête ; points doublés). Pure.
export function applyHandAction(hand, action, rng = Math.random) {
  if (action === "arreter") return { ...hand, status: "stand" };
  if (action === "doubler" && !canDouble(hand)) return hand;
  const cards = [...hand.cards, drawUniqueCard(hand.cards, rng)];
  const score = computeHandValue(cards);
  const double = action === "doubler" || Boolean(hand.double);
  const status = score > 21 ? "bust" : action === "doubler" || score === 21 ? "stand" : "en_cours";
  return { ...hand, cards, score, status, ...(double ? { double: true } : {}) };
}

// Résout toutes les mains d'une manche face à la main du Croupier. Une main
// encore "en_cours" à la clôture est figée sur son score courant plutôt
// qu'ignorée : un joueur qui a commencé sa main est jugé sur ce qu'il a.
// Fonction pure (aucun I/O).
export function resolveDay(hands, dealer) {
  return Object.entries(hands).map(([discordId, hand]) => {
    const finalStatus = hand.status === "en_cours" ? "stand" : hand.status;
    const result = compareToDealer({ ...hand, status: finalStatus }, dealer);
    return {
      discordId,
      username: hand.username,
      cards: hand.cards,
      score: hand.score,
      status: finalStatus,
      result,
      ...(hand.double ? { double: true } : {}),
    };
  });
}

// Classement trié par points décroissants — les usernames stockés ne sont
// qu'un repli d'affichage (voir resolveDisplayName côté handler), jamais la
// source de vérité du pseudo actuel.
//
// À points égaux, départage facultatif par nombre de cartes piochées
// (`cardsDrawn`) : moins de cartes piochées = mieux classé.
export function buildRanking(points, usernames = {}, cardsDrawn = {}) {
  return Object.entries(points)
    .map(([discordId, score]) => ({
      discordId,
      username: usernames[discordId] || null,
      points: score,
      cards: cardsDrawn[discordId] ?? 0,
    }))
    .sort((a, b) => b.points - a.points || a.cards - b.cards);
}
