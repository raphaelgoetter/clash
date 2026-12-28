// ============================================================
// pokedexRules.js — Règles pures du Pokédex (jeu quotidien de collection) :
// captures et série, Chance, Transformer, marché, bilan d'une collection, moments
// forts, classement, encodage de la collection pour l'image.
// Aucun accès Redis ni Discord. Règles : jeux/docs/jeux-speciaux.md,
// section « Pokédex ».
//
// Joueur (une clé Redis par joueur) :
//   { c: [151 compteurs, index = n° - 1], j: dernier jour de capture,
//     b: bonus de série de la prochaine capture, m: jour du dernier échange,
//     k: jour de la dernière Chance, ce: essais à la Chance, cg: gains à la
//     Chance, n: pseudo,
//     s: skins { n°: "shiny" | "dore" } (absent sans skin) }
// ============================================================

export const RARETES = ["commun", "peu_commun", "rare", "legendaire"];
export const INFO_RARETE = {
  commun: { emoji: "⚪", nom: "commun", pluriel: "communs", couleur: "#cbd5e1" },
  peu_commun: { emoji: "🟢", nom: "peu commun", pluriel: "peu communs", couleur: "#4ade80" },
  rare: { emoji: "🔵", nom: "rare", pluriel: "rares", couleur: "#60a5fa" },
  legendaire: { emoji: "🟡", nom: "légendaire", pluriel: "légendaires", couleur: "#facc15" },
  special: { emoji: "✨", nom: "unique", pluriel: "uniques", couleur: "#f472b6" },
};
// Transformer : seulement vers peu commun et vers rare (les légendaires ne
// s'obtiennent que par capture ou au marché)
export const TRANSFORMABLES = ["commun", "peu_commun"];
export const rareteSuivante = (rarete) => RARETES[RARETES.indexOf(rarete) + 1];

export const NB_POKEMON = 151;
export const NB_A_COLLECTIONNER = 150;
export const ID_SPECIAL = 151; // Mew, offert à qui complète le Pokédex
export const PALIERS = [50, 100, 140];
// Raretés dont la collection complète est annoncée dans le récap public
export const RARETES_RECAP = ["rare", "legendaire"];
// Skins (purement décoratifs), du moins au plus rare : attachés au Pokémon
// de la collection, jamais à un exemplaire (Transformer et le marché ne les
// prennent pas). Taux en % par carte capturée ou gagnée à la Chance
// (`config.skins`).
export const SKINS = ["shiny", "dore"];
export const INFO_SKIN = {
  shiny: { emoji: "🌈", nom: "Shiny", code: "s" },
  dore: { emoji: "👑", nom: "Doré", code: "o" },
};
export const skinDuCode = (code) => SKINS.find((k) => INFO_SKIN[k].code === code) ?? null;
// Grille de la collection (planches pré-rendues par l'outil du catalogue)
export const PLANCHE = { colonnes: 15, cellule: 64, marge: 4 };

// ── Catalogue ─────────────────────────────────────────────────────

export function indexer(pokemons) {
  const parId = new Map(pokemons.map((p) => [p.id, p]));
  const parRarete = Object.fromEntries(RARETES.map((r) => [r, pokemons.filter((p) => p.rarete === r).map((p) => p.id)]));
  return {
    parId,
    parRarete,
    nom: (id) => parId.get(id)?.nom ?? `n°${id}`,
    rarete: (id) => parId.get(id)?.rarete ?? null,
  };
}

// ── Joueur ────────────────────────────────────────────────────────

export const nouveauJoueur = (pseudo = "") => ({ c: Array(NB_POKEMON).fill(0), j: 0, b: 0, m: 0, k: 0, n: pseudo });
// Champs facultatifs : `s` skins, `r` jour du dernier échange subi, `e`
// échanges subis pas encore vus ([{ n: pseudo, d: n° cédé, r: n° reçu }]),
// `sr` série en cours (jours de capture d'affilée), `sm` meilleure série,
// `f` n° du Pokémon favori, `cn` date d'ouverture du cadeau de Noël, `tb`
// jour du dernier bonus du tirage au sort reçu, `ks` cadeaux de skin pas
// encore ouverts ([{ id, skin }])
export const exemplaires = (joueur, id) => joueur.c[id - 1] || 0;
export const possede = (joueur, id) => exemplaires(joueur, id) > 0;

// Ajoute un exemplaire ; true si le Pokémon est nouveau
export function ajouter(joueur, id) {
  const nouveau = !possede(joueur, id);
  joueur.c[id - 1] = exemplaires(joueur, id) + 1;
  return nouveau;
}

export const skinDe = (joueur, id) => joueur.s?.[id] ?? null;
export const nbSkins = (joueur) => Object.keys(joueur.s ?? {}).length;

// ── Skins ─────────────────────────────────────────────────────────

// Skin tiré pour une carte (`config.skins`, en %) : le plus rare d'abord ;
// null le plus souvent
export function tirerSkin(config, rng = Math.random) {
  const x = rng() * 100;
  let seuil = 0;
  for (const skin of [...SKINS].reverse()) {
    seuil += config.skins?.[skin] ?? 0;
    if (x < seuil) return skin;
  }
  return null;
}

