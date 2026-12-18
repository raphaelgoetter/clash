// ============================================================
// tresorGenerateur.js — Générateur de parties de la Carte au trésor (jeu
// spécial façon Murdoku). Île de 6 × 6 (tresorCarte.js, une île par partie,
// paramètre `ile` de chaque fonction, île par défaut sinon), 5 pirates +
// Kévina, un coffre par ligne et par colonne ; le trésor est le coffre de
// Kévina. Appelé une fois par partie, au passage au Jour 1 (script du cron) :
// ~1 s de calcul, jamais sur un clic.
//
// Deux solveurs :
// - exhaustif : toutes les répartitions possibles (214 560 sur l'île
//   tropicale), filtrées indice par indice
//   (unicité, nombre de solutions restantes) ;
// - par propagation (`deduire`), qui imite un joueur : niveau « logicien »
//   (contraintes entre pirates, sous-ensembles de lignes/colonnes) ou « moyen »
//   (indices directs, exclusion des lignes/colonnes prises, seul candidat
//   d'une ligne ou d'une colonne).
//
// Une partie = `total` indices (14) : les `cible` premiers (11) font baisser
// le nombre de solutions régulièrement et Kévina devient trouvable par le
// logicien pile à l'indice `cible` (Jour 6 matin) ; les suivants sont des
// indices de rattrapage, choisis pour que le joueur « moyen » finisse la carte.
// Simulation : jeux/outils/tresor/simuler.mjs.
// Règles : jeux/docs/jeux-speciaux.md, section « Carte au trésor ».
// ============================================================

import { COLS, PIRATES, K, NB_PIRATES as NP, ligne, col, carteIle } from "./tresorCarte.js";

// Plafond d'usage de chaque type d'indice parmi les indices principaux
const MAX_TYPE = {
  zone: 3,
  pasZone: 2,
  aucun: 2,
  sur: 2,
  aCote: 3,
  ligne: 1,
  colonne: 1,
  nordSud: 2,
  estOuest: 2,
  coin: 1,
  memeZone: 1,
  pasMemeZone: 1,
  bord: 1,
};

// Cases encore possibles pour Kévina, au minimum, après l'indice n (avant l'indice cible)
const MIN_K = (n) => (n <= 8 ? 4 : n === 9 ? 3 : 2);

// ── Géométrie ───────────────────────────────────────────────
const voisins = (i) =>
  [
    [ligne(i) - 1, col(i)],
    [ligne(i) + 1, col(i)],
    [ligne(i), col(i) - 1],
    [ligne(i), col(i) + 1],
  ]
    .filter(([r, c]) => r >= 0 && r < 6 && c >= 0 && c < 6)
    .map(([r, c]) => r * 6 + c);
const auBord = (i) => ligne(i) === 0 || ligne(i) === 5 || col(i) === 0 || col(i) === 5;
const masque = (pred) => Uint8Array.from({ length: 36 }, (_, i) => (pred(i) ? 1 : 0));

// Contexte d'une île : carte, obstacles et solutions (calculées une fois)
const contextes = new Map();
function ctx(ile) {
  const carte = carteIle(ile);
  if (!contextes.has(carte.id)) {
    contextes.set(carte.id, {
      carte,
      obst: new Set([...Array(36).keys()].filter((i) => carte.obstacleDe(i))),
      // Repère ou obstacle d'une case (indices « à côté de »)
      repereDe: (i) => carte.repereDe(i) ?? carte.obstacleDe(i),
      solutions: null,
    });
  }
  return contextes.get(carte.id);
}

// ── Hasard reproductible ────────────────────────────────────
export function mulberry32(graine) {
  // Mélange de la graine : des graines voisines donnent des tirages sans rapport
  let a = Math.imul(graine ^ 0x5bd1e995, 0x9e3779b1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Solveur exhaustif ───────────────────────────────────────
const permutations = (a) =>
  a.length <= 1 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));

// Toutes les répartitions de l'île : S[n * 6 + p] = case du pirate p dans la solution n
export function toutesLesSolutions(ile) {
  const c = ctx(ile);
  if (c.solutions) return c.solutions;
  const placements = permutations([0, 1, 2, 3, 4, 5]).filter((pl) => pl.every((x, r) => !c.obst.has(r * 6 + x)));
  const attributions = permutations([0, 1, 2, 3, 4, 5]);
  const S = new Uint8Array(placements.length * attributions.length * NP);
  let k = 0;
  for (const pl of placements)
    for (const at of attributions) for (let p = 0; p < NP; p++) S[k++] = at[p] * 6 + pl[at[p]];
  c.solutions = S;
  return S;
}

