// ============================================================
// tresorCarte.js — Îles de la Carte au trésor (jeu spécial de 7 jours) :
// 6 × 6 cases (colonnes A à F d'ouest en est, lignes 1 à 6 du nord au sud),
// zones, obstacles, repères et équipage. Trois lieux en rotation d'une partie
// à l'autre (deux îles et le village alsacien de Knacksheim) (`ILES`, `ileSuivante`), mêmes règles et mêmes nombres (6 zones,
// 5 obstacles, 8 repères). Données pures, sans Redis : lues par le
// générateur de parties, les images et les handlers.
// Règles : jeux/docs/jeux-speciaux.md, section « Carte au trésor ».
// ============================================================

export const COLS = "ABCDEF";
export const TAILLE = 6;

// Équipage par défaut : un coffre chacun ; celui de Kévina (dernier) contient
// le trésor. Couleur du pion et de son coffre, émoji rond de la même couleur.
// Un lieu peut renommer les 5 pirates (`equipage` de DONNEES_ILES : clé et
// nom, dans l'ordre de PIRATES) ; couleurs, émojis et Kévina ne changent pas.
export const PIRATES = [
  { cle: "B", nom: "Barbe-à-Papa", couleur: "#3b7be0", emoji: "🔵" },
  { cle: "G", nom: "Gueule-de-Bois", couleur: "#9b59d0", emoji: "🟣" },
  { cle: "T", nom: "Tête-de-Pioche", couleur: "#3fb37f", emoji: "🟢" },
  { cle: "M", nom: "Mal-de-Mer", couleur: "#e8743c", emoji: "🟠" },
  { cle: "R", nom: "Rhum-Arrangé", couleur: "#e04848", emoji: "🔴" },
  { cle: "K", nom: "Kévina", couleur: "#f2c230", emoji: "🟡" },
];
export const K = PIRATES.length - 1;
export const NB_PIRATES = PIRATES.length;
// Ordre d'affichage aux joueurs (menus, listes) : alphabétique. L'ordre de
// PIRATES, lui, ne change jamais : il indexe les pions et les solutions stockés.
const ordreAlphabetique = (pirates) => pirates.map((_, i) => i).sort((a, b) => pirates[a].nom.localeCompare(pirates[b].nom, "fr"));
export const ORDRE_AFFICHAGE = ordreAlphabetique(PIRATES);

// ── Géométrie (case = index 0..35, ligne × 6 + colonne), commune aux îles ──
export const ligne = (i) => Math.floor(i / TAILLE);
export const col = (i) => i % TAILLE;
export const nomCase = (i) => COLS[col(i)] + (ligne(i) + 1);
export const indexDe = (nom) => (Number(nom[1]) - 1) * TAILLE + COLS.indexOf(nom[0]);
export const estCase = (i) => Number.isInteger(i) && i >= 0 && i < TAILLE * TAILLE;