// Un tirage par carte de `ids` (mute `joueur`) : un skin s'attache au
// Pokémon, le plus rare l'emporte, jamais de recul. Renvoie les skins
// gagnés : [{ id, skin }]
export function tirerSkins(joueur, ids, config, rng = Math.random) {
  const gagnes = [];
  for (const id of ids) {
    const skin = tirerSkin(config, rng);
    if (!skin) continue;
    const actuel = skinDe(joueur, id);
    if (actuel && SKINS.indexOf(actuel) >= SKINS.indexOf(skin)) continue;
    joueur.s = { ...(joueur.s ?? {}), [id]: skin };
    gagnes.push({ id, skin });
  }
  return gagnes;
}

// ── Galerie des skins ─────────────────────────────────────────────

// Galerie permanente du serveur : le premier dresseur à obtenir un skin
// (un Pokémon dans une finition) y garde son nom pour toujours, d'une
// manche à l'autre. Champ du hash : « dore:149 ».
export const champGalerie = (skin, id) => `${skin}:${id}`;
export function lireChampGalerie(champ) {
  const [skin, n] = String(champ).split(":");
  const id = Number(n);
  return INFO_SKIN[skin] && Number.isInteger(id) && id >= 1 && id <= NB_A_COLLECTIONNER ? { skin, id } : null;
}

// Skin le plus rare d'abord (Doré, puis Shiny), puis carte la plus rare,
// puis n°
export const trierGalerie = (entrees, index) =>
  [...entrees].sort((a, b) => SKINS.indexOf(b.skin) - SKINS.indexOf(a.skin) || RARETES.indexOf(index.rarete(b.id)) - RARETES.indexOf(index.rarete(a.id)) || a.id - b.id);

// Cartes par image (2 lignes de 5) et images par message (limite de
// pièces jointes de Discord)
export const GALERIE_PAR_IMAGE = 10;
export const GALERIE_IMAGES_MAX = 10;

// ── Captures et série ─────────────────────────────────────────────

// Bonus de série du jour : celui gagné à la dernière capture, moins 1 par
// jour de jeu manqué depuis (0 à `bonus_serie_max`)
export function bonusDuJour(joueur, jour, config) {
  if (!joueur.j) return 0;
  const manques = Math.max(0, jour - joueur.j - 1);
  return Math.max(0, Math.min(config.bonus_serie_max, joueur.b - manques));
}

// Captures disponibles aujourd'hui (0 si déjà faites) ; `collectif` : bonus
// collectif du jour (`bonusCollectif()` des collectionneurs de la veille)
export const capturesDuJour = (joueur, jour, config, collectif = 0) =>
  joueur.j === jour ? 0 : config.captures_base + bonusDuJour(joueur, jour, config) + collectif;

// Captures de demain si le joueur revient (après sa capture du jour)
export const capturesDemain = (joueur, jour, config) =>
  config.captures_base + (joueur.j === jour ? joueur.b : Math.min(config.bonus_serie_max, bonusDuJour(joueur, jour, config) + 1));

// ── Bonus collectif ───────────────────────────────────────────────

// Captures en plus pour tous selon le nombre de collectionneurs de la veille :
// celles du plus haut palier atteint de `bonus_collectif` ({ seuil, captures })
export function bonusCollectif(collectionneurs, config) {
  let captures = 0;
  for (const p of config.bonus_collectif ?? []) if (collectionneurs >= p.seuil) captures = Math.max(captures, p.captures);
  return captures;
}

// Prochain palier non atteint ({ seuil, captures }), ou null
export const prochainPalierCollectif = (collectionneurs, config) =>
  [...(config.bonus_collectif ?? [])].sort((a, b) => a.seuil - b.seuil).find((p) => collectionneurs < p.seuil) ?? null;

export function tirerRarete(poids, rng = Math.random) {
  const total = RARETES.reduce((s, r) => s + (poids[r] || 0), 0);
  let x = rng() * total;
  for (const r of RARETES) {
    x -= poids[r] || 0;
    if (x < 0) return r;
  }
  return RARETES[0];
}

export const tirerPokemon = (index, rarete, rng = Math.random) => {
  const ids = index.parRarete[rarete];
  return ids[Math.floor(rng() * ids.length)];
};

// ── Jour légendaire ───────────────────────────────────────────────

// Tous les `jour_legendaire.tous_les` jours de partie (10, 20, 30…)
export const estJourLegendaire = (jour, config) => jour > 0 && jour % config.jour_legendaire.tous_les === 0;

// Poids de rareté du jour (capture et Chance) : un jour légendaire, le
// légendaire passe à `jour_legendaire.legendaire` %, pris sur les communs
export function poidsDuJour(jour, config) {
  if (!estJourLegendaire(jour, config)) return config.poids;
  const ecart = config.jour_legendaire.legendaire - config.poids.legendaire;
  return { ...config.poids, commun: config.poids.commun - ecart, legendaire: config.jour_legendaire.legendaire };
}