// Test d'un indice sur une solution (S, base = n * 6)
function testeur(ind) {
  if (ind.unaire) {
    const { p, m } = ind.unaire;
    return (S, b) => m[S[b + p]] === 1;
  }
  if (ind.tous) {
    const m = ind.tous;
    return (S, b) => m[S[b]] && m[S[b + 1]] && m[S[b + 2]] && m[S[b + 3]] && m[S[b + 4]] && m[S[b + 5]];
  }
  const { p, q, f } = ind.binaire;
  return (S, b) => f(S[b + p], S[b + q]);
}

function filtrer(reste, test, ile) {
  const S = toutesLesSolutions(ile);
  const out = new Int32Array(reste.length);
  let n = 0;
  for (let i = 0; i < reste.length; i++) if (test(S, reste[i] * NP)) out[n++] = reste[i];
  return out.subarray(0, n);
}

// Cases encore possibles pour le pirate p (solveur exhaustif)
export function casesPossibles(reste, p, ile) {
  const S = toutesLesSolutions(ile);
  const vu = new Set();
  for (let i = 0; i < reste.length; i++) vu.add(S[reste[i] * NP + p]);
  return [...vu].sort((a, b) => a - b);
}

export function solutionsApres(indices, ile) {
  const N = toutesLesSolutions(ile).length / NP;
  let reste = Int32Array.from({ length: N }, (_, i) => i);
  return indices.map((ind) => (reste = filtrer(reste, ind.test ?? testeur(ind), ile)));
}

