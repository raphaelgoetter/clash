// ============================================================
// aiguillage.js : table d'aiguillage des interactions Discord de Kévina.
// Ne dépend d'aucun handler : jeux/api/discord.js la lit avant tout import,
// puis ne charge (import dynamique, mis en cache) que la route concernée,
// au lieu des 5 routes et de leurs ~165 modules (dont resvg) à chaque
// démarrage à froid. Voir « Bot Discord : routes des jeux » dans
// jeux/CONTRIBUTING.md.
//
// Tout nouveau nom de commande slash ou nouvelle famille de custom_id
// s'ajoute ici (test : aiguillage.test.js). Une interaction inconnue de la
// table reste servie par le repli (toutes les routes dans l'ordre).
// ============================================================

// Ordre du repli (ordre historique du routeur).
export const ORDRE_ROUTES = ["boss", "miniJeux", "jeuxSpeciaux", "duels", "bredele"];

// Chargeurs des routes : chemins littéraux (repérables par le bundler Vercel).
const CHARGEURS = {
  boss: () => import("./boss.js").then((m) => m.routeBoss),
  miniJeux: () => import("./miniJeux.js").then((m) => m.routeMiniJeux),
  jeuxSpeciaux: () => import("./jeuxSpeciaux.js").then((m) => m.routeJeuxSpeciaux),
  duels: () => import("./duels.js").then((m) => m.routeDuels),
  bredele: () => import("./bredele.js").then((m) => m.routeBredele),
};

// Commandes slash (body.type 2, data.name) → route.
export const ROUTE_PAR_COMMANDE = {
  "kevina": "miniJeux",
  "kevina-champions": "miniJeux",
  aide: "miniJeux",
  blackjack: "duels",
  gobelet: "duels",
  bang: "duels",
  grille: "duels",
  quatre: "duels",
  punto: "duels",
  frise: "duels",
  potato: "duels",
  bac: "duels",
  pendu: "duels",
  "pendu-generator": "duels",
  pokemon: "jeuxSpeciaux",
  bredele: "bredele",
};

// Familles de custom_id (boutons, selects, modales : texte avant le premier
// « _ » ou « : ») → route. `zoom` et `zoom2` sont des familles distinctes.
export const ROUTE_PAR_FAMILLE = {
  boss: "boss",
  // Mini-jeux hebdomadaires, /kevina
  frame: "miniJeux",
  synopsis: "miniJeux",
  platpays: "miniJeux",
  cachecache: "miniJeux",
  pendu: "miniJeux",
  zoom: "miniJeux",
  zoom2: "miniJeux",
  pelemele: "miniJeux",
  trivia: "miniJeux",
  triviageek: "miniJeux",
  intrus: "miniJeux",
  yeux: "miniJeux",
  sekoidon: "miniJeux",
  minijeux: "miniJeux",
  // Jeux spéciaux et Pokédex
  pokedex: "jeuxSpeciaux",
  coffre: "jeuxSpeciaux",
  tresor: "jeuxSpeciaux",
  pont: "jeuxSpeciaux",
  marioclash: "jeuxSpeciaux",
  meow: "jeuxSpeciaux",
  // Duels
  blackjackduel: "duels",
  gobeletduel: "duels",
  grilleduel: "duels",
  quatreduel: "duels",
  puntoduel: "duels",
  friseduel: "duels",
  potatoduel: "duels",
  bacduel: "duels",
  penduduel: "duels",
  // Fortune Bredele
  bredele: "bredele",
};

// Famille d'un custom_id : texte avant le premier « _ » ou « : ».
export const familleCustomId = (customId) => customId.split(/[_:]/)[0];

// Bouton du Boss : seule interaction admise hors serveur (en MP).
export const estBoutonBoss = (body) =>
  body.type === 3 && typeof body.data?.custom_id === "string" && body.data.custom_id.startsWith("boss_");