// Poids de rareté d'un joueur (capture, tirage au sort, cadeau de skin) :
// une rareté qu'il a complétée cède la fraction `report_rarete_complete`
// (0,5) de son poids aux raretés qui lui manquent encore, au prorata de
// leur poids. Accélère la fin de partie. La Chance n'en a pas besoin : elle
// ne tire déjà que parmi les raretés incomplètes.
export function poidsDuJoueur(joueur, jour, index, config) {
  const poids = poidsDuJour(jour, config);
  const fraction = config.report_rarete_complete ?? 0;
  if (!(fraction > 0)) return poids;
  const completes = RARETES.filter((r) => index.parRarete[r].every((id) => possede(joueur, id)));
  const ouvertes = RARETES.filter((r) => !completes.includes(r));
  const totalOuvertes = ouvertes.reduce((s, r) => s + (poids[r] || 0), 0);
  if (!completes.length || !totalOuvertes) return poids;
  const libere = completes.reduce((s, r) => s + (poids[r] || 0) * fraction, 0);
  return Object.fromEntries(
    RARETES.map((r) => [r, completes.includes(r) ? (poids[r] || 0) * (1 - fraction) : (poids[r] || 0) + (libere * (poids[r] || 0)) / totalOuvertes]),
  );
}

// ── Jour de Chance, Rare garanti, Chance 100 %, Skins augmentés ─────

// Jour `premier`, puis tous les `tous_les` jours de partie
const estJourCycle = (jour, { premier, tous_les }) => jour >= premier && (jour - premier) % tous_les === 0;

// Jour de Chance (5, 15, 25…) : la Chance passe à une sur `jour_chance.chance_sur`
export const estJourChance = (jour, config) => Boolean(config.jour_chance) && estJourCycle(jour, config.jour_chance);

// Rare garanti (8, 28, 48…) : la première capture du jour est un rare
export const estJourRareGaranti = (jour, config) => Boolean(config.rare_garanti) && estJourCycle(jour, config.rare_garanti);

// Jour d'une liste fixe `jours` (événements ponctuels, entre les jours 1 et 40)
const estJourListe = (jour, evenement) => Boolean(evenement?.jours?.includes(jour));

// Chance 100 % (13, 23, 33) : la Chance donne à coup sûr un Pokémon qui manque
export const estJourChanceGarantie = (jour, config) => estJourListe(jour, config.chance_garantie);

// Skins augmentés (17, 27, 37) : taux de skins multipliés par `skins_augmentes.multiplicateur`
export const estJourSkinsAugmentes = (jour, config) => estJourListe(jour, config.skins_augmentes);

// Une chance sur N à la Chance du jour ; autant de Poké Balls que N
export function chanceSurDuJour(jour, config) {
  if (estJourChanceGarantie(jour, config)) return 1;
  return estJourChance(jour, config) ? config.jour_chance.chance_sur : config.chance_sur;
}

// Config des tirages de skin du jour : taux multipliés un jour Skins augmentés
export function configSkinsDuJour(jour, config) {
  if (!estJourSkinsAugmentes(jour, config)) return config;
  const m = config.skins_augmentes.multiplicateur;
  return { ...config, skins: Object.fromEntries(Object.entries(config.skins ?? {}).map(([k, v]) => [k, Math.round(v * m * 1000) / 1000])) };
}

// ── Début de partie ───────────────────────────────────────────────

// `debut_riche` : captures en plus pour tous aux premiers jours de la manche
// (index = jour - 1 : J1, J2…), comme le bonus collectif, hors série. Recopié
// dans l'état au lancement (`state.debut`) : une manche lancée sans lui n'en
// a pas, même après un ajout dans la config. Pas de rattrapage pour qui
// commence plus tard.
export const bonusDebut = (jour, debut) => (jour >= 1 && debut?.[jour - 1]) || 0;

// Captures en plus du jour pour tous : bonus collectif et début de partie
export const capturesEnPlus = (state) => (state?.collectif?.captures ?? 0) + bonusDebut(state?.jour, state?.debut);

// ── Cadeau de Noël (événement exceptionnel de la manche de décembre 2026) ──

// `cadeau_noel` : { dates: ["2026-12-25", "2026-12-26"], manquants: 25 }.
// Défini par des dates du calendrier, jamais par un numéro de jour : il ne
// revient dans aucune autre manche. Un jour de partie porte la date de sa
// publication, à Paris (`dateDuJour()`).
const FORMAT_DATE_PARIS = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
// « AAAA-MM-JJ » à Paris
export const dateParis = (ms) => FORMAT_DATE_PARIS.format(new Date(ms));
// Date du jour de partie en cours (`state.publishedAt`), null sans publication
export const dateDuJour = (state) => (state?.publishedAt ? dateParis(Date.parse(state.publishedAt)) : null);

export const estJourCadeau = (date, config) => Boolean(date && config.cadeau_noel?.dates?.includes(date));
// Un seul cadeau par joueur (`cn` : date d'ouverture)
export const cadeauDisponible = (joueur, date, config) => estJourCadeau(date, config) && !joueur.cn;

// Ouvre le cadeau (mute `joueur`) : `cadeau_noel.manquants` Pokémon qui
// manquent, tirés au hasard parmi tous les manquants (sans pondération de
// rareté : les rares et légendaires sortent autant que ce qui manque).
// { statut: "ok" | "indisponible" | "deja", ids } (ids du plus rare au plus commun)
export function ouvrirCadeau(joueur, date, index, config, rng = Math.random) {
  if (!estJourCadeau(date, config)) return { statut: "indisponible" };
  if (joueur.cn) return { statut: "deja" };
  const restants = manquants(joueur, index);
  const ids = [];
  for (let i = 0; i < config.cadeau_noel.manquants && restants.length; i++) {
    const [id] = restants.splice(Math.floor(rng() * restants.length), 1);
    ajouter(joueur, id);
    ids.push(id);
  }
  joueur.cn = date;
  const rang = (id) => RARETES.indexOf(index.rarete(id));
  return { statut: "ok", ids: ids.sort((a, b) => rang(b) - rang(a) || a - b) };
}