// ── Indices vrais pour une solution ─────────────────────────
export function indicesVrais(pos, ile) {
  const { carte, repereDe } = ctx(ile);
  const { zoneDe, zones: ZONES, sur: SUR, aCote: A_COTE } = carte;
  const L = [];
  const nom = (p) => PIRATES[p].nom;
  for (let p = 0; p < NP; p++) {
    const c = pos[p];
    const z = zoneDe(c);
    L.push({ type: "zone", cle: `zone-${p}`, pirates: [p], texte: `${nom(p)} a creusé ${ZONES[z].dans}.`, unaire: { p, m: masque((i) => zoneDe(i) === z) } });
    for (const Z of Object.keys(ZONES))
      if (Z !== z)
        L.push({ type: "pasZone", cle: `pasZone-${p}-${Z}`, pirates: [p], texte: `${nom(p)} n'a pas creusé ${ZONES[Z].dans}.`, unaire: { p, m: masque((i) => zoneDe(i) !== Z) } });
    const rep = carte.repereDe(c);
    if (rep) L.push({ type: "sur", cle: `sur-${p}`, pirates: [p], texte: `${nom(p)} a creusé ${SUR[rep]}.`, unaire: { p, m: masque((i) => carte.repereDe(i) === rep) } });
    for (const t of Object.keys(A_COTE))
      if (voisins(c).some((v) => repereDe(v) === t))
        L.push({ type: "aCote", cle: `aCote-${p}-${t}`, pirates: [p], texte: `${nom(p)} a creusé ${A_COTE[t]}.`, unaire: { p, m: masque((i) => voisins(i).some((v) => repereDe(v) === t)) } });
    L.push({ type: "ligne", cle: `ligne-${p}`, pirates: [p], texte: `${nom(p)} a creusé sur la ligne ${ligne(c) + 1}.`, unaire: { p, m: masque((i) => ligne(i) === ligne(c)) } });
    L.push({ type: "colonne", cle: `colonne-${p}`, pirates: [p], texte: `${nom(p)} a creusé dans la colonne ${COLS[col(c)]}.`, unaire: { p, m: masque((i) => col(i) === col(c)) } });
    const b = auBord(c);
    L.push({ type: "bord", cle: `bord-${p}`, pirates: [p], texte: b ? `${nom(p)} a creusé au bord de l'île.` : `${nom(p)} n'a pas creusé au bord de l'île.`, unaire: { p, m: masque((i) => auBord(i) === b) } });
  }
  for (const Z of Object.keys(ZONES))
    if (pos.every((c) => zoneDe(c) !== Z)) L.push({ type: "aucun", cle: `aucun-${Z}`, pirates: [], texte: `Aucun coffre ${ZONES[Z].dans}.`, tous: masque((i) => zoneDe(i) !== Z) });
  for (let p = 0; p < NP; p++)
    for (let q = p + 1; q < NP; q++) {
      const [a, b] = [pos[p], pos[q]];
      // Nord/sud et est/ouest : deux tournures pour la même information (même clé)
      const [n, s] = ligne(a) < ligne(b) ? [p, q] : [q, p];
      L.push({ type: "nordSud", cle: `ns-${p}-${q}`, pirates: [p, q], texte: `${nom(n)} a creusé plus au nord que ${nom(s)}.`, binaire: { p: n, q: s, f: (x, y) => ligne(x) < ligne(y) } });
      L.push({ type: "nordSud", cle: `ns-${p}-${q}`, pirates: [p, q], texte: `${nom(s)} a creusé plus au sud que ${nom(n)}.`, binaire: { p: n, q: s, f: (x, y) => ligne(x) < ligne(y) } });
      const [o, e] = col(a) < col(b) ? [p, q] : [q, p];
      L.push({ type: "estOuest", cle: `eo-${p}-${q}`, pirates: [p, q], texte: `${nom(o)} a creusé plus à l'ouest que ${nom(e)}.`, binaire: { p: o, q: e, f: (x, y) => col(x) < col(y) } });
      L.push({ type: "estOuest", cle: `eo-${p}-${q}`, pirates: [p, q], texte: `${nom(e)} a creusé plus à l'est que ${nom(o)}.`, binaire: { p: o, q: e, f: (x, y) => col(x) < col(y) } });
      const diag = (x, y) => Math.abs(ligne(x) - ligne(y)) === 1 && Math.abs(col(x) - col(y)) === 1;
      if (diag(a, b)) L.push({ type: "coin", cle: `coin-${p}-${q}`, pirates: [p, q], texte: `Les coffres de ${nom(p)} et de ${nom(q)} se touchent par un coin.`, binaire: { p, q, f: diag } });
      if (zoneDe(a) === zoneDe(b)) L.push({ type: "memeZone", cle: `zz-${p}-${q}`, pirates: [p, q], texte: `${nom(p)} et ${nom(q)} ont creusé dans la même zone.`, binaire: { p, q, f: (x, y) => zoneDe(x) === zoneDe(y) } });
      else L.push({ type: "pasMemeZone", cle: `zz-${p}-${q}`, pirates: [p, q], texte: `${nom(p)} et ${nom(q)} n'ont pas creusé dans la même zone.`, binaire: { p, q, f: (x, y) => zoneDe(x) !== zoneDe(y) } });
    }
  for (const ind of L) ind.test = testeur(ind);
  return L;
}

// ── Solveur par propagation (joueur humain) ─────────────────
const TOUTES = [...Array(36).keys()];
const domaine = (D, p) => TOUTES.filter((i) => D[p][i]);
const axe = (i, a) => (a === 0 ? ligne(i) : col(i));
function rangsDe(D, p, a) {
  let m = 0;
  for (const i of TOUTES) if (D[p][i]) m |= 1 << axe(i, a);
  return m;
}
function retirer(D, p, pred) {
  let ch = false;
  for (const i of TOUTES)
    if (D[p][i] && pred(i)) {
      D[p][i] = 0;
      ch = true;
    }
  return ch;
}
const bits = (m) => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
};

