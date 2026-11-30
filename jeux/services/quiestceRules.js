// ============================================================
// quiestceRules.js — Règles pures de Qui est-ce ? (jeu spécial de 7 jours) :
// chaque joueur reçoit une carte secrète d'une grille commune, enquête sur
// une cible qu'il choisit (le meneur est proposé) en posant une question par
// jour (parmi les 3 questions du jour, 4 avec la Loupe), puis l'accuse ; score = cartes
// découvertes moins fois démasqué. Chaque jour, un objet gratuit tiré au
// hasard (offensif contre sa cible ou défensif contre son enquêteur),
// utilisable ou à garder. Aucune I/O : la couche Redis (quiestce.js) lit
// la partie, appelle ces fonctions sous verrou puis réécrit la partie.
//
// Toutes les fonctions modifient la partie reçue en place (la couche Redis
// travaille sur une copie fraîchement désérialisée) ; `rng` injectable pour
// les tests.
//
// ⚠️ Toute modification de règle doit suivre jeux/docs/jeux-speciaux.md (section
// Qui est-ce ?), source de vérité.
// ============================================================

// ── Questions ───────────────────────────────────────────────────────
// Réponses en tranches (décision du 11/10 : avec les valeurs exactes,
// « Élixir ? » était toujours la meilleure première question). Portée et
// PV ne concernent que les troupes : « sans objet » pour un sort ou un
// bâtiment (données incomplètes pour ces cartes dans cardNames.json).

const RARETES = { common: "commune", rare: "rare", epic: "épique", legendary: "légendaire ou champion", champion: "légendaire ou champion" };
const TYPES = { troop: "troupe terrestre", flying: "troupe aérienne", spell: "sort", building: "bâtiment" };
const FAMILLES = { human: "humain", goblin: "gobelin", skeleton: "squelette", minion: "gargouille" };
const SANS_OBJET = "sans objet (sort ou bâtiment)";

const estTroupe = (c) => c.type === "troop" || c.type === "flying";

export const QUESTIONS = {
  rarete: { nom: "Rareté", emoji: "💎", valeur: (c) => RARETES[c.rarity] },
  elixir: { nom: "Élixir", emoji: "💧", valeur: (c) => (c.elixir <= 2 ? "1 ou 2" : c.elixir === 3 ? "3" : c.elixir === 4 ? "4" : "5 ou plus") },
  type: { nom: "Type", emoji: "🧩", valeur: (c) => TYPES[c.type] },
  portee: { nom: "Portée", emoji: "🏹", valeur: (c) => (!estTroupe(c) ? SANS_OBJET : c.range.kind === "ranged" ? "distance" : "mêlée") },
  famille: { nom: "Famille", emoji: "👪", valeur: (c) => FAMILLES[c.family] || "aucune" },
  pv: { nom: "Points de vie", emoji: "❤️", valeur: (c) => (!estTroupe(c) ? SANS_OBJET : c.hp < 500 ? "moins de 500" : c.hp <= 1500 ? "500 à 1500" : "plus de 1500") },
};
export const QIDS = Object.keys(QUESTIONS);

// Carte jouable : coût connu, et PV/portée renseignés pour les troupes
// (les troupes sans ces données, même après completerCartes(), sont
// écartées, voir jeux/docs/jeux-speciaux.md).
export function carteEligible(c) {
  if (c.elixir == null || !TYPES[c.type] || !RARETES[c.rarity]) return false;
  return !estTroupe(c) || (c.hp != null && !!c.range?.kind);
}

// Complète les troupes sans PV ni portée dans cardNames.json avec la table
// `complements` de quiestce.json (wiki Clash Royale, niveau Tournament
// Standard) : utilisée par Qui est-ce ? seulement, cardNames.json n'est pas
// modifié (ces valeurs doubles ou variables en avaient été exclues pour La
// Juste Carte, voir jeux/scripts/generateCardStats.js).
export function completerCartes(cartesData, complements = {}) {
  return cartesData.map((c) => {
    const comp = complements[c.cardKey];
    if (!comp || (c.hp != null && c.range?.kind)) return c;
    return { ...c, hp: c.hp ?? comp.hp, range: c.range?.kind ? c.range : { kind: comp.portee } };
  });
}

export function profil(c) {
  return Object.fromEntries(QIDS.map((q) => [q, QUESTIONS[q].valeur(c)]));
}

const signature = (p) => QIDS.map((q) => p[q]).join("|");

// ── Utilitaires ─────────────────────────────────────────────────────

const JOURNAL_MAX = 1000;