// Capture du jour (mute `joueur`) : [{ id, nouveau }], ou null si déjà faite.
// Le bonus collectif s'ajoute aux captures sans compter dans la série. Un
// jour Rare garanti, la première capture est tirée parmi les rares.
export function capturer(joueur, jour, index, config, rng = Math.random, collectif = 0) {
  const nb = capturesDuJour(joueur, jour, config, collectif);
  if (!nb) return null;
  const bonus = nb - config.captures_base - collectif;
  const rareGaranti = estJourRareGaranti(jour, config);
  const prises = [];
  for (let i = 0; i < nb; i++) {
    // Poids recalculés à chaque carte : une rareté peut se compléter en cours de capture
    const id = tirerPokemon(index, i === 0 && rareGaranti ? "rare" : tirerRarete(poidsDuJoueur(joueur, jour, index, config), rng), rng);
    prises.push({ id, nouveau: ajouter(joueur, id) });
  }
  joueur.sr = joueur.j === jour - 1 ? (joueur.sr ?? 0) + 1 : 1;
  joueur.sm = Math.max(joueur.sm ?? 0, joueur.sr);
  joueur.j = jour;
  joueur.b = Math.min(config.bonus_serie_max, bonus + 1);
  return prises;
}

// ── Chance ────────────────────────────────────────────────────────

export const chanceDisponible = (joueur, jour) => joueur.k !== jour;

// Pokémon qui manque au joueur : rareté tirée selon les poids parmi celles
// où il lui manque un Pokémon, puis uniforme dans la rareté ; null si
// rien ne manque
export function tirerManquant(joueur, index, poids, rng = Math.random) {
  const manquantsPar = Object.fromEntries(RARETES.map((r) => [r, index.parRarete[r].filter((id) => !possede(joueur, id))]));
  const poidsUtiles = Object.fromEntries(RARETES.map((r) => [r, manquantsPar[r].length ? poids[r] || 0 : 0]));
  if (!RARETES.some((r) => poidsUtiles[r] > 0)) return null;
  const ids = manquantsPar[tirerRarete(poidsUtiles, rng)];
  return ids[Math.floor(rng() * ids.length)];
}

// Chance du jour (mute `joueur`) : une Poké Ball sur `chanceSurDuJour()`
// contient un Pokémon qui manque. La balle choisie ne change rien aux chances.
// { statut: "ok" | "deja", gagne, id }
export function tenterChance(joueur, jour, index, config, rng = Math.random) {
  if (!chanceDisponible(joueur, jour)) return { statut: "deja" };
  joueur.k = jour;
  joueur.ce = (joueur.ce ?? 0) + 1;
  const id = rng() < 1 / chanceSurDuJour(jour, config) ? tirerManquant(joueur, index, poidsDuJour(jour, config), rng) : null;
  if (id === null) return { statut: "ok", gagne: false, id: null };
  joueur.cg = (joueur.cg ?? 0) + 1;
  ajouter(joueur, id);
  return { statut: "ok", gagne: true, id };
}

// ── Palier de série ───────────────────────────────────────────────

// `palier_serie` : { tous_les: 10 } ; vrai à 10, 20, 30… jours de capture d'affilée
export const estPalierSerie = (serie, config) => Boolean(config.palier_serie) && serie > 0 && serie % config.palier_serie.tous_les === 0;

// Récompense de série (mute `joueur`), à appeler juste après `capturer()` :
// un palier atteint donne un Pokémon qui manque, tiré comme la Chance
// (poids du jour parmi les raretés où il en manque). n° du Pokémon, ou null
export function recompenseSerie(joueur, jour, index, config, rng = Math.random) {
  if (joueur.j !== jour || !estPalierSerie(joueur.sr, config)) return null;
  const id = tirerManquant(joueur, index, poidsDuJour(jour, config), rng);
  if (id !== null) ajouter(joueur, id);
  return id;
}

// ── Tirage au sort ────────────────────────────────────────────────

// Élu du jour : un joueur de la veille au hasard (vrai aléatoire, sans
// remise d'une journée à l'autre : un joueur peut être tiré plusieurs fois,
// un autre jamais), null sans joueur
export const tirerElu = (ids, rng = Math.random) => (ids.length ? ids[Math.floor(rng() * ids.length)] : null);

// Bonus du tirage disponible : élu du jour (`state.tirage`), pas encore reçu
// (`tb` : jour du dernier bonus reçu). Valable le jour même seulement.
export const tirageDisponible = (joueur, state, discordId) =>
  Boolean(state?.tirage && String(state.tirage.discordId) === String(discordId) && joueur?.tb !== state.jour);

// Pokémon bonus (mute `joueur`) : parmi les 150, aux poids du joueur comme
// une capture (un double est possible). { id, nouveau }
export function recompenseTirage(joueur, jour, index, config, rng = Math.random) {
  const id = tirerPokemon(index, tirerRarete(poidsDuJoueur(joueur, jour, index, config), rng), rng);
  joueur.tb = jour;
  return { id, nouveau: ajouter(joueur, id) };
}

// ── Cadeau de skin ────────────────────────────────────────────────