// ── Îles ──────────────────────────────────────────────────────────
// zonesGrille : ligne 1 (nord) en premier, une lettre par zone (propre à
// l'île). obstacles : on n'y creuse pas (ils servent aussi de repères « à
// côté de »). reperes : sur des cases où l'on peut creuser. sur / aCote :
// tournures des indices ; nomsObstacles : refus d'un placement.
const DONNEES_ILES = {
  tropicale: {
    nom: "l'île tropicale",
    emoji: "🌴",
    ou: "sur l'île tropicale",
    lieu: "sur l'île",
    bord: "au bord de l'île",
    zonesGrille: ["FFFJJJ", "FFJJJM", "RRVVMM", "RRVVMM", "PRVPPM", "PPPPPP"],
    zones: {
      F: { nom: "Falaises", dans: "dans les falaises" },
      J: { nom: "Jungle", dans: "dans la jungle" },
      V: { nom: "Village", dans: "dans le village" },
      M: { nom: "Marais", dans: "dans le marais" },
      R: { nom: "Ruines", dans: "dans les ruines" },
      P: { nom: "Plage", dans: "sur la plage" },
    },
    obstacles: { B1: "rocher", E1: "cascade", D3: "puits", F4: "sables", A6: "rocher" },
    nomsObstacles: { rocher: "un rocher", cascade: "la cascade", puits: "le puits", sables: "les sables mouvants" },
    // Liste des obstacles dans les Règles
    obstaclesRegles: "rocher, cascade, puits, sables mouvants",
    // Liste des repères dans les Règles (on peut creuser dessous)
    reperesRegles: "canon, palmier, crâne, tonneaux, statue, épave",
    reperes: { C1: "canon", C2: "palmier", A3: "crane", C4: "tonneaux", B5: "statue", E5: "palmier", B6: "palmier", F6: "epave" },
    sur: {
      canon: "au pied du canon",
      palmier: "au pied d'un palmier",
      crane: "sous le crâne",
      tonneaux: "au milieu des tonneaux",
      statue: "au pied de la statue",
      epave: "sous l'épave",
    },
    aCote: {
      canon: "à côté du canon",
      palmier: "à côté d'un palmier",
      crane: "à côté du crâne",
      tonneaux: "à côté des tonneaux",
      statue: "à côté de la statue",
      epave: "à côté de l'épave",
      rocher: "à côté d'un rocher",
      cascade: "à côté de la cascade",
      puits: "à côté du puits",
      sables: "à côté des sables mouvants",
    },
  },
  hantee: {
    nom: "l'île hantée",
    emoji: "👻",
    ou: "sur l'île hantée",
    lieu: "sur l'île",
    bord: "au bord de l'île",
    zonesGrille: ["OOOHCC", "OOHHCC", "GHHBBC", "GGBBBC", "GGQBQQ", "GQQQQQ"],
    zones: {
      O: { nom: "Grotte", dans: "dans la grotte" },
      H: { nom: "Manoir", dans: "dans le manoir" },
      C: { nom: "Cimetière", dans: "dans le cimetière" },
      G: { nom: "Mangrove", dans: "dans la mangrove" },
      B: { nom: "Bayou", dans: "dans le bayou" },
      Q: { nom: "Crique", dans: "dans la crique" },
    },
    obstacles: { F1: "tombe", B2: "brume", A4: "arbre", D4: "sables", E5: "brume" },
    nomsObstacles: { tombe: "une tombe ouverte", brume: "une nappe de brume", arbre: "un arbre mort", sables: "les sables mouvants" },
    obstaclesRegles: "tombe ouverte, nappe de brume, arbre mort, sables mouvants",
    reperesRegles: "chaudron, cloche, cercueil, corbeau, saule, épouvantail, lanterne",
    reperes: { B1: "chaudron", D1: "cloche", F3: "cercueil", C3: "corbeau", E3: "saule", B5: "epouvantail", A6: "saule", D6: "lanterne" },
    sur: {
      chaudron: "sous le chaudron",
      cloche: "sous la cloche",
      cercueil: "sous le cercueil",
      corbeau: "sous le corbeau",
      saule: "au pied d'un saule",
      epouvantail: "au pied de l'épouvantail",
      lanterne: "au pied de la lanterne",
    },
    aCote: {
      chaudron: "à côté du chaudron",
      cloche: "à côté de la cloche",
      cercueil: "à côté du cercueil",
      corbeau: "à côté du corbeau",
      saule: "à côté d'un saule",
      epouvantail: "à côté de l'épouvantail",
      lanterne: "à côté de la lanterne",
      tombe: "à côté de la tombe ouverte",
      brume: "à côté d'une nappe de brume",
      arbre: "à côté d'un arbre mort",
      sables: "à côté des sables mouvants",
    },
  },
  knacksheim: {
    nom: "le village de Knacksheim",
    emoji: "🥨",
    ou: "dans le village de Knacksheim",
    lieu: "dans le village",
    bord: "au bord du village",
    zonesGrille: ["FFCCVV", "FFCCVV", "FPPPVV", "RPPPHH", "RRPHHH", "RRRHHH"],
    zones: {
      F: { nom: "Forêt", dans: "dans la forêt" },
      C: { nom: "Château", dans: "dans le château" },
      V: { nom: "Vignoble", dans: "dans le vignoble" },
      P: { nom: "Place", dans: "sur la place" },
      R: { nom: "Ried", dans: "dans le Ried" },
      H: { nom: "Champs", dans: "dans les champs" },
    },
    equipage: [["H", "Hans"], ["S", "Seppele"], ["F", "Fritz"], ["C", "Chean-Luc"], ["L", "Liesel"]],
    obstacles: { B1: "rocher", D1: "rocher", F2: "pressoir", C4: "fontaine", A5: "lavoir" },
    nomsObstacles: { rocher: "un rocher de grès", pressoir: "le pressoir", fontaine: "la fontaine", lavoir: "le lavoir" },
    obstaclesRegles: "rocher de grès, pressoir, fontaine, lavoir",
    reperesRegles: "sapin, église, mât de la cigogne, tonneaux, calvaire, pommier, charrette",
    reperes: { A2: "sapin", C1: "sapin", D3: "eglise", B4: "cigogne", E3: "tonneaux", E5: "calvaire", F6: "charrette", B6: "pommier" },
    sur: {
      sapin: "au pied d'un sapin",
      eglise: "au pied de l'église",
      cigogne: "au pied du mât de la cigogne",
      tonneaux: "au milieu des tonneaux",
      calvaire: "au pied du calvaire",
      charrette: "sous la charrette",
      pommier: "au pied du pommier",
    },
    aCote: {
      sapin: "à côté d'un sapin",
      eglise: "à côté de l'église",
      cigogne: "à côté du mât de la cigogne",
      tonneaux: "à côté des tonneaux",
      calvaire: "à côté du calvaire",
      charrette: "à côté de la charrette",
      pommier: "à côté du pommier",
      rocher: "à côté d'un rocher",
      pressoir: "à côté du pressoir",
      fontaine: "à côté de la fontaine",
      lavoir: "à côté du lavoir",
    },
  },
};

