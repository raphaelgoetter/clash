# 🎲 Jeux Discord : documentation développeurs

Point d'entrée de la documentation des jeux de Kévina : périmètre, phase d'ouverture, rôle des jeux, routes Discord, conventions transverses, exceptions Clash Royale, jeux supprimés. Les règles, barèmes, données, clés Redis, scripts et crons de chaque jeu sont dans `jeux/docs/` (un fichier par type, voir « Documentation par type de jeu »). **Avant de modifier une règle de jeu, consulter le document de son type** et le mettre à jour dans le même changement. Consignes de travail : [`jeux/AGENTS.md`](AGENTS.md).

Pour l'architecture commune (organisation du monorepo, endpoint Discord, `runBackground()`, règles critiques du bot, variables d'environnement), voir le [`CONTRIBUTING.md` racine](../CONTRIBUTING.md). Rappel : `jeux/` n'importe jamais `backend/`, `api/` ni `scripts/` ; uniquement ses fichiers et `@clash/commun` (jamais `@clash/clash-royale`).

Sommaire : périmètre stabilisé · phase d'ouverture · rôle des jeux · routes Discord · documentation par type de jeu · exceptions Clash Royale · jeux supprimés · remise à zéro des données des jeux.

---

## Périmètre stabilisé

Kévina garde cette forme ; la liste ci-dessous est fermée.

| Type | Nombre | Jeux |
| ---- | ------ | ---- |
| Mini-jeux hebdomadaires | 11 (5 paires, un jeu par paire et par mois, plus Cache-cache hors paires) | Synopsis éclaté / Trouve le film (Frame), Pendu / Pêle-mêle, Zoom logo / Plat Pays, Trivia Geek / L'Intrus du Pokédex (Dans les yeux à partir de février 2027), Sékoidon / Zoom truc ; Cache-cache (jeudi, collaboratif) |
| Duels à la demande | 9 | Blackjack Duel, Gobelet Duel, Bang!, Quatre à la suite, Punto, Frise, Potato, Petit Bac, Pendu |
| Jeux spéciaux sur 7 jours | 5 | Meow, Mario Flams, Pont du Troll, Le Coffre, Carte au trésor |
| Jeu quotidien | 1 | Pokédex |
| Passeport mensuel | 1 | 6 tampons (5 avant janvier 2027), Boss de fin de saison |

- **Un nouveau jeu en remplace un existant du même type** (sauf exception décidée explicitement) : le remplacé passe dans « Jeux supprimés », ses résultats restent dans l'historique. Pour un mini-jeu hebdomadaire : `REMPLACEMENTS` de `jeux/services/refonte.js` (modèle : Sékoidon remplace le Trivia en janvier 2027).
- Tout jeu d'un type suit le fonctionnement commun de ce type (sections « fonctionnement commun » ci-dessous) : mêmes verrous de ping, même structure de messages, même convention de scripts et de crons ; une section de jeu ne décrit que ses écarts justifiés.

---

## Phase d'ouverture

Kévina ouvre ses jeux par blocs, selon la constante `PHASE` de `jeux/phase.js` (sans dépendance, tests `jeux/phase.test.js`) :

- **Phase 1** : duels et Fortune Bredele (`duels`).
- **Phase 2** : duels et Pokédex (`pokedex`).
- **Phase 3** : tout ouvert, avec les mini-jeux (`minijeux` : mini-jeux hebdomadaires, Cache-cache, `/kevina` avec passeport, stats et records des duels, `/kevina-champions`, Boss, récap de la semaine) et les jeux spéciaux (`speciaux` : Mario Flams, Pont du Troll, Coffre, Carte au trésor, Meow).

Un bloc fermé :

