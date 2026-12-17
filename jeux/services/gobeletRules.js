// ============================================================
// gobeletRules.js — Règles pures du Gobelet (Gobelet Duel), dés façon
// Yahtzee : tirage et relance des dés, combinaisons, barème, Joker, choix de
// la combinaison, résolution d'une manche, classement. Aucun I/O : testé
// unitairement (gobeletRules.test.js).
// ============================================================

// ── Dés ──

export function rollDie(rng = Math.random) {
  return 1 + Math.floor(rng() * 6);
}

export function rollDice(n = 5, rng = Math.random) {
  return Array.from({ length: n }, () => rollDie(rng));
}

// Relance uniquement les dés non conservés (kept[i] === false) — les dés
// conservés gardent exactement leur valeur courante.
export function rerollKept(dice, kept, rng = Math.random) {
  return dice.map((value, i) => (kept[i] ? value : rollDie(rng)));
}

function diceCounts(dice) {
  const byValue = {};
  for (const d of dice) byValue[d] = (byValue[d] || 0) + 1;
  return Object.values(byValue).sort((a, b) => b - a);
}

function sameCounts(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function sortedUniqueValues(dice) {
  return [...new Set(dice)].sort((a, b) => a - b);
}

// Petite Suite : 4 valeurs CONSÉCUTIVES parmi
// les 5 dés (les autres dés sont libres, doublons compris) — pas
// nécessairement les 5 dés eux-mêmes. Seules 3 suites de 4 sont possibles
// avec des dés à 6 faces.
const SMALL_STRAIGHTS = [
  [1, 2, 3, 4],
  [2, 3, 4, 5],
  [3, 4, 5, 6],
];

function containsRun(uniqueSet, run) {
  return run.every((v) => uniqueSet.has(v));
}

// Barème complet, par ordre croissant de valeur — source unique pour le
// calcul (computeBestCombination) ET l'affichage des règles
// (formatBaremeLines), pour que les deux ne divergent jamais.
// `description` est affichée entre parenthèses dans les règles.
// Valeurs calibrées sur la partie complète en jeu optimal (Joker compris) :
// une combinaison plus facile est marquée au moins aussi souvent qu'une plus
// difficile (voir jeux/docs/duels.md).
export const COMBINATIONS = [
  { label: "Double quelconque", description: "2 dés identiques", points: 10 },
  { label: "Brelan", description: "3 dés identiques", points: 20 },
  { label: "Petite Suite", description: "4 dés qui se suivent", points: 25 },
  { label: "Tout différent", description: "5 dés différents", points: 25 },
  { label: "Pairs", description: "5 dés pairs", points: 30 },
  { label: "Impairs", description: "5 dés impairs", points: 30 },
  { label: "Full", description: "3 + 2", points: 35 },
  { label: "Carré", description: "4 dés identiques", points: 40 },
  { label: "Grande Suite", description: "5 dés qui se suivent", points: 40 },
  { label: "Somme ≤ 7", description: null, points: 50 },
  { label: "Somme ≥ 28", description: null, points: 50 },
  { label: "Gobelet", description: "5 dés identiques", points: 60 },
];

export const NO_COMBINATION = "Aucune combinaison";

// Joker (façon "Chance" du Yahtzee) : vaut la somme des 5 dés (5 à 30 pts,
// il peut battre les petites combinaisons), une seule fois par partie, et
// n'est retenu QUE si aucune autre combinaison n'est libre — sinon il serait consommé dès la 1ʳᵉ manche. Hors de
// COMBINATIONS car sa valeur est variable. Jamais proposé par Valider
// (option retenue : le bouton reste réservé aux vraies combinaisons, le
// Joker ne s'applique qu'à la fin des 3 tirages ou à la clôture).
export const JOKER = "Joker";

const POINTS_BY_LABEL = Object.fromEntries(
  COMBINATIONS.map((c) => [c.label, c.points]),
);

// Ordre de priorité utilisé UNIQUEMENT pour départager l'étiquette retenue
// en cas d'égalité de points entre deux catégories applicables au même
// résultat (le score retenu, lui, est toujours le maximum — voir
// computeBestCombination) — n'affecte jamais les points gagnés. À égalité,
// la plus rare est consommée en premier (Tout différent avant Petite Suite, par exemple).
const CATEGORY_PRIORITY = [
  "Gobelet",
  "Somme ≥ 28",
  "Somme ≤ 7",
  "Grande Suite",
  "Carré",
  "Full",
  "Pairs",
  "Impairs",
  "Tout différent",
  "Petite Suite",
  "Brelan",
  "Double quelconque",
];

// Lignes du barème pour l'embed Règles du duel.
export function formatBaremeLines() {
  return [
    `🎲 ${NO_COMBINATION} (ou combinaison déjà réalisée) : 0 pt`,
    `🃏 ${JOKER} (une fois par partie, à choisir dans la liste) : somme des 5 dés`,
    ...COMBINATIONS.map(
      (c) =>
        `🎯 ${c.label}${c.description ? ` (${c.description})` : ""} : ${c.points} pts`,
    ),
  ];
}

// Toutes les catégories présentes dans les dés, sans tenir compte de celles
// déjà réalisées. Les motifs "au moins N dés identiques" (Double, Brelan,
// Carré) acceptent plus de N dés : un Carré contient aussi un Brelan et un
// Double — indispensable avec la règle d'unicité, pour qu'un
// joueur ayant déjà réalisé Carré puisse encore marquer son Brelan avec
// les mêmes dés. Le Full reste strict (exactement 3 + 2).
export function listMatchingCombinations(dice) {
  const sum = dice.reduce((total, d) => total + d, 0);
  const counts = diceCounts(dice);
  const maxCount = counts[0];
  const uniqueSorted = sortedUniqueValues(dice);
  const uniqueSet = new Set(dice);

  const labels = [];
  if (maxCount >= 2) labels.push("Double quelconque");
  if (maxCount >= 3) labels.push("Brelan");
  if (maxCount >= 4) labels.push("Carré");
  // 4 valeurs consécutives présentes parmi les dés (les autres dés sont
  // libres, doublons compris).
  if (SMALL_STRAIGHTS.some((run) => containsRun(uniqueSet, run)))
    labels.push("Petite Suite");
  if (sameCounts(counts, [3, 2])) labels.push("Full");
  if (dice.every((d) => d % 2 === 0)) labels.push("Pairs");
  if (dice.every((d) => d % 2 === 1)) labels.push("Impairs");
  // 5 valeurs distinctes, consécutives ou non (une Grande Suite en est aussi une).
  if (uniqueSorted.length === 5) labels.push("Tout différent");
  if (sum <= 7) labels.push("Somme ≤ 7");
  if (sum >= 28) labels.push("Somme ≥ 28");
  // 5 valeurs distinctes consécutives (seules 1-2-3-4-5 et 2-3-4-5-6 sont
  // possibles avec des dés à 6 faces).
  if (uniqueSorted.length === 5 && uniqueSorted[4] - uniqueSorted[0] === 4)
    labels.push("Grande Suite");
  if (maxCount === 5) labels.push("Gobelet");
  return labels;
}

// Barème (voir jeux/docs/duels.md) : on retient la catégorie la plus
// valorisée parmi celles présentes dans les dés ET pas encore réalisées par
// le joueur lors des manches précédentes (`used`) : chaque combinaison ne
// rapporte qu'une seule fois par partie. Si toutes les catégories présentes
// sont déjà réalisées (ou si aucune n'est présente) : "Aucune combinaison",
// 0 pt. Filet de sécurité : le Joker
// (voir JOKER), tant qu'il est libre et que `allowJoker` est vrai — faux
// pour le bouton Valider.
export function computeBestCombination(dice, used = [], { allowJoker = true } = {}) {
  const usedSet = new Set(used);
  const available = listMatchingCombinations(dice).filter(
    (label) => !usedSet.has(label),
  );
  if (available.length === 0) {
    if (allowJoker && !usedSet.has(JOKER)) {
      return { category: JOKER, points: dice.reduce((total, d) => total + d, 0) };
    }
    return { category: NO_COMBINATION, points: 0 };
  }

  let best = available[0];
  for (const label of available) {
    const diff = POINTS_BY_LABEL[label] - POINTS_BY_LABEL[best];
    if (
      diff > 0 ||
      (diff === 0 &&
        CATEGORY_PRIORITY.indexOf(label) < CATEGORY_PRIORITY.indexOf(best))
    ) {
      best = label;
    }
  }
  return { category: best, points: POINTS_BY_LABEL[best] };
}

// Choix de la combinaison : toutes les combinaisons libres
// présentes dans les dés, plus le Joker s'il est encore libre (valeur =
// somme des dés), de la plus payante à la moins payante. Le joueur choisit
// celle à retenir dans un select dès qu'il y en a au moins deux, par
// exemple pour garder une grosse combinaison pour une autre manche.
export function listChoices(dice, used = []) {
  const usedSet = new Set(used);
  const choices = listMatchingCombinations(dice)
    .filter((label) => !usedSet.has(label))
    .map((label) => ({ category: label, points: POINTS_BY_LABEL[label] }));
  if (!usedSet.has(JOKER)) {
    choices.push({ category: JOKER, points: dice.reduce((total, d) => total + d, 0) });
  }
  // Tri stable : à points égaux, les vraies combinaisons (priorité
  // CATEGORY_PRIORITY) passent avant le Joker.
  const rank = (c) =>
    c.category === JOKER ? CATEGORY_PRIORITY.length : CATEGORY_PRIORITY.indexOf(c.category);
  return choices.sort((a, b) => b.points - a.points || rank(a) - rank(b));
}

// Fin de main (3ᵉ tirage ou Valider) : avec au moins deux choix possibles,
// la main passe en statut "choix" (le joueur choisit dans le select) ;
// sinon elle est figée sur l'unique choix, ou "Aucune combinaison". Une
// main encore en "choix" à la clôture est résolue par resolveJour() comme
// une main en cours (combinaison la plus payante, Joker en dernier recours).
export function finishHand(hand, used = []) {
  const choices = listChoices(hand.dice, used);
  if (choices.length >= 2) {
    return { ...hand, status: "choix", category: null, points: null };
  }
  const { category, points } = choices[0] ?? { category: NO_COMBINATION, points: 0 };
  return { ...hand, status: "termine", category, points };
}

// Combinaison choisie dans le select : null si elle ne fait pas (ou plus)
// partie des choix possibles (clic sur un ancien message, par exemple).
export function pickChoice(hand, used, category) {
  if (hand.status !== "choix") return null;
  const choice = listChoices(hand.dice, used).find((c) => c.category === category);
  return choice ? { ...hand, status: "termine", ...choice } : null;
}

// Ajoute la catégorie retenue à la liste des combinaisons réalisées
// (pure). "Aucune combinaison" n'est jamais "consommée".
export function withUsedCategory(used, category) {
  if (!category || category === NO_COMBINATION || used.includes(category))
    return used;
  return [...used, category];
}

// Résout toutes les mains d'une manche. Une main encore "en_cours" (ou en
// attente de choix, statut "choix") à la clôture est figée sur les dés
// courants plutôt qu'ignorée : un joueur qui a commencé sa main est jugé sur
// ce qu'il a. Fonction pure (aucun I/O).
//
// `usedByPlayer` ({ discordId: [catégories déjà réalisées] }) ne sert qu'aux
// mains figées ici : une main "termine" porte déjà sa catégorie, calculée
// au moment où le joueur l'a finie.
export function resolveJour(hands, usedByPlayer = {}) {
  return Object.entries(hands).map(([discordId, hand]) => {
    if (hand.status !== "termine") {
      const { category, points } = computeBestCombination(
        hand.dice,
        usedByPlayer[discordId] || [],
      );
      return {
        discordId,
        username: hand.username,
        dice: hand.dice,
        category,
        points,
      };
    }
    return {
      discordId,
      username: hand.username,
      dice: hand.dice,
      category: hand.category,
      points: hand.points,
    };
  });
}

// Classement trié par points décroissants — les usernames stockés ne sont
// qu'un repli d'affichage (voir resolveDisplayName côté handler), jamais la
// source de vérité du pseudo actuel.
export function buildRanking(points, usernames = {}) {
  return Object.entries(points)
    .map(([discordId, score]) => ({
      discordId,
      username: usernames[discordId] || null,
      points: score,
    }))
    .sort((a, b) => b.points - a.points);
}