function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Journal : { j, k, s, v, c, ids, … } pour un événement public (rédigé à
// l'affichage par texteJournal()), { j, t, p } pour une note privée.
// Les entrées cruciales (démasquages, Déguisement) figurent sur le message
// officiel ; le bouton Journal montre à chacun ce qui le concerne.
function noter(partie, k, { s = null, v = null, ids = null, crucial = false, ...donnees } = {}) {
  journaliser(partie, { j: partie.numeroJour ?? 1, k, s, v, ...donnees, c: crucial, ids: ids ?? [s, v].filter(Boolean) });
}

function prive(partie, id, texte) {
  journaliser(partie, { j: partie.numeroJour ?? 1, t: texte, p: id });
}

function journaliser(partie, entree) {
  partie.journal.push(entree);
  if (partie.journal.length > JOURNAL_MAX) partie.journal.splice(0, partie.journal.length - JOURNAL_MAX);
}

function bilanVide() {
  return { demasquages: [], deguisements: 0, brouillards: 0, desamorcages: 0, erreurs: 0, questions: 0 };
}

function bilan(partie) {
  partie.jour ??= bilanVide();
  return partie.jour;
}

export function nomCarte(partie, cardKey) {
  return partie.cartes?.[cardKey]?.nom ?? cardKey;
}

// ── Partie et joueurs ───────────────────────────────────────────────

export function creerPartie() {
  return { demarree: false, grille: [], cartes: {}, joueurs: {}, journal: [], numeroJour: 1, seq: 0, termine: false, jour: bilanVide(), veille: null };
}

function nouvelleEnquete() {
  return { infos: {}, ordre: [], sources: {}, posees: 0, eliminees: [] };
}

function nouveauJoueur(username, arrivee) {
  return {
    username: username || "?",
    arrivee,
    carte: null,
    cible: null,
    enquete: nouvelleEnquete(),
    // Joueurs démasqués et carte qu'ils avaient alors (un Déguisement
    // ultérieur ne change pas ce que l'enquêteur sait)
    demasques: [],
    cartesConnues: [],
    nbDemasque: 0,
    // Bonus d'efficacité cumulés et jours de survie (non démasqué)
    bonus: 0,
    survie: 0,
    demasqueJour: false,
    erreurs: 0,
    seqScore: 0,
    objets: [],
    // Caractéristiques connues de la carte d'autres joueurs (Miroir), ajoutées
    // à l'enquête si l'un d'eux devient la cible
    renseignements: {},
    questionsJour: 0,
    loupe: false,
    accusationsJour: 0,
    // Accusations du jour sur la cible actuelle, et cible visée par une
    // Double accusation (valable pour cette cible seulement), dont la
    // première accusation ratée est gratuite
    accusationsCible: 0,
    doubleCible: null,
    doubleGratuite: false,
    objetJour: false,
    objetRecuJour: false,
    brouillard: false,
    miroir: false,
    bouclier: false,
    // A fait une action ce jour-là (question, accusation, objet ou choix de
    // cible) : condition du bonus de survie (décision du 13/10)
    actifJour: false,
    // Points des cartes découvertes et malus des démasquages, cumulés avec
    // le barème en vigueur au moment du démasquage
    pointsCartes: 0,
    malus: 0,
    // Cartes quittées par Déguisement, de la plus ancienne à la plus
    // récente (révélées au classement final)
    anciennesCartes: [],
  };
}

export function nbInscrits(partie) {
  return Object.keys(partie.joueurs).length;
}

// Inscription pendant la fenêtre d'inscription (bouton S'inscrire), dans la
// limite de `effectif_max` : sans carte, la carte et la première cible sont
// attribuées par demarrer(). Plus aucune arrivée une fois la partie lancée.
export function inscrire(partie, id, username, { config }) {
  if (partie.joueurs[id]) return { joueur: partie.joueurs[id] };
  if (partie.demarree) return { erreur: "inscriptions" };
  if (nbInscrits(partie) >= config.effectif_max) return { erreur: "complet" };
  partie.joueurs[id] = nouveauJoueur(username, nbInscrits(partie));
  return { joueur: partie.joueurs[id], nouveau: true };
}

// Désinscription, possible jusqu'au lancement ; les ordres d'arrivée
// suivants sont recalés.
export function desinscrire(partie, id) {
  const j = partie.joueurs[id];
  if (!j) return { erreur: "pasInscrit" };
  if (partie.demarree) return { erreur: "inscriptions" };
  delete partie.joueurs[id];
  for (const autre of Object.values(partie.joueurs)) if (autre.arrivee > j.arrivee) autre.arrivee -= 1;
  return { ok: true };
}

// Tirage de la grille : `taille` cartes éligibles, une seule par profil de
// réponses (sinon deux « jumelles » seraient indiscernables), avec au moins
// 4 sorts, 2 bâtiments, 3 troupes aériennes et 1 ou 2 champions.
export function tirerGrille(cartesData, taille, rng = Math.random) {
  const eligibles = cartesData.filter(carteEligible);
  let meilleure = null;
  for (let essai = 0; essai < 400; essai++) {
    const vues = new Set();
    const grille = [];
    for (const c of shuffle(eligibles, rng)) {
      const sig = signature(profil(c));
      if (vues.has(sig)) continue;
      vues.add(sig);
      grille.push(c);
      if (grille.length >= taille) break;
    }
    const n = (t) => grille.filter((c) => c.type === t).length;
    const champions = grille.filter((c) => c.rarity === "champion").length;
    if (n("spell") >= 4 && n("building") >= 2 && n("flying") >= 3 && champions >= 1 && champions <= 2) return grille;
    meilleure ??= grille;
  }
  return meilleure;
}

// Jour 1 : grille tirée (`taille_grille` cartes, au moins une par joueur),
// une carte secrète par joueur, et première cible attribuée en cercle
// (chacun enquête sur le suivant : un seul enquêteur par cible, sans paire
// qui enquête l'un sur l'autre).
export function demarrer(partie, { config, cartesData, rng = Math.random }) {
  const ids = shuffle(Object.keys(partie.joueurs), rng);
  const taille = Math.max(config.taille_grille, ids.length);
  const grille = tirerGrille(cartesData, taille, rng);
  partie.grille = grille.map((c) => c.cardKey);
  partie.cartes = Object.fromEntries(grille.map((c) => [c.cardKey, { nom: c.fr, profil: profil(c) }]));
  const pioche = shuffle(partie.grille, rng);
  ids.forEach((id, i) => {
    partie.joueurs[id].carte = pioche[i] ?? null;
  });
  partie.demarree = true;
  if (ids.length > 1) ids.forEach((id, i) => assignerCible(partie, id, ids[(i + 1) % ids.length], { config, rng }));
  return partie;
}

// Cartes de la grille que personne n'a, hors cartes déjà découvertes par
// un enquêteur (sinon un Déguisement pourrait tomber sur une carte qu'un
// enquêteur barre à juste titre de sa fiche).
export function cartesLibres(partie) {
  const prises = new Set(Object.values(partie.joueurs).flatMap((j) => [j.carte, ...j.cartesConnues]));
  return partie.grille.filter((k) => !prises.has(k));
}

// ── Cibles ──────────────────────────────────────────────────────────

export function enqueteurs(partie, cibleId) {
  return Object.entries(partie.joueurs).filter(([, j]) => j.cible === cibleId).map(([id]) => id);
}

// Cibles possibles : au plus `enqueteurs_max` enquêteurs par cible, jamais un
// joueur déjà démasqué par cet enquêteur (il connaît sa carte). Triées du
// meneur au dernier (points, puis cartes découvertes, puis arrivée) : la
// première est proposée par défaut (décision du 12/10 : démasquer le
// meneur lui retire un point, rattrapage naturel).
export function ciblesDisponibles(partie, id, { config, sauf = null }) {
  const moi = partie.joueurs[id];
  return Object.entries(partie.joueurs)
    .filter(([cid, j]) => cid !== id && cid !== sauf && j.carte && !moi.demasques.includes(cid) && enqueteurs(partie, cid).length < config.enqueteurs_max)
    .sort(([, a], [, b]) => points(b) - points(a) || b.demasques.length - a.demasques.length || a.arrivee - b.arrivee)
    .map(([cid]) => cid);
}

// Cible choisie par le joueur (décision du 12/10, après un essai de tirage
// au sort) : seulement sans cible (après un démasquage), parmi les cibles
// disponibles.
export function choisirCible(partie, id, cibleId, { config, rng = Math.random }) {
  const moi = partie.joueurs[id];
  if (partie.termine) return { erreur: "termine" };
  if (!moi?.carte) return { erreur: "inconnu" };
  if (moi.cible) return { erreur: "dejaCible" };
  if (!ciblesDisponibles(partie, id, { config }).includes(cibleId)) return { erreur: "cible" };
  const depart = assignerCible(partie, id, cibleId, { config, rng });
  moi.actifJour = true;
  noter(partie, "cible", { s: id, v: cibleId });
  return { cible: cibleId, depart };
}

// Nouvelle cible : enquête neuve, renseignements du Miroir sur ce joueur,
// puis l'indice de départ (décision du 11/10) : une
// caractéristique de la carte tirée au hasard parmi celles encore
// inconnues, de préférence hors des questions du jour (sinon il retirerait
// une des 3 questions proposées). Renvoie l'indice { q, valeur }.
function assignerCible(partie, id, cibleId, { config, rng }) {
  const moi = partie.joueurs[id];
  moi.cible = cibleId;
  moi.accusationsCible = 0;
  moi.enquete = nouvelleEnquete();
  for (const [q, valeur] of Object.entries(moi.renseignements?.[cibleId] ?? {})) ajouterInfo(moi.enquete, q, valeur, "miroir");
  return donnerIndice(partie, id, { config, rng });
}

function donnerIndice(partie, id, { config, rng }) {
  const moi = partie.joueurs[id];
  const inconnues = QIDS.filter((q) => !(q in moi.enquete.infos));
  if (!inconnues.length) return null;
  const base = config.pool[String(partie.numeroJour)] ?? [];
  const avecLoupe = [...base, config.pool_loupe?.[String(partie.numeroJour)]].filter(Boolean);
  const horsTout = inconnues.filter((q) => !avecLoupe.includes(q));
  const horsBase = inconnues.filter((q) => !base.includes(q));
  const tirage = horsTout.length ? horsTout : horsBase.length ? horsBase : inconnues;
  const q = tirage[Math.floor(rng() * tirage.length)];
  const cible = partie.joueurs[moi.cible];
  const valeur = partie.cartes[cible.carte].profil[q];
  ajouterInfo(moi.enquete, q, valeur, "depart");
  return { q, valeur };
}

function ajouterInfo(enquete, q, valeur, source) {
  if (q in enquete.infos) return false;
  enquete.infos[q] = valeur;
  enquete.ordre.push(q);
  enquete.sources[q] = source;
  return true;
}

// ── Début de journée d'un joueur ────────────────────────────────────

// À la première action du jour : un objet gratuit tiré au hasard (si la
// réserve n'est pas pleine). Renvoie { objetRecu }.
export function debutAction(partie, id, { config, rng = Math.random }) {
  const moi = partie.joueurs[id];
  const r = { objetRecu: null };
  if (!partie.demarree || partie.termine || !moi?.carte) return r;
  if (!moi.objetRecuJour) {
    moi.objetRecuJour = true;
    if (moi.objets.length < config.inventaire_max) {
      r.objetRecu = tirerObjet(config, rng);
      compter(stats(moi).recus, r.objetRecu);
      // Pas de note au journal : seuls les objets utilisés y figurent
      moi.objets.push(r.objetRecu);
    }
  }
  return r;
}

function tirerObjet(config, rng) {
  const entrees = Object.entries(config.tirage_objets);
  const total = entrees.reduce((a, [, p]) => a + p, 0);
  let x = rng() * total;
  for (const [o, p] of entrees) {
    if ((x -= p) < 0) return o;
  }
  return entrees.at(-1)[0];
}

// ── Enquête ─────────────────────────────────────────────────────────

// Cartes encore possibles pour la cible : compatibles avec les réponses
// connues, hors sa propre carte, les cartes déjà découvertes (chaque carte
// n'appartient qu'à un joueur) et les accusations ratées.
export function candidats(partie, id) {
  const moi = partie.joueurs[id];
  if (!moi?.cible) return [];
  const connues = new Set([moi.carte, ...moi.cartesConnues]);
  const { infos, eliminees } = moi.enquete;
  return partie.grille.filter(
    (k) => !connues.has(k) && !eliminees.includes(k) && Object.entries(infos).every(([q, v]) => partie.cartes[k].profil[q] === v),
  );
}

// Questions du jour encore utiles sur la cible : les 3 de base, plus la
// question Loupe du jour (`pool_loupe`) si la Loupe est active ; si elles
// sont toutes connues, n'importe quelle autre question (décision du 11/10).
export function questionsDuJour(partie, { config, loupe = false }) {
  const jour = String(partie.numeroJour);
  const base = config.pool[jour] ?? QIDS;
  return loupe && config.pool_loupe?.[jour] ? [...base, config.pool_loupe[jour]] : base;
}

export function questionsPossibles(partie, id, { config }) {
  const moi = partie.joueurs[id];
  if (!moi?.cible) return [];
  const inconnues = (liste) => liste.filter((q) => !(q in moi.enquete.infos));
  const duJour = inconnues(questionsDuJour(partie, { config, loupe: moi.loupe }));
  return duJour.length ? duJour : inconnues(QIDS);
}

export function questionsRestantes(j, config) {
  return config.questions_par_jour - (j.questionsJour ?? 0);
}

// Question sur la cible ; sous Brouillard, la question est perdue sans
// réponse.
export function poser(partie, id, q, { config }) {
  const moi = partie.joueurs[id];
  if (partie.termine) return { erreur: "termine" };
  if (!moi?.cible) return { erreur: "sansCible" };
  if (questionsRestantes(moi, config) < 1) return { erreur: "plafondQuestion" };
  if (!questionsPossibles(partie, id, { config }).includes(q)) return { erreur: "question" };
  const cible = partie.joueurs[moi.cible];
  moi.questionsJour += 1;
  moi.actifJour = true;
  bilan(partie).questions += 1;
  // Miroir (secret) : la cible apprend la même caractéristique de la carte
  // de son enquêteur
  if (cible.miroir) {
    cible.miroir = false;
    const reflet = partie.cartes[moi.carte].profil[q];
    cible.renseignements[id] = { ...(cible.renseignements[id] ?? {}), [q]: reflet };
    if (cible.cible === id) ajouterInfo(cible.enquete, q, reflet, "miroir");
    prive(partie, moi.cible, `🪞 Miroir : **${moi.username}** t'a interrogé (${QUESTIONS[q].nom.toLowerCase()}). Sa carte : ${QUESTIONS[q].nom.toLowerCase()} **${reflet}**.`);
  }
  if (cible.brouillard) {
    stats(moi).brouillees += 1;
    return { q, brouille: true };
  }
  const valeur = partie.cartes[cible.carte].profil[q];
  ajouterInfo(moi.enquete, q, valeur, "question");
  moi.enquete.posees += 1;
  return { q, valeur };
}

// Une accusation par jour (deux avec la Double accusation). Juste : une
// carte découverte (+`points_carte`), la cible est démasquée
// (-`malus_demasque` pour elle, décision du 13/10), le
// enquêteur choisit sa prochaine cible. Fausse : la carte est barrée
// (accusation ratée comptée dans le départage), gratuite les
// `erreur_gratuite_jours` premiers jours, -`malus_erreur` ensuite. Sous Brouillard (option
// `brouillard_bloque_accusation`), aucune accusation possible.
// Une accusation par jour, toutes cibles confondues ; avec une Double
// accusation sur la cible actuelle, deux accusations sur elle, même si une
// accusation a déjà été faite plus tôt dans la journée sur une autre cible
// (décision du 12/10). Sous Double accusation, la première accusation ratée
// sur cette cible ne coûte aucun point.
export function accusationsRestantes(j) {
  if (j.cible && j.doubleCible === j.cible) return 2 - (j.accusationsCible ?? 0);
  return 1 - (j.accusationsJour ?? 0);
}

export function accuser(partie, id, cardKey, { config, rng = Math.random }) {
  const moi = partie.joueurs[id];
  if (partie.termine) return { erreur: "termine" };
  if (!moi?.cible) return { erreur: "sansCible" };
  if (accusationsRestantes(moi) < 1) return { erreur: "plafondAccusation" };
  const possibles = candidats(partie, id);
  if (!possibles.includes(cardKey)) return { erreur: "carte" };
  const cibleId = moi.cible;
  const cible = partie.joueurs[cibleId];
  // Option `brouillard_bloque_accusation` : le Brouillard protège aussi des accusations
  if (cible.brouillard && config.brouillard_bloque_accusation) return { erreur: "brouillard" };
  moi.accusationsJour += 1;
  moi.accusationsCible = (moi.accusationsCible ?? 0) + 1;
  moi.actifJour = true;
  if (cible.carte !== cardKey) {
    moi.erreurs += 1;
    if (possibles.length === 2) stats(moi).pileFacePerdus += 1;
    moi.enquete.eliminees.push(cardKey);
    bilan(partie).erreurs += 1;
    const doubleGratuite = moi.doubleGratuite && moi.doubleCible === cibleId;
    if (doubleGratuite) moi.doubleGratuite = false;
    const malus = !doubleGratuite && (partie.numeroJour ?? 1) > (config.erreur_gratuite_jours ?? 0) ? (config.malus_erreur ?? 0) : 0;
    moi.malus = (moi.malus ?? 0) + malus;
    return { correct: false, malus };
  }
  // Bonus d'efficacité (décision du 12/10, `bonus_efficacite` : +3 avec 1
  // indice connu, +2 avec 2, +1 avec 3, indice de départ compris)
  const nbIndices = Math.max(1, moi.enquete.ordre.length);
  const bonus = config.bonus_efficacite?.[nbIndices - 1] ?? 0;
  moi.bonus = (moi.bonus ?? 0) + bonus;
  partie.seq = (partie.seq ?? 0) + 1;
  moi.seqScore = partie.seq;
  moi.demasques.push(cibleId);
  if (possibles.length === 2) stats(moi).pileFaceGagnes += 1;
  // Plus beau coup : démasquage avec le plus de cartes encore possibles
  if (possibles.length > (partie.coup?.n ?? 0)) partie.coup = { s: id, v: cibleId, n: possibles.length, j: partie.numeroJour ?? 1 };
  moi.pointsCartes = (moi.pointsCartes ?? 0) + (config.points_carte ?? 1);
  moi.cartesConnues.push(cardKey);
  moi.cible = null;
  moi.enquete = nouvelleEnquete();
  cible.nbDemasque += 1;
  // Bouclier (secret) : ce démasquage ne coûte aucun point à la cible
  if (cible.bouclier) {
    cible.bouclier = false;
    prive(partie, cibleId, `🛡️ Bouclier : **${moi.username}** t'a démasqué, mais tu ne perds aucun point.`);
  } else cible.malus = (cible.malus ?? 0) + (config.malus_demasque ?? 1);
  cible.demasqueJour = true;
  bilan(partie).demasquages.push({ s: id, v: cibleId });
  noter(partie, "demasque", { s: id, v: cibleId, crucial: true });
  prive(partie, id, `🎯 Tu as démasqué **${cible.username}** : ${nomCarte(partie, cardKey)}.`);
  // `objet_demasquage` : un objet gagné à chaque démasquage (dans la limite
  // de la réserve)
  let objetGagne = null;
  if (config.objet_demasquage && moi.objets.length < config.inventaire_max) {
    objetGagne = tirerObjet(config, rng);
    moi.objets.push(objetGagne);
    compter(stats(moi).recus, objetGagne);
  }
  return { correct: true, cible: cibleId, points: config.points_carte ?? 1, bonus, nbIndices, objetGagne };
}

// ── Objets ──────────────────────────────────────────────────────────
// Un objet gratuit par jour (debutAction), gardé en réserve jusqu'à
// `inventaire_max`, plus un par démasquage (`objet_demasquage`) ;
// `objets_par_jour` utilisés par jour au plus (0 = sans limite). Offensifs contre sa
// cible, défensifs contre son enquêteur (décision du 12/10).

export const OBJETS = {
  loupe: { nom: "Loupe", emoji: "🔍", famille: "offensif", effet: "Débloque une 4e question au choix aujourd'hui." },
  double: { nom: "Double accusation", emoji: "🎯", famille: "offensif", effet: "Deux accusations aujourd'hui sur ta cible actuelle, la première ratée ne coûte rien." },
  ecoute: { nom: "Écoute", emoji: "🎧", famille: "offensif", effet: "Te révèle un indice sur ta cible que son autre enquêteur connaît et toi non, s'il y en a un." },
  desamorcage: { nom: "Désamorçage", emoji: "🧨", famille: "offensif", effet: "Coupe la défense active de ta cible, sinon détruit un objet défensif de sa réserve." },
  brouillard: { nom: "Brouillard", emoji: "🌫️", famille: "defensif", effet: "Jusqu'à la clôture, questions sans réponse et accusations impossibles contre toi." },
  deguisement: { nom: "Déguisement", emoji: "🎭", famille: "defensif", effet: "Change ta carte contre une carte libre : tes enquêteurs perdent leurs indices." },
  miroir: { nom: "Miroir", emoji: "🪞", famille: "defensif", effet: "Secret : la prochaine question sur toi te révèle la même caractéristique de ton enquêteur." },
  bouclier: { nom: "Bouclier", emoji: "🛡️", famille: "defensif", effet: "Secret : jusqu'à la clôture, le prochain démasquage ne te coûte aucun point." },
};

export const DEFENSIFS = Object.keys(OBJETS).filter((o) => OBJETS[o].famille === "defensif");

// Utilisable ? { ok } ou { ok: false, raison }.
export function etatObjet(partie, id, objet, { config }) {
  const moi = partie.joueurs[id];
  if (!moi.objets.includes(objet)) return { ok: false, raison: "pasEnReserve" };
  // `objets_par_jour` : plafond d'objets utilisés par jour (0 = sans limite)
  const parJour = config.objets_par_jour ?? 1;
  if (parJour > 0 && (moi.objetsJour ?? (moi.objetJour ? 1 : 0)) >= parJour) return { ok: false, raison: "objetJour" };
  if (OBJETS[objet].famille === "offensif" && !moi.cible) return { ok: false, raison: "sansCible" };
  if (objet === "loupe" && moi.loupe) return { ok: false, raison: "dejaActif" };
  if (objet === "double" && moi.doubleCible === moi.cible) return { ok: false, raison: "dejaActif" };
  if (objet === "double" && (moi.accusationsCible ?? 0) >= 2) return { ok: false, raison: "accusationsFaites" };
  if (objet === "loupe" && questionsRestantes(moi, config) < 1) return { ok: false, raison: "questionPosee" };
  if (objet === "brouillard" && moi.brouillard) return { ok: false, raison: "dejaActif" };
  if (objet === "miroir" && moi.miroir) return { ok: false, raison: "dejaActif" };
  if (objet === "bouclier" && moi.bouclier) return { ok: false, raison: "dejaActif" };
  if (objet === "deguisement" && !cartesLibres(partie).length) return { ok: false, raison: "aucuneCarteLibre" };
  return { ok: true };
}

export function utiliserObjet(partie, id, objet, { config, rng = Math.random }) {
  const moi = partie.joueurs[id];
  if (partie.termine) return { erreur: "termine" };
  if (!moi?.carte || !OBJETS[objet]) return { erreur: "objet" };
  const etat = etatObjet(partie, id, objet, { config });
  if (!etat.ok) return { erreur: etat.raison };
  moi.objets.splice(moi.objets.indexOf(objet), 1);
  moi.objetJour = true;
  moi.objetsJour = (moi.objetsJour ?? 0) + 1;
  compter(stats(moi).utilises, objet);
  moi.actifJour = true;

  if (objet === "loupe") {
    moi.loupe = true;
    const q = config.pool_loupe?.[String(partie.numeroJour)];
    prive(partie, id, `🔍 Loupe : 4e question débloquée aujourd'hui (${QUESTIONS[q]?.nom ?? "?"}).`);
    return { objet, q };
  }
  if (objet === "double") {
    moi.doubleCible = moi.cible;
    moi.doubleGratuite = true;
    prive(partie, id, `🎯 Double accusation : deux accusations aujourd'hui sur **${partie.joueurs[moi.cible].username}**, la première ratée ne coûte rien.`);
    return { objet, cible: moi.cible };
  }
  // Écoute (secrète, utilisable même sans rival : à chacun de vérifier) :
  // un indice sur la cible connu de son autre enquêteur et pas de soi,
  // tiré au hasard ; rien si personne d'autre n'enquête ou s'il n'en sait
  // pas plus. Le rival n'est pas prévenu.
  if (objet === "ecoute") {
    const cible = partie.joueurs[moi.cible];
    const rivalId = enqueteurs(partie, moi.cible).find((h) => h !== id) ?? null;
    const rival = rivalId ? partie.joueurs[rivalId] : null;
    const nouvelles = rival ? rival.enquete.ordre.filter((q) => !(q in moi.enquete.infos)) : [];
    if (!nouvelles.length) {
      prive(partie, id, rival ? `🎧 Écoute : **${rival.username}** n'en sait pas plus que toi sur **${cible.username}**.` : `🎧 Écoute : personne d'autre n'enquête sur **${cible.username}**.`);
      return { objet, cible: moi.cible, rival: rivalId, q: null };
    }
    const q = nouvelles[Math.floor(rng() * nouvelles.length)];
    const valeur = rival.enquete.infos[q];
    ajouterInfo(moi.enquete, q, valeur, "ecoute");
    prive(partie, id, `🎧 Écoute (via **${rival.username}**) : ${QUESTIONS[q].nom.toLowerCase()} de la carte de **${cible.username}** : **${valeur}**.`);
    return { objet, cible: moi.cible, rival: rivalId, q, valeur };
  }
  if (objet === "desamorcage") {
    const cible = partie.joueurs[moi.cible];
    let detruit = null;
    if (cible.brouillard) {
      cible.brouillard = false;
      detruit = "brouillard";
    } else if (cible.miroir) {
      cible.miroir = false;
      detruit = "miroir";
    } else if (cible.bouclier) {
      cible.bouclier = false;
      detruit = "bouclier";
    } else {
      const defensifs = cible.objets.filter((o) => DEFENSIFS.includes(o));
      if (defensifs.length) {
        detruit = defensifs[Math.floor(rng() * defensifs.length)];
        cible.objets.splice(cible.objets.indexOf(detruit), 1);
      }
    }
    bilan(partie).desamorcages += 1;
    // L'auteur (et la victime d'une destruction) ont leur note privée : pas
    // d'entrée en double dans leur Journal
    noter(partie, "desamorcage", { s: id, v: moi.cible, objet: detruit, ids: detruit ? [] : [moi.cible] });
    prive(partie, id, detruit ? `🧨 Désamorçage : tu détruis le ${OBJETS[detruit].nom} de **${cible.username}**.` : `🧨 Désamorçage : **${cible.username}** n'avait rien à désamorcer.`);
    if (detruit) prive(partie, moi.cible, `🧨 **${moi.username}** a détruit ton ${OBJETS[detruit].nom} !`);
    return { objet, cible: moi.cible, detruit };
  }
  if (objet === "brouillard") {
    moi.brouillard = true;
    bilan(partie).brouillards += 1;
    noter(partie, "brouillard", { s: id });
    return { objet };
  }
  if (objet === "miroir") {
    moi.miroir = true;
    prive(partie, id, "🪞 Miroir posé (secret) jusqu'à la clôture.");
    return { objet };
  }
  if (objet === "bouclier") {
    moi.bouclier = true;
    prive(partie, id, "🛡️ Bouclier levé (secret) jusqu'à la clôture.");
    return { objet };
  }
  // Déguisement : nouvelle carte libre ; indices des enquêteurs et
  // renseignements du Miroir sur l'ancienne carte devenus faux
  const libres = cartesLibres(partie);
  const ancienne = moi.carte;
  moi.anciennesCartes = [...(moi.anciennesCartes ?? []), ancienne];
  moi.carte = libres[Math.floor(rng() * libres.length)];
  for (const j of Object.values(partie.joueurs)) delete j.renseignements?.[id];
  const victimes = enqueteurs(partie, id);
  for (const hid of victimes) partie.joueurs[hid].enquete = nouvelleEnquete();
  bilan(partie).deguisements += 1;
  noter(partie, "deguisement", { s: id, ids: [id, ...victimes], crucial: true });
  prive(partie, id, `🎭 Déguisement : ta carte ${nomCarte(partie, ancienne)} devient **${nomCarte(partie, moi.carte)}**.`);
  return { objet, carte: moi.carte, enqueteurs: victimes.length };
}

// ── Clôture et classement ───────────────────────────────────────────

// Clôture du jour : +`bonus_survie_jour` pour chaque joueur non démasqué
// ce jour-là (décision du 12/10) et qui a joué ce jour-là (décision du
// 13/10 : un inscrit absent ne marque rien) ; compteurs quotidiens,
// Brouillard, Miroir et Bouclier remis à zéro.
export function cloturer(partie, { config = {}, avatarsBots = {} } = {}) {
  // Inscrits n'ayant rien fait de la journée (bilan public du lendemain)
  bilan(partie).absents = Object.entries(partie.joueurs)
    .filter(([, j]) => j.carte && !j.actifJour)
    .map(([cid]) => cid);
  bilan(partie).remplacements = remplacerAbsents(partie, bilan(partie).absents, { config, avatarsBots });
  // Joueurs passifs du jour et leur cible (compte-rendu : jours sans jouer,
  // cibles épargnées) : absents, et bots remplaçants déjà en place
  (partie.passifs ??= []).push({
    absents: Object.fromEntries(bilan(partie).absents.map((cid) => [cid, partie.joueurs[cid].cible ?? null])),
    bots: Object.fromEntries(Object.entries(partie.joueurs).filter(([cid, j]) => j.carte && j.bot && !bilan(partie).absents.includes(cid)).map(([cid, j]) => [cid, j.cible ?? null])),
  });
  for (const j of Object.values(partie.joueurs)) {
    if (j.carte && j.actifJour && !j.demasqueJour) j.survie = (j.survie ?? 0) + (config.bonus_survie_jour ?? 0);
    j.demasqueJour = false;
    j.actifJour = false;
    j.questionsJour = 0;
    j.loupe = false;
    j.accusationsJour = 0;
    j.accusationsCible = 0;
    j.doubleCible = null;
    j.doubleGratuite = false;
    j.objetJour = false;
    j.objetsJour = 0;
    j.objetRecuJour = false;
    j.brouillard = false;
    j.miroir = false;
    j.bouclier = false;
  }
  // Points de chacun au soir de chaque jour (déroulé du compte-rendu)
  (partie.soirs ??= []).push(Object.fromEntries(Object.entries(partie.joueurs).filter(([, j]) => j.carte).map(([cid, j]) => [cid, points(j)])));
  partie.veille = bilan(partie);
  partie.jour = bilanVide();
  partie.numeroJour = (partie.numeroJour ?? 1) + 1;
}

// ── Bots remplaçants ────────────────────────────────────────────────
// Un joueur absent `absences_avant_remplacement` clôtures de suite est
// repris par un bot de `bots_remplacants` (s'il en reste un libre) : même
// identifiant, carte, cible, enquête et points ; pseudo « Kévina (bot) ».
// Avatar : `avatarsBots[nom]` (« id/hash », avatar Discord de Kévina), sinon
// la créature Clay fixe du rang du bot (clay-01, clay-02…).
// L'humain ne peut plus jouer ; son score de manche est figé au moment du
// remplacement (`pointsRemplacement`). Renvoie [{ id, ancien, nouveau }].
function remplacerAbsents(partie, absents, { config, avatarsBots = {} }) {
  const seuil = config.absences_avant_remplacement ?? 0;
  const remplacements = [];
  if (!seuil) return remplacements;
  const pris = new Set(Object.values(partie.joueurs).map((j) => j.bot).filter(Boolean));
  for (const [id, j] of Object.entries(partie.joueurs)) {
    if (!j.carte || j.bot) continue;
    // Parties lancées avant les bots (sans compteur) : amorcé par les absents
    // de la veille
    const precedent = j.absences ?? (partie.veille?.absents?.includes(id) ? 1 : 0);
    j.absences = absents.includes(id) ? precedent + 1 : 0;
    if (j.absences < seuil) continue;
    const bot = (config.bots_remplacants ?? []).find((b) => !pris.has(b));
    if (!bot) continue;
    pris.add(bot);
    j.bot = bot;
    j.usernameOrigine = j.username;
    j.username = `${bot} (bot)`;
    j.avatar = avatarsBots[bot] ?? `clay-${String(config.bots_remplacants.indexOf(bot) + 1).padStart(2, "0")}`;
    j.pointsRemplacement = points(j);
    remplacements.push({ id, ancien: j.usernameOrigine, nouveau: j.username });
  }
  return remplacements;
}

// Question qui partage le mieux les cartes encore possibles (plus petite
// somme des carrés des groupes de réponses), parmi les questions permises.
function meilleureQuestion(partie, id, { config }) {
  const cands = candidats(partie, id);
  let meilleure = null;
  let score = Infinity;
  for (const q of questionsPossibles(partie, id, { config })) {
    const groupes = {};
    for (const k of cands) groupes[partie.cartes[k].profil[q]] = (groupes[partie.cartes[k].profil[q]] ?? 0) + 1;
    const s = Object.values(groupes).reduce((a, n) => a + n * n, 0);
    if (s < score) [meilleure, score] = [q, s];
  }
  return meilleure;
}

function botChoisitCible(partie, id, { config, rng }) {
  const dispo = ciblesDisponibles(partie, id, { config });
  if (dispo.length) choisirCible(partie, id, dispo[Math.floor(rng() * dispo.length)], { config, rng });
}

// Tour des bots, joué à la clôture avant cloturer() : cible tirée au hasard
// parmi les cibles disponibles (pas le meneur, pour rester neutre), la
// question qui élimine le plus de cartes, une accusation seulement quand il
// ne reste qu'une carte possible (jamais d'accusation ratée). Aucun objet
// utilisé. Toujours compté comme actif (survie).
export function jouerBots(partie, { config, rng = Math.random }) {
  if (!partie.demarree || partie.termine) return;
  for (const [id, j] of Object.entries(partie.joueurs)) {
    if (!j.bot || !j.carte) continue;
    j.actifJour = true;
    if (!j.cible) botChoisitCible(partie, id, { config, rng });
    if (!j.cible) continue;
    if (questionsRestantes(j, config) > 0) {
      const q = meilleureQuestion(partie, id, { config });
      if (q) poser(partie, id, q, { config });
    }
    const cands = candidats(partie, id);
    if (cands.length === 1 && accusationsRestantes(j) > 0 && accuser(partie, id, cands[0], { config, rng }).correct) {
      botChoisitCible(partie, id, { config, rng });
    }
  }
}

// Classement (décisions des 12 et 13/10) : points = points des cartes
// découvertes + bonus d'efficacité + jours de survie - malus des
// démasquages ; puis le plus de cartes découvertes, le moins d'accusations
// ratées, le premier à avoir atteint son total, l'arrivée. Parties
// antérieures au 13/10 (sans `pointsCartes`/`malus`) : 1 point par carte,
// -1 par démasquage.
export function points(j) {
  return (j.pointsCartes ?? j.demasques.length) + (j.bonus ?? 0) + (j.survie ?? 0) - (j.malus ?? j.nbDemasque);
}

export function classement(partie) {
  const pts = points;
  const ordre = Object.entries(partie.joueurs)
    .filter(([, j]) => j.carte)
    .sort(
      ([, a], [, b]) =>
        pts(b) - pts(a) ||
        b.demasques.length - a.demasques.length ||
        a.erreurs - b.erreurs ||
        (a.seqScore || Infinity) - (b.seqScore || Infinity) ||
        a.arrivee - b.arrivee,
    );
  return ordre.map(([discordId, j], i) => ({
    discordId,
    username: j.username,
    rang: i + 1,
    score: pts(j),
    decouvertes: j.demasques.length,
    nbDemasque: j.nbDemasque,
    erreurs: j.erreurs,
    carte: j.carte,
    // Toutes les cartes tenues pendant la partie (Déguisements compris)
    cartes: [...(j.anciennesCartes ?? []), j.carte],
    // Place reprise par un bot : pseudo et score figé de l'humain remplacé
    // (historique de saison)
    ...(j.bot ? { remplace: { username: j.usernameOrigine, score: j.pointsRemplacement ?? 0 } } : {}),
  }));
}

// ── Compte-rendu de fin de partie ───────────────────────────────────
// Statistiques par joueur, tenues dès le Jour 1 : objets reçus (tirage du
// jour et démasquages) et utilisés par type, accusations à 2 cartes
// possibles gagnées et perdues (pile ou face), questions perdues dans un
// Brouillard. `partie.coup` : démasquage réussi avec le plus de cartes
// possibles ; `partie.soirs` : points de chacun à chaque clôture.

export function stats(j) {
  j.stats ??= {};
  j.stats.recus ??= {};
  j.stats.utilises ??= {};
  j.stats.pileFaceGagnes ??= 0;
  j.stats.pileFacePerdus ??= 0;
  j.stats.brouillees ??= 0;
  return j.stats;
}

function compter(table, cle) {
  table[cle] = (table[cle] ?? 0) + 1;
}

const PLURIELS = { loupe: "Loupes", double: "Doubles accusations", desamorcage: "Désamorçages", brouillard: "Brouillards", deguisement: "Déguisements", miroir: "Miroirs", ecoute: "Écoutes", bouclier: "Boucliers" };

// Puissance des objets pour « Main la plus chanceuse », d'après le gain de
// points par utilisation simulé (jeux/outils/quiestce-sim/sim-v2.mjs) :
// Brouillard en tête, puis Bouclier, Double accusation et Écoute.
export const POIDS_CHANCE = { brouillard: 3, deguisement: 2, bouclier: 2, double: 2, ecoute: 2, miroir: 1, loupe: 1, desamorcage: 1 };

export function valeurMain(j) {
  return Object.entries(stats(j).recus).reduce((a, [o, n]) => a + n * (POIDS_CHANCE[o] ?? 0), 0);
}

// Joueur au plus haut `valeur`, seulement s'il est seul en tête et atteint
// `seuil` (sinon rien à raconter)
function record(joueurs, valeur, seuil) {
  const tries = joueurs.map((j) => [j, valeur(j)]).sort((a, b) => b[1] - a[1]);
  if (!tries.length || tries[0][1] < seuil || tries[1]?.[1] === tries[0][1]) return null;
  return { j: tries[0][0], n: tries[0][1] };
}

// Phrases de « La partie en bref » (rebondissements, plus beau coup, plus
// et moins chanceux, intouchables) ; chaque phrase est omise si la donnée
// manque ou ne se démarque pas.
export function compteRendu(partie) {
  const phrases = [];
  const cl = classement(partie);
  const joueurs = Object.values(partie.joueurs).filter((j) => j.carte);
  const nom = (id) => `**${partie.joueurs[id]?.username ?? "?"}**`;
  const soirs = partie.soirs ?? [];
  const w = cl[0]?.discordId;
  if (w && soirs.length) {
    const rang = (soir, id) => 1 + Object.values(soir).filter((x) => x > soir[id]).length;
    const seulEnTete = (soir, id) => rang(soir, id) === 1 && Object.values(soir).filter((x) => x === soir[id]).length === 1;
    const ecart = cl[0].score - (cl[1]?.score ?? 0);
    const fin = ecart === 0 ? ", au départage" : ecart <= 2 ? `, avec ${ecart} pt${ecart > 1 ? "s" : ""} d'avance seulement` : "";
    let depuis = soirs.length;
    while (depuis > 1 && seulEnTete(soirs[depuis - 2], w)) depuis--;
    const pire = soirs.slice(0, -1).map((soir, k) => ({ jour: k + 1, r: rang(soir, w) })).sort((a, b) => b.r - a.r || b.jour - a.jour)[0];
    if (depuis === 1 && seulEnTete(soirs[0], w)) phrases.push(`${nom(w)} a mené de bout en bout${fin}.`);
    else if (pire && pire.r >= 4) phrases.push(`Encore ${pire.r}e au soir du Jour ${pire.jour}, ${nom(w)} a renversé la partie${fin}.`);
    else phrases.push(`${nom(w)} a pris la tête au Jour ${depuis} pour ne plus la lâcher${fin}.`);
    // Changements de meneur (seul en tête) d'un soir à l'autre
    const meneurs = soirs.map((soir) => Object.keys(soir).find((id) => seulEnTete(soir, id)) ?? null).filter(Boolean);
    const changements = meneurs.filter((id, k) => k > 0 && id !== meneurs[k - 1]).length;
    if (changements >= 3) phrases.push(`La tête a changé ${changements} fois de mains.`);
  }
  const c = partie.coup;
  if (c && c.n >= 3) phrases.push(`Plus beau coup : ${nom(c.s)} a démasqué ${nom(c.v)} au Jour ${c.j} avec 1 chance sur ${c.n}.`);
  // Meilleure série : le plus de démasquages sur des jours consécutifs
  // (au moins un par jour), 3 ou plus, détenue par un seul joueur
  const series = Object.keys(partie.joueurs).map((id) => serieDemasquages(partie, id)).filter(Boolean).sort((a, b) => b.n - a.n || a.jours - b.jours);
  const serie = series[0];
  if (serie && serie.n >= 3 && (series[1]?.n !== serie.n || series[1]?.jours !== serie.jours)) {
    phrases.push(`Série la plus chaude : ${nom(serie.id)} a démasqué ${serie.n} fois en ${serie.jours} jour${serie.jours > 1 ? "s" : ""} (${serie.jours > 1 ? `Jours ${serie.debut} à ${serie.debut + serie.jours - 1}` : `Jour ${serie.debut}`}).`);
  }
  // Main la plus chanceuse : objets reçus pondérés par leur puissance
  // (POIDS_CHANCE), citée avec ses 3 objets qui pèsent le plus
  const main = record(joueurs, valeurMain, 6);
  if (main) {
    const objets = Object.entries(stats(main.j).recus)
      .filter(([o, n]) => n > 0 && POIDS_CHANCE[o])
      .sort((a, b) => b[1] * POIDS_CHANCE[b[0]] - a[1] * POIDS_CHANCE[a[0]] || POIDS_CHANCE[b[0]] - POIDS_CHANCE[a[0]])
      .slice(0, 3)
      .map(([o, n]) => `${n} ${n > 1 ? PLURIELS[o] : OBJETS[o].nom}`);
    phrases.push(`Main la plus chanceuse : **${main.j.username}** (${objets.join(", ")}).`);
  }
  const pileFace = record(joueurs, (j) => stats(j).pileFaceGagnes, 2);
  if (pileFace) phrases.push(`**${pileFace.j.username}** a gagné ${pileFace.n} pile ou face (accusations entre 2 cartes).`);
  // Moins chanceux : pile ou face perdus, sinon accusations ratées ;
  // le plus démasqué ; questions perdues dans le Brouillard
  const perdus = record(joueurs, (j) => stats(j).pileFacePerdus, 2);
  const ratees = record(joueurs, (j) => j.erreurs ?? 0, 3);
  if (perdus) phrases.push(`Pas de chance pour **${perdus.j.username}** : ${perdus.n} pile ou face perdus.`);
  else if (ratees) phrases.push(`Pas de chance pour **${ratees.j.username}** : ${ratees.n} accusations ratées.`);
  const proie = record(joueurs, (j) => j.nbDemasque ?? 0, 3);
  if (proie) phrases.push(`Proie favorite : **${proie.j.username}**, démasqué ${proie.n} fois.`);
  const brume = record(joueurs, (j) => stats(j).brouillees, 2);
  if (brume) phrases.push(`**${brume.j.username}** a perdu ${brume.n} questions dans le Brouillard.`);
  const intouchables = joueurs.filter((j) => !j.nbDemasque && (j.survie ?? 0) > 0);
  if (intouchables.length && intouchables.length <= 3) phrases.push(`Jamais démasqué${intouchables.length > 1 ? "s" : ""} : ${intouchables.map((j) => `**${j.username}**`).join(", ")}.`);
  phrases.push(...phrasesPassifs(partie));
  return phrases;
}

// Plus longue série de jours consécutifs avec au moins un démasquage (la
// plus riche en démasquages) : { id, n, jours, debut } ou null.
function serieDemasquages(partie, id) {
  const parJour = {};
  for (const e of partie.journal) if (e.k === "demasque" && e.s === id) parJour[e.j] = (parJour[e.j] ?? 0) + 1;
  let meilleure = null;
  for (const d of Object.keys(parJour).map(Number)) {
    if (parJour[d - 1]) continue;
    let n = 0;
    let f = d;
    for (; parJour[f]; f++) n += parJour[f];
    if (!meilleure || n > meilleure.n || (n === meilleure.n && f - d < meilleure.jours)) meilleure = { id, n, jours: f - d, debut: d };
  }
  return meilleure;
}

// Jours sans jouer de chacun (remplacement par un bot signalé), puis le
// joueur le plus épargné : le plus de jours avec au moins un enquêteur
// passif (absent ou bot), 3 ou plus, détenu par un seul joueur.
function phrasesPassifs(partie) {
  const passifs = partie.passifs ?? [];
  const phrases = [];
  const nomHumain = (id) => partie.joueurs[id]?.usernameOrigine ?? partie.joueurs[id]?.username ?? "?";
  const absences = {};
  for (const jour of passifs) for (const id of Object.keys(jour.absents ?? {})) absences[id] = (absences[id] ?? 0) + 1;
  const absents = Object.entries(absences).sort((a, b) => b[1] - a[1] || nomHumain(a[0]).localeCompare(nomHumain(b[0])));
  if (absents.length) {
    const liste = absents.map(([id, n]) => {
      const bot = partie.joueurs[id]?.bot;
      return `**${nomHumain(id)}** ${n} jour${n > 1 ? "s" : ""}${bot ? ` (puis remplacé par ${bot})` : ""}`;
    });
    phrases.push(`Jours sans jouer : ${liste.join(", ")}.`);
  }
  // Par cible : jours avec un enquêteur passif, et qui (absents puis bots)
  const epargnes = {};
  for (const jour of passifs) {
    const vus = new Set();
    for (const [type, table] of [["absents", jour.absents ?? {}], ["bots", jour.bots ?? {}]]) {
      for (const [id, cible] of Object.entries(table)) {
        if (!cible || !partie.joueurs[cible]?.carte) continue;
        const e = (epargnes[cible] ??= { jours: 0, humains: [], bots: [] });
        if (!vus.has(cible)) {
          vus.add(cible);
          e.jours += 1;
        }
        const qui = type === "bots" ? `${partie.joueurs[id].bot} (bot)` : `**${nomHumain(id)}**`;
        const liste = type === "bots" ? e.bots : e.humains;
        if (!liste.includes(qui)) liste.push(qui);
      }
    }
  }
  const tries = Object.entries(epargnes).sort((a, b) => b[1].jours - a[1].jours);
  const [top, second] = tries;
  if (top && top[1].jours >= 3 && second?.[1].jours !== top[1].jours) {
    const { jours, humains, bots } = top[1];
    const qui = [humains.join(", "), bots.join(", ")].filter(Boolean).join(", puis ");
    phrases.push(`**${partie.joueurs[top[0]].username}** en a profité : un enquêteur inactif sur lui ${jours} jours (${qui}).`);
  }
  return phrases;
}

// ── Journal ─────────────────────────────────────────────────────────

// Texte d'une entrée pour le joueur `moi` (deuxième personne quand l'action
// le concerne), ou pour tous (`moi` = null, message officiel).
export function texteJournal(partie, e, moi = null) {
  if (e.t) return e.t;
  const n = (id) => `**${partie.joueurs[id]?.username ?? "?"}**`;
  const S = n(e.s);
  const V = n(e.v);
  const parMoi = moi != null && e.s === moi;
  const surMoi = moi != null && e.v === moi;
  switch (e.k) {
    case "demasque":
      if (parMoi) return `🎯 Tu as démasqué ${V} !`;
      if (surMoi) return `🎯 ${S} t'a démasqué !`;
      return `🎯 ${S} a démasqué ${V} !`;
    case "desamorcage": {
      const quoi = e.objet ? `détruit le ${OBJETS[e.objet].nom}` : "ne trouve rien à désamorcer";
      if (parMoi) return `🧨 Ton Désamorçage ${quoi} de ${V}.`;
      if (surMoi) return `🧨 Le Désamorçage de ${S} ${quoi} chez toi !`;
      return `🧨 Le Désamorçage de ${S} ${quoi} chez ${V}.`;
    }
    case "deguisement":
      if (parMoi) return "🎭 Tu te déguises : tes enquêteurs perdent leurs indices !";
      if (moi != null && e.ids?.includes(moi)) return `🎭 ${S} s'est déguisé : tes indices sur sa carte sont effacés !`;
      return `🎭 ${S} s'est déguisé : ses enquêteurs perdent leurs indices !`;
    case "brouillard":
      if (parMoi) return "🌫️ Tu t'enveloppes de brouillard jusqu'à la clôture.";
      return `🌫️ ${S} s'enveloppe de brouillard jusqu'à la clôture.`;
    case "cible":
      if (parMoi) return `🎯 Ta nouvelle cible : ${V}.`;
      if (surMoi) return `👀 ${S} te prend pour cible !`;
      return `👀 ${S} prend ${V} pour cible.`;
    default:
      return "";
  }
}