- **Crons** : chaque script lancé par un workflow appelle `arreterSiFerme(<bloc>, { estPublic })` avant toute publication ; en public, le script s'arrête sans erreur (cron vert). Le salon de test reste ouvert. Tout nouveau script de cron reprend cette garde (testé).
- **Commandes** : `scripts/registerCommands.js` n'enregistre pas les commandes du bloc (`blocDeCommande()` de `aiguillage.js`) ; `/aide` est toujours enregistrée et ne liste que les blocs ouverts (`buildAideMessage(phase)`). Changer de phase demande de relancer l'enregistrement des commandes.
- **Interactions** : `jeux/api/discord.js` refuse (message éphémère « 🔒 Ce jeu n'est pas encore ouvert. », autocomplétion vide) toute commande ou tout bouton du bloc (`blocPour()`), avant le contrôle des quotas, sauf dans le salon de test. Une interaction inconnue de la table d'aiguillage n'est pas filtrée.

**Avant-première de Fortune Bredele** : tant que `SERVEUR_AVANT_PREMIERE_ID` (`jeux/serveur.js`) est réglé, ce serveur ne sert que `/bredele`, refusée partout ailleurs hors salon de test (`refusAvantPremiere()`, appliqué avant la phase : voir `jeux/docs/bredele.md`).

Tout nouveau nom de commande ou famille de `custom_id` reçoit un bloc par sa route (`blocDeCommande()`, `blocDeFamille()`) : le Pokédex est le seul jeu de la route `jeuxSpeciaux` hors du bloc `speciaux`, le Boss est dans `minijeux`.

---

## Rôle des jeux

Rôle des joueurs, réglé dans `jeux/serveur.js` (sans dépendance) : `ROLE_JEUX_ID` (identifiant, insensible aux renommages), sinon, `null`, nom exact `ROLE_JEUX` (`roleJeuxId()`). Un rôle introuvable coupe toutes les notifications et bloque les duels, sans erreur visible. Le rôle doit être mentionnable par tous (Kévina n'a pas le droit de mentionner tous les rôles).

Module `jeux/services/notification.js` (tests `notification.test.js`), seul point d'accès des jeux à ce rôle :

- **Notifications** : `cibleNotification()` rend `{ roles: [id] }` (rôle résolu par son nom), sinon `null` (rien à notifier, jamais d'erreur). `champsNotification(cible)` donne `content` et `allowed_mentions` (`parse: []`) ; `versV2(…, cible)` met la mention en bloc de tête. Un état enregistré avec l'identifiant du rôle seul (Pokédex) reste accepté.
- **Duels** : `membreAutoriseAuxJeux(body)` au lancement (en arrière-plan, après le defer) ; refus : `texteRefusDuel(action)`. Rejoindre un 1v1 ne demande rien. `/bredele` ne demande aucun rôle.
- **Textes** : le refus d'un duel (`refusDuel()`), `/aide` et le récap de la semaine nomment le rôle par `texteRoleJeux()` : sa mention si l'identifiant est réglé (Discord affiche le nom à jour), sinon `ROLE_JEUX` ; ces messages fixent `allowed_mentions: { parse: [] }` et ne notifient personne. Les descriptions des commandes de duel (sans mention possible) disent « (rôle des jeux) ».

---

## Bot Discord : routes des jeux

Les jeux ont leur propre application Discord (« bot des jeux », Kévina), servie par `jeux/api/discord.js` sur le projet Vercel `kevina` (architecture commune, `runBackground()` et règles critiques : voir `CONTRIBUTING.md` racine). La logique propre à chaque jeu est dans `jeux/discord/handlers/`.

- **Projet Vercel `kevina`** : même dépôt, dossier racine `jeux/` (option « fichiers hors du dossier racine » activée pour `packages/`), configuration `jeux/vercel.json`, adresse `https://kevina-jeux.vercel.app`. Deux fonctions : `jeux/api/discord.js` (Interactions Endpoint URL `https://kevina-jeux.vercel.app/api/discord`, `maxDuration` 180 s) et `jeux/api/images.js` (routes `/api/<jeu>/…` de `jeux/server/imageRoutes.js`, `/api/health`). Région des fonctions : `fra1` (`regions` de `jeux/vercel.json`), au plus près de la base Upstash (Francfort, AWS `eu-central-1`) : chaque commande Redis est un aller-retour, ne jamais déplacer l'une sans l'autre. Images fixes servies depuis `jeux/public/images/`. Page d'accueil publique : `jeux/public/index.html` (+ `accueil.css`, `accueil.js`, avatar `kevina.png`), statique, à tenir à jour quand un jeu est ajouté, archivé ou change de jour ; l'heure des mini-jeux y est calculée en heure de Paris depuis l'heure UTC des crons (18h). Build ignoré si le commit ne touche ni `jeux/`, ni `packages/`, ni les `package*.json` racine.
- **Variables Vercel `kevina`** : `DISCORD_JEUX_TOKEN`, `DISCORD_JEUX_APP_ID`, `DISCORD_JEUX_PUBLIC_KEY`, `DISCORD_GUILD_ID`, `AUTHORIZED_GUILD_IDS`, `DISCORD_CHANNEL_JEUX_TEST`, `DISCORD_CHANNEL_JEUX_PUBLIC`, `DISCORD_CHANNEL_GENERAL` (salon général : « ⚡ Les plus rapides » des mini-jeux), `KV_REST_API_URL`, `KV_REST_API_TOKEN` (même base Upstash que TrustRoyale, clés préfixées par le nom du jeu), `BLOB_READ_WRITE_TOKEN` (stockage Blob propre à Kévina, `kevina-blob`, privé, région `fra1`, relié au projet). Toute nouvelle variable lue par le runtime des jeux s'y ajoute.
- **Assets Blob** : images et polices lues par `@clash/commun/blobAssets.js`, envoyées par `npm run assets:upload-blob` (`TARGETS` de `scripts/uploadImageAssetsToBlob.js`, champ `stores`) au stockage de Kévina avec `JEUX_BLOB_READ_WRITE_TOKEN` du `.env` local. En local, `jeux/env.js` substitue ce jeton à `BLOB_READ_WRITE_TOKEN` (celui de TrustRoyale) pour les scripts des jeux.
- **Séparé de TrustRoyale** : le projet `trustroyale` ne charge aucun fichier de `jeux/` ; ses anciennes URL d'images (`/images/<jeu>/…`, `/api/<jeu>/…`) redirigent vers `kevina-jeux.vercel.app` (`vercel.json` racine). Voir « Déploiements Vercel séparés » dans le `CONTRIBUTING.md` racine.

- **Identifiants** : `jeux/env.js`, importé en premier par `jeux/api/discord.js`, `jeux/api/images.js` et par chaque `jeux/scripts/*.js`, charge `./.env` puis substitue `DISCORD_JEUX_TOKEN` / `DISCORD_JEUX_APP_ID` / `DISCORD_JEUX_PUBLIC_KEY` à `DISCORD_TOKEN` / `DISCORD_APP_ID` / `DISCORD_PUBLIC_KEY`. Le code des jeux ne lit que les noms standards et agit donc au nom du bot des jeux. Sans `DISCORD_JEUX_*`, `jeux/api/discord.js` répond 404.
- **Workflows** : chaque workflow de jeu passe `DISCORD_JEUX_TOKEN` et `DISCORD_JEUX_APP_ID` (secrets GitHub) en plus de `DISCORD_TOKEN`. Serveur et salon général des jeux : secrets propres aux jeux `DISCORD_JEUX_GUILD_ID` et `DISCORD_JEUX_CHANNEL_GENERAL`, passés sous les noms standards `DISCORD_GUILD_ID` et `DISCORD_CHANNEL_GENERAL` ; ⚠️ jamais les secrets `DISCORD_GUILD_ID` / `DISCORD_CHANNEL_GENERAL`, qui sont ceux de TrustRoyale (`gdc-launch`, `pre-war-summary`, `rules`, `war-summary`).
- **Commandes** : `JEUX_COMMANDS` dans `scripts/registerCommands.js`, enregistrées sur le bot des jeux. Noms disjoints de ceux de TrustRoyale (d'où `/aide`, TrustRoyale ayant `/help`). `/aide` (`jeux/discord/handlers/aide.js`, réponse directe éphémère, sans quota) liste toutes les commandes de Kévina : toute commande ajoutée ou retirée s'y reporte (`aide.test.js` le vérifie).
- **Appels Discord** : tout appel REST ou webhook d'interaction des handlers et scripts passe par `fetchDiscord()` (`@clash/commun/discordFetch.js`, même signature que `fetch`) : sur 429, attente de `retry_after` (corps JSON, sinon en-tête `Retry-After`, en secondes ; `global` met en pause les appels suivants de l'instance), au plus 2 réessais et 5 s d'attente cumulée ; les autres erreurs ne sont jamais réessayées. Exceptions : images téléchargées (Meow), `discordUsers.js` (réessai propre, concurrence limitée), scripts d'upload d'émojis et outils.
- **Images des messages en pièces jointes** : Discord récupère les images d'embed par URL avec retard, parfois jamais (message sans image). `fetchDiscord()` réécrit donc tout POST ou PATCH de message (salon ou webhook d'interaction) dont le corps JSON référence une image de `URL_JEUX` (`embeds[].image`, `embeds[].thumbnail`, `media` des composants V2) : l'image est téléchargée (CDN compris) et jointe sous le nom `img-<empreinte de l'URL>.<ext>`, l'URL devient `attachment://…` (`@clash/commun/discordImagesJointes.js`, activé par `activerImagesJointes([URL_JEUX])` dans `jeux/env.js`, donc jamais dans les tests). Sur un PATCH d'embeds, une image déjà jointe sous le même nom est gardée par son id, jamais renvoyée : tout ce qui détermine l'image doit figurer dans son URL. Sur un PATCH de composants V2, l'image est toujours renvoyée : Discord refuse (400) un `attachment://` vers une pièce jointe gardée par son id. Discord ne liste pas dans `attachments` une pièce jointe affichée par un embed ou un composant : elle est retrouvée par l'URL CDN de l'image du message (`…/attachments/<salon>/<id>/<fichier>`). Un PATCH d'embeds (ou de composants V2) sans image retire les anciennes pièces jointes. Image en erreur : l'URL reste. Un corps qui fixe déjà `attachments` ou part en multipart (Meow) n'est pas touché. Les handlers écrivent donc toujours l'URL de l'image, jamais `attachment://`.
- ⚠️ Un bot ne peut ni modifier ni supprimer le message d'un autre bot : les boutons des anciens messages postés par TrustRoyale ne répondent plus.
- ⚠️ Émojis d'application (`<:nom:id>`) : propres à chaque application ; un émoji du bot TrustRoyale ne s'affiche pas dans un message du bot des jeux.

| Module                                | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jeux/discord/routes/miniJeux.js`     | Mini-jeux hebdomadaires (Frame, Synopsis éclaté, Pendu, Pêle-mêle, Zoom truc, Zoom logo, Plat Pays, Trivia, Trivia Geek, Intrus, Sékoidon, Dans les yeux, Cache-cache), `/kevina` (boutons « 🛂 Mon passeport », voir « Passeport mensuel », et « 📊 Stats », ce dernier calculé par `jeux/services/miniJeuxStats.js` depuis les archives des jeux ; ses assidus portent sur la saison précédente tant qu'une de ses manches court encore, 7 jours après sa publication), `/kevina-champions` (champions et finalistes du Boss de chaque mois : voir « Boss de fin de saison »), `/aide` (liste des commandes de Kévina) |
| `jeux/discord/routes/jeuxSpeciaux.js` | Jeux spéciaux sur 7 jours (Mario Flams, Meow, Pont du Troll, Le Coffre, Carte au trésor) et le Pokédex (jeu quotidien, `/pokemon`) |
| `jeux/discord/routes/duels.js`        | `/blackjack`, `/gobelet`, `/bang`, `/quatre`, `/punto`, `/frise`, `/potato`, `/bac`, `/pendu`, `/pendu-generator` et leurs boutons de duel |
| `jeux/discord/routes/bredele.js`      | `/bredele` et ses boutons (`bredele_choix`, `bredele_regles`), route légère (image du Ticket d'Or chargée seulement à sa découverte) |

| `jeux/discord/routes/boss.js`         | Boutons du Boss (`boss_*`), seule interaction admise hors serveur (MP) |

⚠️ Les `custom_id` et noms de commandes doivent rester disjoints de ceux des modules TrustRoyale : l'ordre des modules n'est pas un mécanisme de priorité.

### Table d'aiguillage (chargement des routes à la demande)

`jeux/api/discord.js` n'importe statiquement aucune route : après la signature, le contrôle de serveur (`AUTHORIZED_GUILD_IDS`, exception `estBoutonBoss()` hors serveur) et celui des quotas par jour des commandes (`@clash/commun/quotasCommandes.js`, voir « Quotas des commandes » dans `CONTRIBUTING.md` à la racine), il lit `jeux/discord/routes/aiguillage.js` (sans dépendance) et ne charge, par `import()` mis en cache dans l'instance, que la route de l'interaction : une instance froide évite ainsi les ~165 modules des autres routes (dont `@resvg/resvg-js`). Chaque route envoie elle-même sa réponse (`type: 5`, `6`, `7` ou `9`) dès qu'elle reconnaît l'interaction ; l'import d'une seule route reste plus court que l'ancien import statique de toutes les routes.

- **Commandes slash** (`ROUTE_PAR_COMMANDE`, sur `data.name`) : `kevina`, `kevina-champions`, `aide` → `miniJeux` ; `blackjack`, `gobelet`, `bang`, `grille`, `quatre`, `punto`, `frise`, `potato`, `bac`, `pendu`, `pendu-generator` → `duels` ; `pokemon` → `jeuxSpeciaux` ; `bredele` → `bredele`.
- **Familles de `custom_id`** (`ROUTE_PAR_FAMILLE`, texte avant le premier `_` ou `:`, boutons, selects et modales) : `boss` → `boss` ; `frame`, `synopsis`, `platpays`, `cachecache`, `pendu`, `zoom`, `zoom2`, `pelemele`, `trivia`, `triviageek`, `intrus`, `sekoidon`, `yeux`, `minijeux` → `miniJeux` ; `pokedex`, `coffre`, `pont`, `marioclash`, `meow` → `jeuxSpeciaux` ; `blackjackduel`, `gobeletduel`, `grilleduel`, `quatreduel`, `puntoduel`, `friseduel`, `potatoduel`, `bacduel`, `penduduel` → `duels` ; `bredele` → `bredele`.
- **Règle** : tout nouveau nom de commande ou nouvelle famille de `custom_id` s'ajoute à la table dans le même changement. `aiguillage.test.js` le vérifie (commandes de `JEUX_COMMANDS`, familles reconnues par chaque route, familles émises par les handlers).
- **Repli** : une interaction absente de la table charge et essaie les routes dans l'ordre `boss`, `miniJeux`, `jeuxSpeciaux`, `duels`, `bredele` ; une interaction connue que sa route ne traite pas (bouton périmé) essaie ensuite les autres, puis reçoit 400. Un oubli dans la table ne coûte donc que le chargement des 5 routes.

---

## Documentation par type de jeu

| Fichier | Contenu |
| ------- | ------- |
| [`docs/mini-jeux.md`](docs/mini-jeux.md) | Mini-jeux hebdomadaires : fonctionnement commun (groupes, alternance, saison, Redis, images, récap de fin de saison, récap hebdomadaire du salon général), puis une section par jeu |
| [`docs/jeux-speciaux.md`](docs/jeux-speciaux.md) | Jeux spéciaux : fonctionnement commun, crons GitHub Actions, une section par jeu, Pokédex (jeu quotidien) |
| [`docs/duels.md`](docs/duels.md) | Duels à la demande : fonctionnement commun, faces de dé, cartes de Punto, une section par duel |
| [`docs/passeport-boss.md`](docs/passeport-boss.md) | Passeport mensuel et Boss de fin de saison |
| [`docs/bredele.md`](docs/bredele.md) | Fortune Bredele (`/bredele`) : prédiction du jour, messages, tirage, boîte et Ticket d'Or, salon permis |

Une section citée ailleurs (« voir « Jeux spéciaux : fonctionnement commun » ») se trouve dans le fichier de son type.

---


## Exceptions Clash Royale

Kévina est conçue pour tourner sur n'importe quel serveur : aucune référence à Clash Royale (données, API, images de cartes, `@clash/clash-royale`) hors des exceptions ci-dessous, à tenir à jour. Tout nouveau jeu est sans lien avec Clash Royale.

- **Trivia** (`jeux/data/triviaclash/trivia-clash.json`) : thème Clash Royale, joué dans le groupe 🧐 Curiosités jusqu'en décembre 2026, remplacé par Sékoidon ensuite.
- **Mario Flams** : préfixe `marioclash` des identifiants internes (Redis, `custom_id`, routes, scripts, image de la galerie du site).
- **Culture générale** : quelques entrées isolées de catalogues (Frise : sortie de Clash Royale ; Zoom logo : Supercell).

Vérification : `rg -i "clash|royale|élixir|supercell" jeux/` ne doit renvoyer que ces exceptions (et le préfixe de paquet `@clash/`).

---

## Jeux supprimés

Tamagotchi, Boss Raid, l'ancien Bang! (sans rapport avec le duel Bang!), le Quiz, Qui est-ce ?, Robinson, Goblin Hunters, ainsi que Blackjack et le Jeu du Gobelet en version 7 jours (jeux spéciaux ; leurs duels restent), Pile Poil (jeu quotidien, remplacé par le Pokédex), Anagram, Palette, La Juste Carte et Blind Royale (mini-jeux hebdomadaires), Six, Tourneboule et Mascarade (duels) : code, données, images, workflows et scripts supprimés, ainsi que les noms français des cartes (`cardNames.json`) et leurs scripts d'enrichissement. Règles, barèmes et clés Redis : historique git (`jeux/CONTRIBUTING.md` avant le 25/11/2026 ; avant le 30/11/2026 pour Qui est-ce ? et Mascarade ; avant le 02/12/2026 pour Pile Poil ; `jeux/docs/jeux-speciaux.md` avant le 17/12/2026 pour Robinson, Goblin Hunters, Blackjack et le Jeu du Gobelet).

- Leurs résultats n'apparaissent plus dans le bouton « 📊 Stats ». Leurs clés Redis restent en place sur la base actuelle, sauf celles de Robinson, Goblin Hunters, Blackjack et du Jeu du Gobelet en version 7 jours (`robinson:*`, `goblinhunters:*`, `blackjack:*`, `gobelet:*`), purgées ; celles des duels (`blackjackduel:*`, `gobeletduel:*`) sont intactes.
- Les avatars « clay » (`jeux/data/avatars/`, Blob `avatars/clay-XX.png`) servent au Pont du Troll et à `avatarsDiscord.js`.

## Remise à zéro des données des jeux

`node --env-file=.env jeux/outils/bascule/purgeRedis.mjs` (aperçu, n'efface rien ; `--ecrire` pour effacer) efface les clés Redis des jeux sans toucher à TrustRoyale, qui partage la base (classement : `jeux/outils/bascule/purgeJeux.js`, tests `purgeJeux.test.js`). Chaque clé est classée par son préfixe :

- **gardée** : préfixes de TrustRoyale, compteurs `quota:` (partagés par les deux bots), `bredele:` (anti-répétition, boîte et gagnants du Ticket d'Or de Fortune Bredele), le tampon Fortune Bredele du passeport (`passeport:<seasonId>:<discordId>:bredele`, motif de `MOTIFS_GARDES` : bredele ouverts sur Alsace Commu avant la bascule) et `bacduel:ajouts` (mots du Petit Bac validés à la main) ;
- **effacée** : préfixe d'un jeu, actuel ou supprimé (`PREFIXES_JEUX`) ;
- **inconnue** : jamais effacée, listée pour vérification.

Tout nouveau préfixe de clé d'un jeu s'ajoute à `PREFIXES_JEUX` dans le même changement (sinon il échappe à la purge), tout nouveau préfixe de TrustRoyale à `PREFIXES_GARDES`.
