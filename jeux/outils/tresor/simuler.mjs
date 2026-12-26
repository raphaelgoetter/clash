// ============================================================
// simuler.mjs — Statistiques du générateur de la Carte au trésor
// (jeux/services/tresorGenerateur.js).
//   node jeux/outils/tresor/simuler.mjs --exemple 7     → une partie détaillée
//   node jeux/outils/tresor/simuler.mjs --parties 100   → statistiques et points par profil
//   --ile hantee : île simulée (île par défaut sinon, voir ILES de tresorCarte.js)
// Points : un pion posé (pour la dernière fois) après l'indice k et bien placé
// rapporte 15 − k points (1 point par indice suivant + la révélation),
// multipliés par le bonus pour Kévina.
// ============================================================

import { genererPartie, deduire, tailles, solutionsApres, casesPossibles, mulberry32 } from "../../services/tresorGenerateur.js";
import { nomCase, PIRATES, K, carteIle } from "../../services/tresorCarte.js";

const args = process.argv.slice(2);
const arg = (n, d) => (args.includes(n) ? Number(args[args.indexOf(n) + 1]) : d);
const ILE = args.includes("--ile") ? args[args.indexOf("--ile") + 1] : undefined;
const TOTAL = 14;
const NP = PIRATES.length;
const domaine = (D, p) => [...D[p].keys()].filter((i) => D[p][i]);

function exemple(graine) {
  const t0 = Date.now();
  const partie = genererPartie(graine, { ile: ILE });
  console.log(`Graine ${graine} (${partie.essais} essai(s), ${Date.now() - t0} ms)`);
  console.log("Solution :", carteIle(ILE).pirates.map((p, i) => `${p.nom} ${nomCase(partie.solution[i])}`).join(", "));
  const restes = solutionsApres(partie.indices, ILE);
  partie.indices.forEach((ind, k) => {
    const l = tailles(deduire(partie.indices.slice(0, k + 1), "logicien", ILE));
    const m = tailles(deduire(partie.indices.slice(0, k + 1), "moyen", ILE));
    const kCases = casesPossibles(restes[k], K, ILE).map(nomCase).join(" ");
    console.log(`\n#${k + 1} [${ind.type}] ${ind.texte}`);
    console.log(`   solutions ${restes[k].length} · Kévina possible : ${kCases}`);
    console.log(`   pions sûrs : logicien ${l.filter((t) => t === 1).length}/6, moyen ${m.filter((t) => t === 1).length}/6`);
  });
}

// Moment (0..14) où chaque pion est posé pour la dernière fois, et case choisie
function profil(partie, nom, rng) {
  const D = [];
  for (let k = 0; k <= TOTAL; k++) D.push(deduire(partie.indices.slice(0, k), nom === "moyen" || nom === "occasionnel" ? "moyen" : "logicien", ILE));
  const poses = Array.from({ length: NP }, () => ({ k: null, c: null }));
  for (let k = 0; k <= TOTAL; k++) {
    const lu = nom !== "occasionnel" || [4, 8, 12, 14].includes(k); // l'occasionnel passe tous les deux jours
    if (!lu) continue;
    for (let p = 0; p < NP; p++) {
      const dom = domaine(D[k], p);
      const seuil = nom === "toujours" ? 99 : nom === "parieur" ? (p === K ? 3 : 2) : 1; // « toujours » : un pion au hasard parmi les cases possibles, dès le Jour 0
      const pose = poses[p];
      if (pose.c !== null && dom.includes(pose.c)) continue; // son pion est toujours possible
      if (dom.length <= seuil || k === TOTAL) {
        pose.c = dom[Math.floor(rng() * dom.length)];
        pose.k = k;
      }
    }
  }
  return poses;
}

function points(partie, poses, bonusK) {
  let total = 0;
  let kevina = 0;
  poses.forEach(({ k, c }, p) => {
    if (c !== partie.solution[p]) return;
    const pts = (15 - k) * (p === K ? bonusK : 1);
    total += pts;
    if (p === K) kevina = pts;
  });
  return { total, kevina };
}

function stats(n) {
  const t0 = Date.now();
  const rng = mulberry32(999);
  const PROFILS = ["logicien", "parieur", "toujours", "moyen", "occasionnel"];
  const BONUS = [3];
  const somme = {};
  const kTrouve = { logicien: [], moyen: [] };
  const types = {};
  let essais = 0;
  for (let g = 1; g <= n; g++) {
    const partie = genererPartie(g, { ile: ILE });
    essais += partie.essais;
    partie.indices.slice(0, 11).forEach((i) => (types[i.type] = (types[i.type] ?? 0) + 1));
    for (const niv of ["logicien", "moyen"]) {
      let k = 0;
      while (k < TOTAL && tailles(deduire(partie.indices.slice(0, k), niv, ILE))[K] !== 1) k++;
      kTrouve[niv].push(k);
    }
    for (const pr of PROFILS) {
      const poses = profil(partie, pr, rng);
      for (const b of BONUS) {
        const { total, kevina } = points(partie, poses, b);
        const cle = `${pr}|${b}`;
        somme[cle] ??= { total: 0, kevina: 0 };
        somme[cle].total += total;
        somme[cle].kevina += kevina;
      }
    }
  }
  const moy = (a) => (a.reduce((s, x) => s + x, 0) / a.length).toFixed(1);
  const repart = (a) => Object.entries(a.reduce((o, x) => ((o[x] = (o[x] ?? 0) + 1), o), {})).map(([k, v]) => `#${k}:${v}`).join(" ");
  console.log(`${n} parties en ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(essais / n).toFixed(1)} essais par partie`);
  console.log(`Kévina trouvée (logicien) : ${repart(kTrouve.logicien)}`);
  console.log(`Kévina trouvée (moyen)    : ${repart(kTrouve.moyen)} (moyenne #${moy(kTrouve.moyen)})`);
  console.log(`Types d'indices (1-11)    : ${Object.entries(types).sort((a, b) => b[1] - a[1]).map(([t, v]) => `${t} ${(v / n).toFixed(1)}`).join(", ")}`);
  for (const b of BONUS) {
    console.log(`\nBonus Kévina ×${b} (max ${5 * 15 + 15 * b}) :`);
    for (const pr of PROFILS) {
      const s = somme[`${pr}|${b}`];
      console.log(`  ${pr.padEnd(12)} ${(s.total / n).toFixed(1).padStart(5)} pts dont Kévina ${(s.kevina / n).toFixed(1)}`);
    }
  }
}

if (args.includes("--exemple")) exemple(arg("--exemple", 1));
else stats(arg("--parties", 50));