// Domaines des pirates (D[p][case] = 1 si possible) après les indices donnés
export function deduire(indices, niveau = "logicien", ile) {
  const { obst } = ctx(ile);
  const D = Array.from({ length: NP }, () => masque((i) => !obst.has(i)));
  for (const ind of indices) {
    if (ind.unaire) retirer(D, ind.unaire.p, (i) => !ind.unaire.m[i]);
    if (ind.tous) for (let p = 0; p < NP; p++) retirer(D, p, (i) => !ind.tous[i]);
  }
  const binaires = indices.filter((i) => i.binaire).map((i) => i.binaire);
  const compatibles = (a, b) => ligne(a) !== ligne(b) && col(a) !== col(b);
  let change = true;
  while (change) {
    change = false;
    // Contraintes entre deux pirates
    for (const { p, q, f } of binaires) {
      const [dp, dq] = [domaine(D, p), domaine(D, q)];
      if (niveau === "moyen" && dp.length > 1 && dq.length > 1) continue;
      change = retirer(D, p, (a) => !dq.some((b) => compatibles(a, b) && f(a, b))) || change;
      const dp2 = domaine(D, p);
      change = retirer(D, q, (b) => !dp2.some((a) => compatibles(a, b) && f(a, b))) || change;
    }
    for (const a of [0, 1]) {
      // Sous-ensembles de k pirates enfermés dans k lignes (ou colonnes) : on les retire aux autres.
      // Le joueur moyen ne voit que k = 1 (pirate dont la ligne est connue).
      const kMax = niveau === "moyen" ? 1 : NP - 1;
      for (let s = 1; s < 1 << NP; s++) {
        const k = bits(s);
        if (k > kMax) continue;
        let u = 0;
        for (let p = 0; p < NP; p++) if (s & (1 << p)) u |= rangsDe(D, p, a);
        if (bits(u) !== k) continue;
        for (let p = 0; p < NP; p++) if (!(s & (1 << p))) change = retirer(D, p, (i) => (u >> axe(i, a)) & 1) || change;
      }
      // Seul pirate possible pour une ligne (ou colonne) : il y est forcément
      for (let r = 0; r < 6; r++) {
        const qui = [...Array(NP).keys()].filter((p) => (rangsDe(D, p, a) >> r) & 1);
        if (qui.length === 1) change = retirer(D, qui[0], (i) => axe(i, a) !== r) || change;
      }
    }
  }
  return D;
}

export const tailles = (D) => D.map((m) => m.reduce((s, x) => s + x, 0));

// ── Générateur ──────────────────────────────────────────────
export function genererPartie(graine, { ile, cible = 11, total = 14, essaisMax = 300 } = {}) {
  const { carte } = ctx(ile);
  const rng = mulberry32(graine);
  const S = toutesLesSolutions(ile);
  const N = S.length / NP;
  const tous = Int32Array.from({ length: N }, (_, i) => i);
  for (let essai = 1; essai <= essaisMax; essai++) {
    const n0 = Math.floor(rng() * N);
    const pos = Array.from({ length: NP }, (_, p) => S[n0 * NP + p]);
    const cands = indicesVrais(pos, ile);
    let reste = tous;
    const choisis = [];
    const usage = {};
    let ok = true;

    // Indices principaux : nombre de solutions qui suit une courbe logarithmique
    for (let etape = 1; etape <= cible && ok; etape++) {
      const viser = Math.log(N) * (1 - etape / cible);
      const cites = new Set(choisis.flatMap((c) => c.pirates));
      let notes = [];
      for (const ind of cands) {
        if (choisis.some((c) => c.cle === ind.cle)) continue;
        if ((usage[ind.type] ?? 0) >= MAX_TYPE[ind.type]) continue;
        const nouv = filtrer(reste, ind.test, ile);
        if (nouv.length === reste.length) continue; // indice inutile
        const nbK = casesPossibles(nouv, K, ile).length;
        if (etape < cible && nbK < MIN_K(etape)) continue; // Kévina ne doit pas être trouvable trop tôt
        if (etape === cible && nbK !== 1) continue;
        let note = Math.abs(Math.log(nouv.length) - viser);
        const dernier = choisis.at(-1);
        if (dernier && ind.pirates.some((p) => dernier.pirates.includes(p))) note += 0.6; // varier les pirates
        if (etape >= 4 && ind.pirates.some((p) => !cites.has(p))) note -= 0.4; // citer tout le monde
        notes.push({ ind, nouv, note });
      }
      if (etape === cible) notes = notes.filter(({ ind }) => tailles(deduire([...choisis, ind], "logicien", ile))[K] === 1);
      if (!notes.length) {
        ok = false;
        break;
      }
      notes.sort((a, b) => a.note - b.note);
      const choix = notes[Math.floor(rng() * Math.min(3, notes.length))];
      choisis.push(choix.ind);
      usage[choix.ind.type] = (usage[choix.ind.type] ?? 0) + 1;
      reste = choix.nouv;
    }
    if (!ok) continue;
    if (new Set(choisis.flatMap((c) => c.pirates)).size < NP) continue; // chaque pirate cité au moins une fois

    // Indices de rattrapage : le joueur moyen doit finir la carte. Un pirate
    // différent à chaque fois, ceux que le joueur moyen n'a pas encore placés
    // d'abord ; Kévina seulement au dernier indice.
    const rattrapes = new Set();
    for (let etape = cible + 1; etape <= total && ok; etape++) {
      const avant = tailles(deduire(choisis, "moyen", ile));
      let notes = [];
      for (const ind of cands) {
        if (choisis.some((c) => c.cle === ind.cle)) continue;
        if (!["zone", "sur", "ligne", "colonne", "aCote"].includes(ind.type)) continue;
        const p = ind.pirates[0];
        if (rattrapes.has(p)) continue;
        const D = tailles(deduire([...choisis, ind], "moyen", ile));
        const fixes = D.filter((t) => t === 1).length;
        const nouv = filtrer(reste, ind.test, ile);
        if (etape === total && (D[K] !== 1 || nouv.length !== 1)) continue;
        let note = -fixes + rng() * 0.5;
        if (avant[p] > 1) note -= 1; // pirate pas encore placé par le joueur moyen
        if (p === K) note += etape < total ? 3 : -3;
        if (["ligne", "colonne"].includes(ind.type)) note += 0.3; // préférer les indices illustrés
        notes.push({ ind, nouv, note });
      }
      if (!notes.length) {
        ok = false;
        break;
      }
      notes.sort((a, b) => a.note - b.note);
      choisis.push(notes[0].ind);
      rattrapes.add(notes[0].ind.pirates[0]);
      reste = notes[0].nouv;
    }
    if (!ok || reste.length !== 1) continue;
    return { graine, ile: carte.id, essais: essai, solution: pos, indices: choisis };
  }
  throw new Error(`Aucune partie générée pour la graine ${graine}`);
}