// Ordre de rotation : une partie sur chaque île à tour de rôle
export const ILES = Object.keys(DONNEES_ILES);
export const ILE_DEFAUT = ILES[0];
export const estIle = (id) => Object.hasOwn(DONNEES_ILES, String(id));
// Premier lieu quand aucune partie n'a encore été jouée (Redis vide, comme
// après la migration vers Alsace Commu) : le village alsacien. L'île par
// défaut (images sans paramètre, repli) reste l'île tropicale.
export const PREMIER_LIEU = "knacksheim";
export const ileSuivante = (derniere) => (estIle(derniere) ? ILES[(ILES.indexOf(derniere) + 1) % ILES.length] : PREMIER_LIEU);

// Carte d'une île avec ses fonctions (id inconnu ou absent : île par défaut)
const cache = new Map();
export function carteIle(id) {
  const cle = estIle(id) ? id : ILE_DEFAUT;
  if (cache.has(cle)) return cache.get(cle);
  const d = DONNEES_ILES[cle];
  const zoneDe = (i) => d.zonesGrille[ligne(i)][col(i)];
  const obstacleDe = (i) => d.obstacles[nomCase(i)] ?? null;
  const estCreusable = (i) => estCase(i) && !obstacleDe(i);
  const pirates = d.equipage ? PIRATES.map((p, i) => (i === K ? p : { ...p, cle: d.equipage[i][0], nom: d.equipage[i][1] })) : PIRATES;
  const carte = Object.freeze({
    id: cle,
    ...d,
    pirates,
    ordreAffichage: ordreAlphabetique(pirates),
    zoneDe,
    obstacleDe,
    estCreusable,
    repereDe: (i) => d.reperes[nomCase(i)] ?? null,
    creusables: [...Array(TAILLE * TAILLE).keys()].filter(estCreusable),
  });
  cache.set(cle, carte);
  return carte;
}