// Route attendue pour une interaction, ou null (repli).
export function routePour(body) {
  const nom = body?.data?.name;
  // Commande (2) ou autocomplétion d'une de ses options (4)
  if ((body?.type === 2 || body?.type === 4) && typeof nom === "string" && Object.hasOwn(ROUTE_PAR_COMMANDE, nom)) return ROUTE_PAR_COMMANDE[nom];
  const customId = body?.data?.custom_id;
  if ((body?.type === 3 || body?.type === 5) && typeof customId === "string") {
    const famille = familleCustomId(customId);
    if (Object.hasOwn(ROUTE_PAR_FAMILLE, famille)) return ROUTE_PAR_FAMILLE[famille];
  }
  return null;
}

// Avant-première (SERVEUR_AVANT_PREMIERE_ID de jeux/serveur.js) : refus
// d'une interaction, ou null. Sur le serveur de l'avant-première, seule la
// route `bredele` passe ; ailleurs, elle est refusée hors du salon de test.
// Sans avant-première (null), rien n'est refusé.
export function refusAvantPremiere(body, serveurAvantPremiere, salonTest) {
  if (!serveurAvantPremiere) return null;
  const bredele = routePour(body) === "bredele";
  if (body?.guild_id === serveurAvantPremiere) return bredele ? null : "🔒 Ce jeu n'est pas encore ouvert.";
  if (bredele && body?.channel_id !== salonTest) return "🍪 Fortune Bredele n'est pas disponible sur ce serveur.";
  return null;
}

// Bloc de jeux (jeux/phase.js) d'une commande slash : `/aide` n'est d'aucun
// bloc (toujours servie), `/pokemon` est le Pokédex, `/bredele` s'ouvre avec
// les duels, le reste suit sa route.
export function blocDeCommande(nom) {
  if (nom === "aide") return null;
  if (nom === "pokemon") return "pokedex";
  const route = ROUTE_PAR_COMMANDE[nom];
  return route === "duels" || route === "bredele" ? "duels" : route === "miniJeux" ? "minijeux" : null;
}

// Bloc de jeux d'une famille de custom_id : Boss et mini-jeux → minijeux,
// Pokédex → pokedex, autres jeux spéciaux → speciaux, duels et Fortune
// Bredele → duels.
export function blocDeFamille(famille) {
  if (famille === "pokedex") return "pokedex";
  const route = ROUTE_PAR_FAMILLE[famille];
  if (route === "boss" || route === "miniJeux") return "minijeux";
  return route === "jeuxSpeciaux" ? "speciaux" : route === "duels" || route === "bredele" ? "duels" : null;
}

// Bloc de jeux d'une interaction, ou null (toujours servie : /aide,
// interaction inconnue de la table).
export function blocPour(body) {
  const nom = body?.data?.name;
  if ((body?.type === 2 || body?.type === 4) && typeof nom === "string" && Object.hasOwn(ROUTE_PAR_COMMANDE, nom)) return blocDeCommande(nom);
  const customId = body?.data?.custom_id;
  if ((body?.type === 3 || body?.type === 5) && typeof customId === "string") {
    const famille = familleCustomId(customId);
    if (Object.hasOwn(ROUTE_PAR_FAMILLE, famille)) return blocDeFamille(famille);
  }
  return null;
}

// Charge une route une seule fois par instance (promesse mise en cache).
const cache = new Map();
export function chargerRoute(nom) {
  if (!cache.has(nom)) {
    const promesse = CHARGEURS[nom]();
    // Échec d'import : pas de mise en cache, la prochaine interaction réessaie
    promesse.catch(() => cache.delete(nom));
    cache.set(nom, promesse);
  }
  return cache.get(nom);
}

// Routes à essayer, dans l'ordre : la route de la table d'abord, puis les
// autres (repli identique à l'ancien routeur si la route visée ne répond pas).
export function routesAEssayer(body) {
  const visee = routePour(body);
  return visee ? [visee, ...ORDRE_ROUTES.filter((r) => r !== visee)] : [...ORDRE_ROUTES];
}