// `cadeau_skin` : { shiny: 5, dore: 15 } ; chaque skin gagné (capture,
// palier de série, Chance, tirage au sort) met de côté un cadeau de N
// Pokémon, ouvert par le joueur (bouton du panneau). Mute `joueur`.
export function noterCadeauxSkin(joueur, skins, config) {
  const cadeaux = skins.filter((g) => config.cadeau_skin?.[g.skin] > 0).map(({ id, skin }) => ({ id, skin }));
  if (cadeaux.length) joueur.ks = [...(joueur.ks ?? []), ...cadeaux];
  return cadeaux;
}

// Prochain cadeau de skin à ouvrir ({ id, skin }), ou null
export const cadeauSkinEnAttente = (joueur) => joueur?.ks?.[0] ?? null;

// Ouvre le premier cadeau de skin (mute `joueur`) : `cadeau_skin[skin]`
// Pokémon parmi les 150, aux poids du joueur comme une capture (doubles
// possibles), sans tirage de skin.
// { statut: "ok" | "aucun", id (n° du Pokémon à skin), skin, prises: [{ id, nouveau }] }
export function ouvrirCadeauSkin(joueur, jour, index, config, rng = Math.random) {
  const cadeau = cadeauSkinEnAttente(joueur);
  if (!cadeau) return { statut: "aucun" };
  joueur.ks = joueur.ks.slice(1);
  if (!joueur.ks.length) delete joueur.ks;
  const prises = Array.from({ length: config.cadeau_skin?.[cadeau.skin] ?? 0 }, () => {
    const id = tirerPokemon(index, tirerRarete(poidsDuJoueur(joueur, jour, index, config), rng), rng);
    return { id, nouveau: ajouter(joueur, id) };
  });
  return { statut: "ok", id: cadeau.id, skin: cadeau.skin, prises };
}

// ── Doubles, Transformer, marché ──────────────────────────────────

export const doubles = (joueur, index, rarete) => index.parRarete[rarete].reduce((s, id) => s + Math.max(0, exemplaires(joueur, id) - 1), 0);

export const doublesParRarete = (joueur, index) => Object.fromEntries(RARETES.map((r) => [r, doubles(joueur, index, r)]));

// Retire un double de la rareté : le Pokémon le plus en exemplaires (le plus
// petit numéro à égalité). Les doubles d'une rareté se valent tous.
function retirerUnDouble(joueur, index, rarete) {
  let choix = null;
  for (const id of index.parRarete[rarete]) {
    if (exemplaires(joueur, id) > 1 && (choix === null || exemplaires(joueur, id) > exemplaires(joueur, choix))) choix = id;
  }
  if (choix !== null) joueur.c[choix - 1]--;
  return choix;
}

// Transformer (mute `joueur`) : `transformer_cout` doubles d'une rareté
// contre un Pokémon de la rareté suivante, en priorité un qui manque.
// { statut: "ok" | "interdit" | "pas_assez", donnes, id, nouveau }
export function transformer(joueur, index, rarete, config, rng = Math.random) {
  if (!TRANSFORMABLES.includes(rarete)) return { statut: "interdit" };
  if (doubles(joueur, index, rarete) < config.transformer_cout) return { statut: "pas_assez" };
  const donnes = [];
  for (let k = 0; k < config.transformer_cout; k++) donnes.push(retirerUnDouble(joueur, index, rarete));
  const cible = rareteSuivante(rarete);
  const manquants = index.parRarete[cible].filter((id) => !possede(joueur, id));
  const id = manquants.length ? manquants[Math.floor(rng() * manquants.length)] : tirerPokemon(index, cible, rng);
  return { statut: "ok", donnes, id, nouveau: ajouter(joueur, id) };
}

// Marché du jour : un Pokémon de chaque rareté, complété au tirage normal,
// sans doublon ; trié par rareté puis numéro
export function tirerMarche(index, config, rng = Math.random) {
  const ids = new Set(RARETES.map((r) => tirerPokemon(index, r, rng)));
  for (let garde = 0; ids.size < config.marche_taille && garde < 1000; garde++) ids.add(tirerPokemon(index, tirerRarete(config.poids, rng), rng));
  const rang = (id) => RARETES.indexOf(index.rarete(id));
  return [...ids].sort((a, b) => rang(a) - rang(b) || a - b);
}

// Pokémon du marché que le joueur peut prendre : il lui manque, et il a un
// double de même rareté
export const echangeables = (joueur, index, marche) => marche.filter((id) => !possede(joueur, id) && doubles(joueur, index, index.rarete(id)) > 0);

// Échange du jour (mute `joueur`) : un double de même rareté contre `id`.
// { statut: "ok" | "deja" | "absent" | "possede" | "pas_de_double", donne, id }
export function echanger(joueur, jour, index, marche, id) {
  if (joueur.m === jour) return { statut: "deja" };
  if (!marche.includes(id)) return { statut: "absent" };
  if (possede(joueur, id)) return { statut: "possede" };
  if (!doubles(joueur, index, index.rarete(id))) return { statut: "pas_de_double" };
  const donne = retirerUnDouble(joueur, index, index.rarete(id));
  ajouter(joueur, id);
  joueur.m = jour;
  return { statut: "ok", donne, id };
}

// ── Échanges entre joueurs ────────────────────────────────────────