// ── Longue-vue (vérification d'une carte de joueur) ──────────

// Erreurs d'une carte au regard des `nbPublies` premiers indices et de la
// règle « un coffre par ligne et par colonne ». La solution ne sert qu'à
// reconstruire les tests des indices publiés (retrouvés par leur texte) : le
// résultat ne dépend que de l'information publique, jamais de la place des
// coffres. Renvoie [{ indice, pirates }] puis [{ meme: "case" | "ligne" |
// "colonne", pirates: [p, q] }].
export function verifierCarte(pions, partie, nbPublies) {
  const tests = new Map(indicesVrais(partie.solution, partie.ile).map((ind) => [ind.texte, ind]));
  const pose = (p) => Number.isInteger(pions[p]);
  const erreurs = [];
  partie.indices.slice(0, nbPublies).forEach((publie, k) => {
    const ind = tests.get(publie.texte);
    if (!ind) return;
    let fautifs = [];
    if (ind.unaire) fautifs = pose(ind.unaire.p) && !ind.unaire.m[pions[ind.unaire.p]] ? [ind.unaire.p] : [];
    else if (ind.tous) fautifs = [...Array(NP).keys()].filter((p) => pose(p) && !ind.tous[pions[p]]);
    else {
      const { p, q, f } = ind.binaire;
      fautifs = pose(p) && pose(q) && !f(pions[p], pions[q]) ? [Math.min(p, q), Math.max(p, q)] : [];
    }
    if (fautifs.length) erreurs.push({ indice: k + 1, pirates: fautifs });
  });
  for (let p = 0; p < NP; p++)
    for (let q = p + 1; q < NP; q++) {
      if (!pose(p) || !pose(q)) continue;
      const [a, b] = [pions[p], pions[q]];
      const meme = a === b ? "case" : ligne(a) === ligne(b) ? "ligne" : col(a) === col(b) ? "colonne" : null;
      if (meme) erreurs.push({ meme, pirates: [p, q] });
    }
  return erreurs;
}

// Partie à stocker (JSON) : île, solution et textes des indices, sans les tests
export const partieStockable = ({ graine, ile, solution, indices }) => ({
  graine,
  ile,
  solution,
  indices: indices.map(({ texte, type, pirates }) => ({ texte, type, pirates })),
});
