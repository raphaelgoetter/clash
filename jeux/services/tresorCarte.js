// ============================================================
// tresorCarte.js — Carte de la Carte au trésor (jeu spécial de 7 jours) :
// île de 6 × 6 cases (colonnes A à F d'ouest en est, lignes 1 à 6 du nord au
// sud), zones, obstacles, repères et équipage. Données pures, sans Redis :
// lues par le générateur de parties, les images et les handlers.
// Règles : jeux/docs/jeux-speciaux.md, section « Carte au trésor ».
// ============================================================

export const COLS = "ABCDEF";
export const TAILLE = 6;

// Zones, ligne 1 (nord) en premier
export const ZONES_GRILLE = ["FFFJJJ", "FFJJJM", "RRVVMM", "RRVVMM", "PRVPPM", "PPPPPP"];
export const ZONES = {
  F: { nom: "Falaises", dans: "dans les falaises" },
  J: { nom: "Jungle", dans: "dans la jungle" },
  V: { nom: "Village", dans: "dans le village" },
  M: { nom: "Marais", dans: "dans le marais" },
  R: { nom: "Ruines", dans: "dans les ruines" },
  P: { nom: "Plage", dans: "sur la plage" },
};

// Obstacles : on n'y creuse pas (ils servent aussi de repères « à côté de »)
export const OBSTACLES = { B1: "rocher", E1: "cascade", D3: "puits", F4: "sables", A6: "rocher" };
export const NOMS_OBSTACLES = { rocher: "un rocher", cascade: "la cascade", puits: "le puits", sables: "les sables mouvants" };
// Repères sur des cases où l'on peut creuser
export const REPERES = { C1: "canon", C2: "palmier", A3: "crane", C4: "tonneaux", B5: "statue", E5: "palmier", B6: "palmier", F6: "epave" };

// Équipage : un coffre chacun ; celui de Kévina (dernier) contient le trésor.
// Couleur du pion et de son coffre, émoji rond de la même couleur.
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

// ── Géométrie (case = index 0..35, ligne × 6 + colonne) ───────────
export const ligne = (i) => Math.floor(i / TAILLE);
export const col = (i) => i % TAILLE;
export const nomCase = (i) => COLS[col(i)] + (ligne(i) + 1);
export const indexDe = (nom) => (Number(nom[1]) - 1) * TAILLE + COLS.indexOf(nom[0]);
export const zoneDe = (i) => ZONES_GRILLE[ligne(i)][col(i)];
export const obstacleDe = (i) => OBSTACLES[nomCase(i)] ?? null;
export const estCreusable = (i) => Number.isInteger(i) && i >= 0 && i < TAILLE * TAILLE && !obstacleDe(i);
export const CREUSABLES = [...Array(TAILLE * TAILLE).keys()].filter(estCreusable);