// À partir du jour `echanges.premier`, le Marché propose aussi les doubles des autres joueurs
export const echangesActifs = (jour, config) => Boolean(config.echanges) && jour >= config.echanges.premier;

// Un joueur ne subit qu'un échange par jour (`r` : jour du dernier échange subi)
export const echangeSubiDisponible = (joueur, jour) => joueur.r !== jour;

// Limite d'options d'un menu Discord
export const OPTIONS_MAX = 25;

// Double que `moi` cède à `autre` dans `rarete` : celui dont il a le plus
// d'exemplaires (plus petit n° à égalité) parmi ceux qui manquent à `autre` ; null sinon
export function doublePour(moi, autre, index, rarete) {
  let choix = null;
  for (const id of index.parRarete[rarete]) {
    if (exemplaires(moi, id) > 1 && !possede(autre, id) && (choix === null || exemplaires(moi, id) > exemplaires(moi, choix))) choix = id;
  }
  return choix;
}

// Offres d'échange du jour pour `moi` : [{ id, de }] (`de` : discordId du
// joueur qui a le double, null pour le marché du bot). D'abord les Pokémon que
// d'autres joueurs (`autres` : [{ discordId, joueur }], sans `moi`) ont en
// double, qui manquent à `moi`, contre un double de `moi` qui leur manque
// (légendaires compris, du plus rare au plus commun) ; un seul joueur par
// Pokémon, celui qui en a le plus d'exemplaires. Puis le marché du bot jusqu'à
// `marche_taille` offres. Au plus OPTIONS_MAX.
export function offresEchange(moi, autres, index, marche, config, jour) {
  const parId = new Map();
  for (const { discordId, joueur } of autres) {
    if (!echangeSubiDisponible(joueur, jour)) continue;
    for (const r of RARETES) {
      if (doublePour(moi, joueur, index, r) === null) continue;
      for (const id of index.parRarete[r]) {
        if (possede(moi, id) || exemplaires(joueur, id) < 2) continue;
        const actuel = parId.get(id);
        const mieux = !actuel || exemplaires(joueur, id) > actuel.n || (exemplaires(joueur, id) === actuel.n && String(discordId) < String(actuel.de));
        if (mieux) parId.set(id, { id, de: String(discordId), n: exemplaires(joueur, id) });
      }
    }
  }
  const rang = (id) => RARETES.indexOf(index.rarete(id));
  const offres = [...parId.values()].sort((a, b) => rang(b.id) - rang(a.id) || a.id - b.id).map(({ id, de }) => ({ id, de }));
  for (const id of echangeables(moi, index, marche)) {
    if (offres.length >= config.marche_taille) break;
    if (!parId.has(id)) offres.push({ id, de: null });
  }
  return offres.slice(0, OPTIONS_MAX);
}

// Échange avec un autre joueur (mute `moi` et `autre`) : `moi` prend `id`
// (un double d'`autre`) et lui cède un double de même rareté qui lui manque.
// Une fois par jour pour chacun (`m` fait, `r` subi).
// { statut: "ok" | "deja" | "possede" | "indisponible" | "pas_de_double", donne, id }
export function echangerAvecJoueur(moi, autre, jour, index, id) {
  if (moi.m === jour) return { statut: "deja" };
  if (possede(moi, id)) return { statut: "possede" };
  if (!echangeSubiDisponible(autre, jour) || exemplaires(autre, id) < 2) return { statut: "indisponible" };
  const donne = doublePour(moi, autre, index, index.rarete(id));
  if (donne === null) return { statut: "pas_de_double" };
  moi.c[donne - 1]--;
  ajouter(autre, donne);
  autre.c[id - 1]--;
  ajouter(moi, id);
  moi.m = jour;
  autre.r = jour;
  return { statut: "ok", donne, id };
}

// ── Bilan et moments forts ────────────────────────────────────────

// { total, complet, special, skins, parRarete: { r: { a: possédés, n: total, doubles } } }
export function bilan(joueur, index) {
  const parRarete = {};
  let total = 0;
  for (const r of RARETES) {
    const ids = index.parRarete[r];
    const a = ids.filter((id) => possede(joueur, id)).length;
    parRarete[r] = { a, n: ids.length, doubles: doubles(joueur, index, r) };
    total += a;
  }
  return { total, complet: total === NB_A_COLLECTIONNER, special: possede(joueur, ID_SPECIAL), skins: nbSkins(joueur), parRarete };
}

// Pokémon manquants listés dans le panneau à partir de ce nombre
export const MANQUANTS_LISTES = 10;

// « Ramoloss, Mimitoss (communs), Dracaufeu (rare) » : manquants par
// rareté, ou null s'il en manque plus de MANQUANTS_LISTES (ou aucun)
export function ligneManquants(joueur, index) {
  const ids = manquants(joueur, index);
  if (!ids.length || ids.length > MANQUANTS_LISTES) return null;
  return RARETES.map((r) => ids.filter((id) => index.rarete(id) === r))
    .map((liste, i) => (liste.length ? `${liste.map((id) => index.nom(id)).join(", ")} (${liste.length > 1 ? INFO_RARETE[RARETES[i]].pluriel : INFO_RARETE[RARETES[i]].nom})` : null))
    .filter(Boolean)
    .join(", ");
}

export const manquants = (joueur, index) => RARETES.flatMap((r) => index.parRarete[r]).filter((id) => !possede(joueur, id));

