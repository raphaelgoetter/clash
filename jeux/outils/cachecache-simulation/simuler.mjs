// Simulation d'équilibrage de Cache-cache (nombre caché, indices chaud/froid privés).
// Usage : node jeux/outils/cachecache-simulation/simuler.mjs [parties]
// Aucun accès Redis ni Discord : simulation pure.

const PARTIES = Number(process.argv[2]) || 4000;
const JOURS = 7; // du jeudi au mercredi

// Paliers exprimés en distance maximale pour une plage de 100, mis à l'échelle sinon
const PALIERS_100 = [
  { nom: 'brûle', max: 2 },
  { nom: 'chaud', max: 5 },
  { nom: 'tiède', max: 10 },
  { nom: 'frais', max: 20 },
  { nom: 'froid', max: 35 },
  { nom: 'gèle', max: Infinity },
];

// Variante grossière : 4 paliers seulement
const PALIERS_GROSSIERS_100 = [
  { nom: 'brûle', max: 3 },
  { nom: 'chaud', max: 10 },
  { nom: 'froid', max: 30 },
  { nom: 'gèle', max: Infinity },
];

function paliersPour(plage, base = PALIERS_100) {
  return base.map(p => ({ ...p, max: p.max === Infinity ? Infinity : Math.round(p.max * plage / 100) }));
}

function palier(distance, paliers) {
  return paliers.findIndex(p => distance <= p.max);
}

function hasard(n) {
  return Math.floor(Math.random() * n);
}

function melanger(t) {
  for (let i = t.length - 1; i > 0; i--) {
    const j = hasard(i + 1);
    [t[i], t[j]] = [t[j], t[i]];
  }
  return t;
}

// Une partie : renvoie { trouve, jour, essais, joueurs }
function partie({ plage, paliers, joueurs, presence, partage, ecoute, memoire = Infinity, delai = false, quota = Infinity }) {
  const cible = 1 + hasard(plage);
  const publics = []; // indices partagés sur le salon : { n, p }
  const prives = Array.from({ length: joueurs }, () => []);
  const ecoutent = Array.from({ length: joueurs }, () => Math.random() < ecoute);
  const partagent = Array.from({ length: joueurs }, () => Math.random() < partage);
  const participants = new Set();
  let essais = 0;

  for (let jour = 1; jour <= JOURS; jour++) {
    // Indices du jour révélés seulement le lendemain (variante `delai`)
    const enAttente = [];
    const ordre = melanger([...Array(joueurs).keys()]).filter(() => Math.random() < presence).slice(0, quota);
    for (const j of ordre) {
      // Un joueur attentif ne retient que les `memoire` derniers indices partagés
      const connus = ecoutent[j] ? prives[j].concat(memoire === Infinity ? publics : publics.slice(-memoire)) : prives[j];
      const exclus = new Set(connus.map(c => c.n));
      const candidats = [];
      for (let n = 1; n <= plage; n++) {
        if (exclus.has(n)) continue;
        if (connus.every(c => palier(Math.abs(n - c.n), paliers) === c.p)) candidats.push(n);
      }
      // Indices incohérents impossibles ici ; repli par sécurité
      const choix = candidats.length ? candidats[hasard(candidats.length)] : 1 + hasard(plage);
      essais++;
      participants.add(j);
      if (choix === cible) return { trouve: true, jour, essais, joueurs: participants.size };
      const indice = { n: choix, p: palier(Math.abs(choix - cible), paliers) };
      if (delai) {
        // Le nombre joué reste connu du joueur (pas de doublon), l'indice arrive le lendemain
        enAttente.push({ j, indice });
      } else {
        prives[j].push(indice);
        if (partagent[j]) publics.push(indice);
      }
    }
    for (const { j, indice } of enAttente) {
      prives[j].push(indice);
      if (partagent[j]) publics.push(indice);
    }
  }
  return { trouve: false, jour: null, essais, joueurs: participants.size };
}

function scenario(cfg) {
  let trouves = 0, jour1 = 0, sommeJour = 0, sommeEssais = 0;
  const jours = [];
  for (let i = 0; i < PARTIES; i++) {
    const r = partie(cfg);
    if (r.trouve) {
      trouves++;
      sommeJour += r.jour;
      sommeEssais += r.essais;
      jours.push(r.jour);
      if (r.jour === 1) jour1++;
    }
  }
  jours.sort((a, b) => a - b);
  const pct = x => `${Math.round(100 * x / PARTIES)} %`.padStart(5);
  return {
    trouve: pct(trouves),
    jour1: pct(jour1),
    jourMedian: jours.length ? jours[Math.floor(jours.length / 2)] : '-',
    essaisMoyens: trouves ? (sommeEssais / trouves).toFixed(1) : '-',
  };
}

const PROFILS = [
  { libelle: 'peu coopératif', partage: 0.3, ecoute: 0.4 },
  { libelle: 'moyen', partage: 0.6, ecoute: 0.6 },
  { libelle: 'très coopératif', partage: 0.9, ecoute: 0.9 },
];
// Vivier de 30 joueurs, présents 2 jours sur 3 : environ 20 participants par jour
const JOUEURS = Number(process.env.JOUEURS) || 30;
const PRESENCE = Number(process.env.PRESENCE) || 0.67;
const PLAGES = (process.env.PLAGES || '100,300,500,1000').split(',').map(Number);
// Variantes de règles comparées (mémoire des indices partagés limitée à 5 : plus réaliste)
const VARIANTES = [
  { libelle: 'immédiat', delai: false, quota: Infinity },
  { libelle: 'lendemain', delai: true, quota: Infinity },
  { libelle: 'quota 5/j', delai: false, quota: 5 },
  { libelle: 'quota 3/j', delai: false, quota: 3 },
];
const JEUX_PALIERS = [['6 paliers', PALIERS_100], ['4 paliers', PALIERS_GROSSIERS_100]];

console.log(`Vivier ${JOUEURS} joueurs, présence ${PRESENCE} (≈ ${Math.round(JOUEURS * PRESENCE)} par jour), ${PARTIES} parties par ligne`);
console.log('plage | paliers   | variante   | profil           | trouvé | jour 1 | jour médian | essais moyens');
for (const plage of PLAGES) {
  for (const [nomPaliers, base] of JEUX_PALIERS) {
    const paliers = paliersPour(plage, base);
    for (const v of VARIANTES) {
      for (const prof of PROFILS) {
        const r = scenario({ plage, paliers, joueurs: JOUEURS, presence: PRESENCE, partage: prof.partage, ecoute: prof.ecoute, memoire: 5, delai: v.delai, quota: v.quota });
        console.log(`${String(plage).padStart(5)} | ${nomPaliers} | ${v.libelle.padEnd(10)} | ${prof.libelle.padEnd(16)} | ${r.trouve}  | ${r.jour1}  | ${String(r.jourMedian).padStart(11)} | ${String(r.essaisMoyens).padStart(13)}`);
      }
    }
  }
}