// Moments forts d'une action : lignes de la réponse privée (skins,
// légendaires, première rare, badges remportés, plus qu'un Pokémon) et
// événements du récap public (skins, nouveaux légendaires, collections rare
// et légendaire complètes, paliers 50, 100 et 140/150, plus qu'un Pokémon).
// `nouveaux` : n° des Pokémon nouveaux, dans l'ordre d'obtention ;
// `skins` : skins gagnés (tirerSkins()).
export function momentsForts(avant, apres, nouveaux, joueur, index, skins = []) {
  const lignes = [];
  const evenements = [];
  for (const { id, skin } of skins) {
    lignes.push(`${INFO_SKIN[skin].emoji} **Skin ${INFO_SKIN[skin].nom} : ${index.nom(id)} !**`);
    evenements.push({ type: "skin", id, skin });
  }
  let legendaires = avant.parRarete.legendaire.a;
  for (const id of nouveaux.filter((i) => index.rarete(i) === "legendaire")) {
    legendaires++;
    const total = apres.parRarete.legendaire.n;
    lignes.push(legendaires === 1 ? `🟡 **Ton premier légendaire : ${index.nom(id)} !**` : `🟡 **Légendaire n°${legendaires}/${total} : ${index.nom(id)} !**`);
    evenements.push({ type: "legendaire", id });
  }
  if (avant.parRarete.rare.a === 0 && apres.parRarete.rare.a > 0) lignes.push("🔵 **Ta première rare !**");
  // Badges remportés (paliers et raretés complètes compris)
  const dejaObtenus = badgesObtenus(avant);
  for (const badge of badgesObtenus(apres)) {
    if (!dejaObtenus.includes(badge)) lignes.push(`🏅 **Bravo : tu viens de remporter le badge « ${nomBadge(badge)} » !**`);
  }
  for (const r of RARETES) {
    const { n } = apres.parRarete[r];
    if (avant.parRarete[r].a < n && apres.parRarete[r].a === n && RARETES_RECAP.includes(r)) evenements.push({ type: "complete", rarete: r });
  }
  for (const p of PALIERS) if (avant.total < p && apres.total >= p) evenements.push({ type: "palier", valeur: p });
  if (avant.total < NB_A_COLLECTIONNER - 1 && apres.total === NB_A_COLLECTIONNER - 1) {
    const [dernier] = manquants(joueur, index);
    lignes.push(`⏳ **Plus qu'un Pokémon : ${index.nom(dernier)} !**`);
    evenements.push({ type: "presque", id: dernier });
  }
  return { lignes, evenements };
}

// ── Classement ────────────────────────────────────────────────────

// `entrees` : [{ discordId, username, total, legendaires }] ; tri par
// Pokémon possédés, puis légendaires, puis pseudo. Ex aequo : même total
// et mêmes légendaires.
export function classement(entrees) {
  return [...entrees].sort((a, b) => b.total - a.total || b.legendaires - a.legendaires || String(a.username).localeCompare(String(b.username), "fr"));
}
export const memeRang = (a, b) => a.total === b.total && a.legendaires === b.legendaires;

// ── Vitrine (/pokemon) ────────────────────────────────────────────

// Badges, dans l'ordre d'affichage. Tous se déduisent de la collection
// actuelle : un Pokémon possédé ne se perd jamais (Transformer et le
// marché ne prennent que des doubles), un skin non plus, donc un badge
// reste acquis. ⚠️ Ajout en fin de liste seulement : la vitrine encode un
// badge par son rang.
export const BADGES = [
  "premier_legendaire",
  ...PALIERS.map((p) => `palier_${p}`),
  ...RARETES.map((r) => `complet_${r}`),
  "premier_skin",
];

// Nom d'un badge dans les messages
export function nomBadge(badge) {
  if (badge === "premier_legendaire") return "Premier légendaire";
  if (badge === "premier_skin") return "Premier skin";
  const palier = /^palier_(\d+)$/.exec(badge);
  if (palier) return `${palier[1]} Pokémon collectés`;
  return `Tous les ${INFO_RARETE[badge.replace(/^complet_/, "")].pluriel}`;
}

// Badges obtenus (`b` : bilan()), dans l'ordre de BADGES
export function badgesObtenus(b) {
  const obtenus = new Set();
  if (b.parRarete.legendaire.a > 0) obtenus.add("premier_legendaire");
  for (const p of PALIERS) if (b.total >= p) obtenus.add(`palier_${p}`);
  for (const r of RARETES) if (b.parRarete[r].a === b.parRarete[r].n) obtenus.add(`complet_${r}`);
  if (b.skins > 0) obtenus.add("premier_skin");
  return BADGES.filter((badge) => obtenus.has(badge));
}

// Détenteurs de chaque Pokémon parmi les joueurs : tableau indexé par n° - 1
export function compterDetenteurs(joueurs) {
  const compte = Array(NB_POKEMON).fill(0);
  for (const joueur of joueurs) for (let id = 1; id <= NB_POKEMON; id++) if (possede(joueur, id)) compte[id - 1]++;
  return compte;
}

const ORDRE_RARETE = ["special", ...[...RARETES].reverse()];

// Cartes de la vitrine de `/pokemon` (2 lignes de 3)
export const VITRINE_CARTES = 6;

// Les `n` Pokémon les plus rares du joueur : son favori d'abord (`f`), puis
// Mew, puis ceux qui ont un skin (Doré, puis Shiny), puis par rareté, puis
// les moins détenus sur le serveur, puis par n°
export function plusRares(joueur, index, detenteurs, n = VITRINE_CARTES) {
  const rang = (id) => ORDRE_RARETE.indexOf(index.rarete(id));
  const rangSkin = (id) => (skinDe(joueur, id) ? SKINS.length - SKINS.indexOf(skinDe(joueur, id)) : SKINS.length + 1);
  const fav = favoriDe(joueur);
  return Array.from({ length: NB_POKEMON }, (_, i) => i + 1)
    .filter((id) => possede(joueur, id))
    .sort(
      (a, b) =>
        (b === fav) - (a === fav) ||
        (b === ID_SPECIAL) - (a === ID_SPECIAL) ||
        rangSkin(a) - rangSkin(b) ||
        rang(a) - rang(b) ||
        detenteurs[a - 1] - detenteurs[b - 1] ||
        a - b,
    )
    .slice(0, n);
}

// ── Série, titre et favori ────────────────────────────────────────

// Série en cours : jours de capture d'affilée, 0 si la série est cassée
// (ni capture aujourd'hui, ni hier)
export const serieActuelle = (joueur, jour) => (joueur.j === jour || joueur.j === jour - 1 ? (joueur.sr ?? 0) : 0);

// Titres de dresseur selon le nombre de Pokémon (`min`), Champion pour celui
// qui a reçu Mew. Aucun stockage : déduits de la collection.
export const TITRES = [
  { min: 0, emoji: "🌱", nom: "Dresseur en herbe" },
  { min: 50, emoji: "🧭", nom: "Explorateur" },
  { min: 100, emoji: "🎓", nom: "Expert" },
  { min: 140, emoji: "👑", nom: "Maître Dresseur" },
];
export const TITRE_CHAMPION = { emoji: "🏆", nom: "Champion" };

// `b` : bilan()
export const titreDresseur = (b) => (b.special ? TITRE_CHAMPION : [...TITRES].reverse().find((t) => b.total >= t.min));

// Favori du joueur s'il le possède encore, sinon null
export const favoriDe = (joueur) => (joueur.f && possede(joueur, joueur.f) ? joueur.f : null);

// Skins du joueur, Doré d'abord puis par n° : [{ id, skin }]
export const listeSkins = (joueur) =>
  Object.entries(joueur.s ?? {})
    .map(([id, skin]) => ({ id: Number(id), skin }))
    .filter((e) => SKINS.includes(e.skin))
    .sort((a, b) => SKINS.indexOf(b.skin) - SKINS.indexOf(a.skin) || a.id - b.id);

// ── Textes courts ─────────────────────────────────────────────────

export const ligneRaretes = (b) => RARETES.map((r) => `${INFO_RARETE[r].emoji} ${b.parRarete[r].a}/${b.parRarete[r].n}`).join(" · ");
export const ligneDoubles = (b) => RARETES.map((r) => `${b.parRarete[r].doubles} ${INFO_RARETE[r].emoji}`).join(" · ");

// ── Encodage de la collection (URL de l'image, sans état) ─────────

// 151 bits (n°1 = bit de poids fort du premier octet) en base64url : les
// Pokémon possédés
export function encoderBits(joueur) {
  const octets = Buffer.alloc(Math.ceil(NB_POKEMON / 8));
  for (let id = 1; id <= NB_POKEMON; id++) if (possede(joueur, id)) octets[(id - 1) >> 3] |= 0x80 >> ((id - 1) & 7);
  return octets.toString("base64url");
}

// Doubles de chaque Pokémon (exemplaires - 1, plafonnés à 9) : 151
// chiffres, « 0 » sans double
export const encoderDoubles = (joueur) =>
  Array.from({ length: NB_POKEMON }, (_, i) => String(Math.min(9, Math.max(0, exemplaires(joueur, i + 1) - 1)))).join("");

// Tableau de 151 nombres, ou null si invalide
export function decoderDoubles(texte) {
  if (!new RegExp(`^[0-9]{${NB_POKEMON}}$`).test(String(texte ?? ""))) return null;
  return [...texte].map(Number);
}

// Tableau de 151 booléens (index = n° - 1), ou null si invalide
export function decoderBits(texte) {
  const octets = Buffer.from(String(texte ?? ""), "base64url");
  if (octets.length !== Math.ceil(NB_POKEMON / 8)) return null;
  return Array.from({ length: NB_POKEMON }, (_, i) => Boolean(octets[i >> 3] & (0x80 >> (i & 7))));
}

// Skins : « 6s-25o » (n° puis code du skin, INFO_SKIN), « » sans skin
export const encoderSkins = (joueur) =>
  listeSkins(joueur)
    .map(({ id, skin }) => `${id}${INFO_SKIN[skin].code}`)
    .join("-");

// Tableau de 151 skins (null sans skin), ou null si invalide
export function decoderSkins(texte) {
  const skins = Array(NB_POKEMON).fill(null);
  if (!texte) return skins;
  for (const morceau of String(texte).split("-")) {
    const r = /^(\d{1,3})([a-z])$/.exec(morceau);
    const skin = r && skinDuCode(r[2]);
    if (!skin || Number(r[1]) < 1 || Number(r[1]) > NB_POKEMON) return null;
    skins[Number(r[1]) - 1] = skin;
  }
  return skins;
}
