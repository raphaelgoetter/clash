# 🎲 Kévina : Mini-jeux hebdomadaires

Partie de la documentation des jeux ; architecture, périmètre, routes et conventions communes : [`jeux/CONTRIBUTING.md`](../CONTRIBUTING.md). Source de vérité : à consulter avant de modifier un jeu de ce type, et à mettre à jour dans le même changement.

## Mini-jeux hebdomadaires : fonctionnement commun

S'applique à Frame, Trivia, Trivia Geek, L'Intrus du Pokédex, Dans les yeux, Sékoidon, Pendu, Synopsis éclaté, Pêle-mêle, Zoom truc, Zoom logo et Plat Pays. Chaque section de jeu ne décrit que ses spécificités. Cache-cache (jeudi, hors paires) n'en reprend que les salons, le ping, la pause et les conventions Redis et de scripts : voir sa section.

### Groupes et alternance saisonnière

Cinq groupes ; chacun fait tourner **un seul jeu par saison** (voir « Saison et numérotation des manches »), en alternance. Source de vérité : `jeux/services/refonte.js` (`REFONTE_PAIRS`, `REFONTE_SEASON` = 138, novembre 2026, pour les 5 groupes). Écart à la saison de bascule pair → 1er jeu, impair → 2nd ; avant la bascule, aucun jeu (`getRefonteGame()` → `null`).

| Groupe (clé technique) | Libellé            | Pair / impair                              | Publication (UTC)             | Workflow              | Orchestrateur                     | npm         |
| ---------------------- | ------------------ | ------------------------------------------ | ----------------------------- | --------------------- | --------------------------------- | ----------- |
| `culture`              | 🎬 Ciné-club       | Synopsis éclaté / Trouve le film (Frame)   | mercredi 18:06 (`6 18 * * 3`) | `jeux-culture.yml`    | `jeux/scripts/postJeuxCulture.js` | `culture:*` |
| `lettres`              | 🔤 Jeux de mots    | Concept, puis Pendu / Pêle-mêle           | samedi 18:10 (`10 18 * * 6`)   | `jeux-de-lettres.yml` | `postJeuxDeLettres.js`            | `lettres:*` |
| `visuels`              | 📸 Coup d'œil      | Zoom logo / Plat Pays                      | vendredi 18:08 (`8 18 * * 5`) | `jeux-visuels.yml`    | `postJeuxVisuels.js`              | `visuels:*` |
| `aveugle`              | 🧠 Culture gé      | Trivia Geek / L'Intrus du Pokédex, puis Dans les yeux | lundi 18:02 (`2 18 * * 1`)    | `jeux-aveugle.yml`    | `postJeuxAveugle.js`              | `aveugle:*` |
| `clash`                | 🧐 Curiosités      | Trivia, puis Sékoidon / Zoom truc          | mardi 18:04 (`4 18 * * 2`)    | `jeux-clash.yml`      | `postJeuxClash.js`                | `clash:*`   |

Tous les groupes publient entre 18:02 et 18:10 UTC, Cache-cache le jeudi à 18:12 (`12 18 * * 4`, `jeux-cachecache.yml`) et le récap hebdomadaire du salon général le dimanche à 18:14 (`14 18 * * 0`, `jeux-recap-semaine.yml`) : une minute paire distincte par jeu, jamais l'heure ronde, soit vers 19h à Paris en hiver et 20h à l'heure d'été (les crons GitHub sont en UTC). Service d'alternance par groupe : `jeux/services/jeux<groupe>.js` (`getActive<…>Game`, suivi `<groupe>:last_season_id`).

### Mettre en pause les mini-jeux hebdomadaires

Pause : commenter le `schedule` des 5 workflows du tableau ci-dessus et de `jeux-cachecache.yml` et `jeux-cachecache-minuit.yml` (seul `workflow_dispatch` reste, pour un lancement manuel). Pendant la pause :

- aucune nouvelle manche ni récap de fin de saison n'est publié ; les dernières manches publiées restent jouables ;
- les tampons « jeux » et « manches » du passeport (`jeux/docs/passeport-boss.md`) ne peuvent plus être validés, donc aucun passeport complet ni Boss pour les saisons concernées.

Reprise : décommenter ces `schedule`. L'alternance reprend d'elle-même selon la saison en cours (`getRefonteGame`). Avant de reprendre, lire les 5 clés `jeux<groupe>:last_season_id` (`jeuxculture`, `jeuxdelettres`, `jeuxvisuels`, `jeuxaveugle`, `jeuxclash`) : si elles valent la saison en cours, ne rien faire ; si elles désignent une saison passée sans manche, les supprimer, sinon le premier passage poste le récap de cette saison vide. Clé absente (base Redis neuve) : aucun récap.

- Les clés de groupe et `<groupe>:last_season_id` sont des identifiants techniques historiques ; seul le libellé est affiché (`groupLabel`).
- Trivia et Zoom (sous le nom Zoom carte) ont tourné dans d'autres groupes avant novembre 2026 et y gardent leurs résultats : `/kevina` n'attribue une manche à un groupe que si le jeu y était actif pour la saison de la manche (`state.seasonId`). Leur jour de publication dépend aussi de la saison (`publicationWeekday`, `jeuxclash.js`). Zoom truc (décembre, février…) et Zoom logo (novembre, janvier…) ne tombent jamais le même mois. Une manche plus ancienne que la saison précédente n'est jamais affichée comme en cours (`resolvePairGame`).
- Remplacement d'un jeu de paire (`REMPLACEMENTS`, `refonte.js`) : à partir de sa saison, le nouveau jeu prend la place de l'ancien dans l'alternance (`getRefonteGame`, `getWiredGame`) ; l'ancien garde ses saisons passées (récap, historique). Sékoidon remplace ainsi le Trivia à partir de janvier 2027 (saison 140) ; le Trivia garde novembre 2026.
- Un jeu n'est lancé que s'il figure dans `REFONTE_PRETS` (`getWiredGame`), dans sa propre paire, et dans les tables `*_BY_GAME` de l'orchestrateur. Sinon l'orchestrateur poste quand même le récap du jeu qui se termine, puis échoue explicitement (« pas encore prêt »), et `/kevina` n'affiche jamais ce jeu.
- Catalogue Trivia Geek : `jeux/data/triviageek/trivia-geek.json`, même format que `trivia-clash.json` (bonne réponse suffixée « √ », parcouru dans l'ordre, ajouts en fin de fichier) plus `numero` (repère humain, 1 = première manche, à garder égal à la position dans le fichier), `titre` (titre humoristique affiché avec la question) et `sourceUrl`. Chaque réponse est vérifiée par une source web avant d'entrer au catalogue.
- Brancher un nouveau jeu : l'ajouter à `REFONTE_PAIRS` et `REFONTE_PRETS`, aux 4 tables de l'orchestrateur et à la paire de `minijeux.js`.

Les orchestrateurs sont les **seuls points d'entrée en production**. À chaque passage :

1. Changement de saison détecté via un suivi **partagé** (`<groupe>:last_season_id`, ex. `jeuxvisuels:last_season_id`, `getLastKnownSeasonId`/`setLastKnownSeasonId`) → récap de fin de saison du jeu qui vient de finir. ⚠️ Ce suivi doit rester indépendant de `<jeu>:state` : le jeu qui reprend la main ne verrait sinon la transition que deux saisons plus tard. Jamais en dry-run (aucune écriture Redis).
2. Gating (sauf `--force`/`--dry-run`) : bon jour UTC, puis `alreadyPostedThisWeek()` du jeu actif (date UTC de `<jeu>:state.startedAt` = aujourd'hui).
3. Délégation à `post<Jeu>(channelId, { force: true, skipSeasonRecap: true, noPing, isPublic })` (récap : `postSeasonRecap(…, { noPing, isPublic })`).

`skipSeasonRecap` n'a d'effet que sur Frame et Zoom truc (accepté et ignoré par les autres) : un appel direct (`post<Jeu>.js`) de ces deux jeux détecte lui-même le changement de saison sur son propre état et poste le récap. Pour les autres jeux, le récap n'est posté **que** par l'orchestrateur. Les scripts `jeux/scripts/post<Jeu>.js` restent utilisables pour un test ou un rattrapage d'un jeu précis.

Chaque service réexporte `getCurrentSeasonId()` depuis `jeux/services/saison.js` (aucun appel à l'API Clash Royale).

### Salons, ping et variables d'environnement

- Salon de test `DISCORD_CHANNEL_JEUX_TEST`, salon public `DISCORD_CHANNEL_JEUX_PUBLIC` : partagés par tous les mini-jeux, ne pas créer de salon dédié.
- Le salon de test ne pingue jamais (`NO_PING = --no-ping || !--public`). ⚠️ Verrou en plus, quel que soit l'appelant : `if (!isPublic) noPing = true;` en tête de chaque `post<Jeu>()` et `postSeasonRecap()` (handlers des 10 jeux et moteur Trivia) ; orchestrateurs et scripts `post<Jeu>.js` passent `isPublic: PUBLIC`. Testé dans `jeux/discord/handlers/miniJeuxPing.test.js` (Pendu, Dans les yeux, jeu à modal, et moteur Trivia : manche et récap). En public, notification du rôle des jeux résolu par son nom (`cibleNotification`/`champsNotification`, voir « Rôle des jeux » dans `jeux/CONTRIBUTING.md`). ⚠️ Le nom doit correspondre exactement au rôle Discord, sinon le ping échoue silencieusement pour tous les jeux.
- Redis : `KV_REST_API_URL`/`KV_REST_API_TOKEN` (Upstash), un préfixe de clés par jeu, aucun partage de données entre jeux.
- Adresse publique des images (embeds) : `URL_JEUX` (`jeux/services/urlJeux.js`), lue dans `JEUX_URL_PUBLIQUE`, `https://kevina-jeux.vercel.app` par défaut. Jamais d'adresse écrite en dur dans un handler.
- Secrets des 5 workflows (et de `jeux-cachecache.yml`, sans `CLASH_API_KEY` ; `jeux-cachecache-minuit.yml` : seulement `DISCORD_TOKEN` et les `KV_*`) : `CLASH_API_KEY`, `DISCORD_TOKEN`, `DISCORD_JEUX_TOKEN`, `DISCORD_JEUX_APP_ID`, `DISCORD_JEUX_GUILD_ID` (passé en `DISCORD_GUILD_ID`), `DISCORD_CHANNEL_JEUX_PUBLIC`, `KV_REST_API_URL`, `KV_REST_API_TOKEN` (GitHub → Settings → Secrets and variables → Actions). Sans les `KV_*`, échec `[Upstash Redis] The 'url'/'token' property is missing`.

### Stockage Upstash Redis : pièges et schéma

- ⚠️ `automaticDeserialization: false` obligatoire : sinon le SDK convertit les IDs Discord (17-19 chiffres) en `Number` et les corrompt. JSON géré à la main (`toJson`/`fromJson`/`hgetallJson`). Avec cette option, `HGETALL` renvoie un tableau plat `[champ1, valeur1, …]` : passer par `pairsToObject()`.
- ⚠️ Client construit paresseusement (`getRedis()`), jamais au chargement du module : les imports ES s'exécutent avant le `dotenv.config()` du script appelant.
- Opérations atomiques (`INCR`, `SADD`, `HSETNX`, `ZINCRBY`) pour la concurrence, sans verrou applicatif.
- Performance (facturé à la commande, base partagée avec TrustRoyale) : pas d'`await` Redis dans une boucle sur les joueurs (pipeline, `MGET`, `Promise.all`) ; pas de `SCAN` sur un chemin de clic : un index SET tenu à l'écriture (amorcé par un seul `SCAN` s'il est absent) ; écritures suivantes (`EXPIRE`, indexation) seulement si `SADD`/`HSETNX` a réellement ajouté (renvoie 1), sinon regroupées en pipeline. Le faux Redis des tests (`packages/commun/testing/fakeRedis.js`) n'implémente qu'un sous-ensemble : l'étendre pour toute nouvelle commande.

Clés communes (`<p>` = préfixe du jeu) :

| Clé                                    | Type                      | Contenu                                                                                                                          |
| -------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `<p>:state`                            | STRING (JSON)             | Manche active (`gameId`, `currentIndex`, `seasonId`, `seasonManche`, `seasonMancheTotal`, `startedAt`, `channelId`, `messageId`) |
| `<p>:participants:<gameId>`            | HASH                      | `discordId → résultat`                                                                                                           |
| `<p>:usernames:<gameId>`               | HASH                      | `discordId → pseudo`                                                                                                             |
| `<p>:attempts:<gameId>:<discordId>`    | STRING (compteur) ou LIST | Tentatives                                                                                                                       |
| `<p>:season:<seasonId>`                | ZSET                      | Score cumulé de la saison (`ZINCRBY`)                                                                                            |
| `<p>:season:<seasonId>:pseudos`        | HASH                      | Pseudos du classement de saison                                                                                                  |
| `<p>:season:<seasonId>:manche_seq`     | STRING (compteur)         | Dernier n° de manche attribué                                                                                                    |
| `<p>:season:<seasonId>:manche_numbers` | HASH                      | `gameId → n° de manche` (`HSETNX`, idempotent)                                                                                   |
| `<p>:archived:<seasonId>`              | HASH                      | `<gameId>:<discordId> → résultat`, `HSETNX` contre le double comptage                                                            |
| `<p>:archived_seasons`                 | SET                       | Index des `seasonId` archivés (`archivesIndex.js`), plus la sentinelle `_amorce`, lu à la place d'un `SCAN` de `<p>:archived:*`   |
| `<p>:posted_games`                     | SET                       | Registre anti-spoiler des `gameId` postés, jamais nettoyé (jeux à image)                                                         |

- `startNewGame()` purge les données de progression de la manche **précédente** ; `<p>:season:*` et `<p>:archived:*` ne sont jamais supprimés automatiquement.
- `<p>:archived_seasons` : alimenté par l'archivage quand `HSETNX` a réellement écrit (`indexerSaisonArchivee()`), effacé par le reset du jeu. Sans la sentinelle `_amorce` (archives antérieures à l'index, reset), `clesArchives()` fait un seul `SCAN` puis enregistre les saisons trouvées et la sentinelle : aucun script de migration.
- Changement de saison : une nouvelle clé `<p>:season:<seasonId>` suffit, aucune remise à zéro. Les points d'une réponse vont à la saison de la manche (`state.seasonId`), jamais à celle du jour : une manche publiée en fin de mois reste créditée à son mois.
- `npm run <jeu>:reset` efface tout l'état du jeu (manche, historique, scores). **Destructif**.

### Saison et numérotation des manches

- **Une saison = un mois calendaire**, du 1er à minuit au 1er du mois suivant, **heure de Paris**, indépendamment des saisons Clash Royale. Source de vérité : `jeux/services/saison.js` (`seasonIdForDate`, `getCurrentSeasonBounds`, `countRemainingWeekdayOccurrences`/`countRemainingWednesdays`), testée par `saison.test.js`.
- Identifiant technique : un entier par mois, qui prolonge l'ancienne numérotation (octobre 2026 = 137, novembre = 138…), jamais affiché aux joueurs. Les clés `<jeu>:season:<id>` / `<jeu>:archived:<id>` et l'alternance continuent sans migration. ⚠️ Les archives antérieures à novembre 2026 ont été numérotées selon les saisons Clash Royale (bornes au 1er lundi du mois), mais leur numéro désigne le même mois.
- Affichage « **Saison d'Octobre · Manche N/X** » (post, DM) via `nomSaison(seasonId)`.
- N relatif à la saison (`assignSeasonMancheNumber()` : `INCR` + `HSETNX`), X = N + nombre d'occurrences restantes du jour de publication avant la fin de la saison (`computeSeasonMancheTotal`, `countRemainingWednesdays`/`countRemainingWeekdayOccurrences`).
- La progression dans le catalogue (`currentIndex`) est indépendante de la saison et boucle au début une fois épuisée.

### Interactions Discord

- Bot en webhook HTTP uniquement (pas de Gateway ni d'intent `MESSAGE_CONTENT`) : les réponses libres passent par une **Modal** (réponse `type: 9`, `custom_id: <jeu>_answer_modal:<gameId>`). La soumission arrive avec `body.type === 5` (`MODAL_SUBMIT`), à ne pas confondre avec la réponse `type: 5` (`DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE`).
- Routage des boutons/modals : `jeux/discord/routes/miniJeux.js` (`routeMiniJeux`, appelé par `api/discord/interactions.js`).
- Normalisation des réponses : `normalizeAnswer()` (`packages/commun/textNormalize.js` : minuscules, accents et ponctuation retirés).
- Scores personnels d'un joueur : bouton « 🛂 Mon passeport » de `/kevina`, aucune commande par jeu.
- Textes communs : le post se termine par « **Merci de ne pas spoiler, sinon c'est pas drôle !** » (Pêle-mêle : « ni tricher ») ; barèmes en « pt »/« pts » ; pied « 👥 12 participants · 📆 Nouvelle manche : <jour> prochain. » (`piedProchaineManche`, compteur absent tant qu'il n'y a aucun participant ; Plat Pays : crédit photo juste avant 📆). MP de fin de manche : « **<réponse>**, bien trouvé ! », score de la manche et total de la saison, sans rang d'arrivée.
- Bouton « ⏮️ Manche précédente » sur le post de chaque jeu (`<jeu>_precedente`, sans gameId, routé par `MANCHE_PRECEDENTE` dans `routes/miniJeux.js`) : réponse éphémère avec la solution de la manche précédente **du même jeu** et le résultat du joueur, rien dans le post public. Manche retrouvée sans clé dédiée par `trouverManchePrecedente()` (`jeux/services/manchePrecedente.js`) dans `<p>:season:<id>:manche_numbers` : plus grand numéro sous la manche en cours dans sa saison, sinon dernière manche des 6 saisons d'avant (le jeu ne tourne qu'un mois sur deux). Résultat lu dans `<p>:archived:<id>` (« ✅ Tu avais trouvé (8 pts). », sinon « Tu n'avais pas trouvé. »). Dernière ligne, ajoutée par `creerHandlerManchePrecedente` : joueurs ayant trouvé (score > 0 dans `<p>:archived:<id>`, `lireTrouveurs()`, un seul `HGETALL`), du plus rapide au plus lent (`solvedAt`, Pêle-mêle : score décroissant, option `parScore`), 20 pseudos cités au plus (`MAX_TROUVEURS_CITES`) : « 👥 25 joueurs avaient trouvé : A, B, … et 5 autres. », sinon « 👥 Personne n'avait trouvé. » (Pêle-mêle : « … avaient trouvé au moins un nom », option `trouve`). Rendu commun `jeux/discord/handlers/manchePrecedente.js` (`creerHandlerManchePrecedente`, `decrireParReponse`) : réponse (libellé du récap de saison) et, pour Frame, Zoom truc (`stage=reveal`), Zoom logo (`stage=reveal`) et Plat Pays, l'image entière. QCM : question, bonne réponse avec sa lettre (`<p>:order:<gameId>`), explication éventuelle et image de la manche (Intrus, Sékoidon), bouton sur une seconde ligne. Pêle-mêle : voir sa section. Manche introuvable : « Pas encore de manche précédente. »
- Nombre de participants (`participantsManche.js`) : l'embed publié est gardé dans l'état (`state.embed`, aussi au repost) ; `suivreParticipants` enveloppe les handlers de réponse, d'indice et de bouton QCM, compte les joueurs de la manche (`countPlayers` : clé `<jeu>:usernames:<gameId>`, toute tentative, tout indice ou toute résolution, y compris du premier coup sans indice ; QCM : `<jeu>:participants:<gameId>` ; Pêle-mêle : `countParticipants`, au moins un nom trouvé) avant et après l'interaction, et ne réécrit que le pied du post quand le nombre augmente (`editRoundMessage`, best-effort). Même URL d'image : la pièce jointe déjà envoyée est gardée, sans nouveau rendu. Une manche publiée avant ce compteur (sans `state.embed`) n'en affiche pas.

### Images servies et anti-spoiler

- Routes d'images : `jeux/server/imageRoutes.js` (servi par `jeux/api/images.js`, projet `kevina`). URL d'embed `${URL_JEUX}/api/<jeu>/image?gameId=<gameId>&v=<horodatage>`, envoyée à Discord en pièce jointe par `fetchDiscord()` (voir « Images des messages en pièces jointes » dans `jeux/CONTRIBUTING.md`).
- ⚠️ `gameId` épingle l'image de **cette** manche (sinon les anciens messages affichent la manche en cours quand le proxy Discord revalide son cache). La route refuse tout `gameId` jamais posté (registre `<p>:posted_games` ou équivalent), donc aucune manche future devinable. `v` n'est qu'un cache-buster.
- `Cache-Control` (réponses 200 seulement, jamais les 404) : `public, max-age=31536000, s-maxage=31536000, immutable` quand l'URL désigne une manche déjà postée dont l'image ne change plus (Frame avec `gameId`, Zoom truc, Zoom logo et Dans les yeux `gameId` + `stage`, Plat Pays, Sékoidon) ; `public, max-age=86400, s-maxage=86400` pour les illustrations fixes et les rendus sans état (`d` dans l'URL) ; `no-store` dès que l'image reflète un état courant (Frame sans `gameId`, Pêle-mêle) ou dépend d'un état Redis absent de l'URL (Intrus : ordre des Pokémon, retiré quand le catalogue boucle). Tout ce qui détermine l'image doit figurer dans l'URL pour la mettre en cache.
- Seules les illustrations fixes de `jeux/public/images/` sont exposées statiquement ; aucun asset de `jeux/data/` ne l'est.
- ⚠️ Zoom truc, Zoom logo, Dans les yeux, Plat Pays, Sékoidon, L'Intrus du Pokédex (artworks), les avatars « clay » (`avatars/`) et les polices `data/fonts/*.ttf` sont lus depuis Vercel Blob privé (`readBlobAsset`/`readBlobFontPath`/`readGameFontPaths`, `packages/commun/blobAssets.js`, nécessite `BLOB_READ_WRITE_TOKEN`) : le dossier `jeux/data/jeux-visuels/` est trop lourd pour le bundle. Après toute régénération d'images : `npm run assets:upload-blob -- <préfixe>`, avec le préfixe le plus précis possible (ex. `jeux-visuels/platpays`) : le script n'envoie que les chemins qui commencent par ce préfixe, et `jeux-visuels` seul renvoie plus de 400 fichiers.
- ⚠️ Un service ne déclare jamais de constante pointant sur un **dossier** de `jeux/data/` (ex. `DATA_DIR = path.resolve(…, "intrus")` puis `path.join(DATA_DIR, "x.json")`) : `@vercel/nft` embarque alors le dossier entier, images comprises, dans chaque fonction qui importe le service et chaque déploiement retenu (quota Functions Storage). Écrire le chemin complet de chaque fichier lu (`path.resolve(__dirname, "..", "data", "jeux-visuels", "intrus", "intrus.json")`).
- ⚠️ Rendu SVG → PNG par `@resvg/resvg-js` : tout texte exige la police embarquée (`fontFiles` + `loadSystemFonts: false`), sinon il est invisible sur Vercel, sans erreur. Polices : `readGameFontPaths()` (`packages/commun/blobAssets.js`) charge Inter puis trois sous-ensembles Noto de repli (`data/fonts/Noto*-subset.ttf` : lettres mathématiques stylées 𝕄 𝐋 𝑨, symboles ✰ ♛ et une cinquantaine d'emojis monochromes courants), pour les pseudos stylés ; un repli absent de Blob est ignoré. Format TTF obligatoire (resvg ne lit pas le WOFF/WOFF2), sous-ensembles à garder légers (environ 250 Ko au total). Le SVG passe par `texteAffichable()` (`packages/commun/texteImage.js`) avant `new Resvg` : petites capitales (ᴄ ᴅ…) remplacées par des capitales, sélecteurs de variante U+FE0F retirés (sinon le repli échoue sur tout le texte). Pseudos tronqués avec `tronquer()` du même module (graphèmes, jamais `.length`).

### Récapitulatif de fin de saison

Posté sur le salon public juste avant la manche 1 de la nouvelle saison (jamais en DM) :

- classement final (`computeSeasonRanking`), félicitations au(x) vainqueur(s) avec gestion des ex aequo ;
- médailles 🥇🥈🥉 uniquement pour un rang non partagé (`findTiedRank`), sinon numéro au point échappé (« 2\. », voir `jeux-speciaux.md` : Discord renumérote une liste « 1. ») ;
- scores à 0 exclus, 20 joueurs max (`SEASON_RECAP_MAX_PLAYERS`, puis « … et X autres joueurs ») ;
- liste des manches jouées avec leur libellé ;
- rien n'est posté si personne n'a marqué.

Prévisualisation : `npm run <groupe>:public:dry` ou `<jeu>:test:dry`.

### ⚡ Les plus rapides (salon général)

Dès que **3 joueurs** (`SEUIL_RAPIDES`) ont trouvé une manche, Kévina poste dans le salon **général** la liste de ces 3 premiers, du plus rapide au moins rapide, avec le délai depuis la publication de la manche. Un seul message par manche ; une manche où moins de 3 joueurs trouvent n'en produit aucun. Service `jeux/services/plusRapides.js`, publication `jeux/discord/handlers/plusRapides.js` (`signalerTrouve()`, appelée par chaque jeu juste après une bonne réponse, best-effort).

- **Jeux** (`JEUX_RAPIDES`) : Trouve le film, Synopsis éclaté, Pendu, Zoom truc, Zoom logo, Plat Pays, Dans les yeux, et Pêle-mêle (joueur qui a trouvé **tous** les mots, heure du dernier mot). Exclus : les QCM (Trivia Geek, Sékoidon : on y répond en quelques secondes) et Cache-cache.
- **Heure retenue** : celle de la bonne réponse (`solvedAt`, Pendu : fin de la partie, Pêle-mêle : `lastFoundAt`), jamais celle de la première interaction ; délai = cette heure moins la publication (`startedAt`), écrit « 42 s », « 2 min 13 s », « 1 h 5 min », « 2 j 3 h » (`formaterDelai()`).
- **Message** : `# ⚡ <jeu> : les 3 plus rapides`, puis « Le mini-jeu du Plat Pays a commencé, trois participants ont déjà trouvé la bonne réponse, à toi de jouer dans #mini-jeux ! » (article et bonne réponse propres à chaque jeu dans `JEUX_RAPIDES` : « du Pendu… trouvé le mot », « de Pêle-mêle… trouvé tous les mots » ; mention du salon de la manche), puis une ligne `1\. Pseudo (délai)` par joueur. Pseudos en texte, **jamais de ping** (`allowed_mentions: { parse: [] }`).
- **Salon** : manche du salon public des jeux → `DISCORD_CHANNEL_GENERAL` (à configurer sur le projet Vercel `kevina` : sans elle, les joueurs sont notés et le message part à la première bonne réponse qui suit sa configuration) ; manche d'un autre salon (test) → ce salon.
- **Redis** (`<préfixe>:rapides:<gameId>`, TTL 10 jours) : ZSET discordId → heure de la bonne réponse (un joueur compté une fois), `:pseudos`, `:poste` (SET NX : message posté une seule fois, même pour deux réponses à la même seconde). Une fois le message posté, une seule commande par bonne réponse.
- Le récap du dimanche garde sa ligne « ⚡ Les plus rapides » (premier de chaque manche de la semaine, voir ci-dessous).

### Récap hebdomadaire (salon général)

Chaque dimanche soir (seul jour sans mini-jeu), Kévina poste dans le salon **général** un récap de la semaine des jeux, destiné aux membres qui ne jouent pas encore. Service `jeux/services/recapSemaine.js` (collecte en lecture seule, `construireRecap()` pure, tests `recapSemaine.test.js`), publication `jeux/discord/handlers/recapSemaine.js`, script `jeux/scripts/postRecapSemaine.js`, cron `jeux-recap-semaine.yml` (dimanche 18:14 UTC, `14 18 * * 0` ; le script refuse un autre jour UTC sans `--force`).

- **Semaine** : du lundi minuit (heure de Paris, `debutSemaine()`/`semaineDe()` de `saison.js`) jusqu'à la publication.
- **Message** : un embed, titre `#` puis sections `##`, illustration de la taverne (`TAVERNE_IMAGE_URL`, `jeux/public/images/recap/taverne.webp`), pseudos en texte. **Jamais de ping**, même en public (`allowed_mentions: { parse: [] }`), aucun `content`.
  1. `# 🎲 La semaine des jeux` : joueurs distincts, participations aux mini-jeux (« N participations aux mini-jeux » = couples joueur × manche du registre), duels joués (« N duels joués » = parties de duel terminées, victoires, défaites et nuls ; un chiffre nul n'est pas affiché). Chaque chiffre est suivi de son écart avec la semaine précédente (« (+3) », « (-5) », « (=) », `ecart()`), lu dans le registre de la semaine d'avant (semaine entière, Pokédex : les 7 jours de jeu précédents) ; pas d'écart si ce registre est vide.
  2. `## 🆕 Nouveauté(s)`, si une nouveauté est à annoncer (voir plus bas).
  3. `## ✨ Faits marquants`, **une ligne par catégorie**, au plus 3 noms (`MAX_NOMS`) puis « et X autres », catégorie absente sans événement :
     - ⚔️ Duel le plus joué et duel le moins joué de la semaine, parmi ceux joués au moins une fois (`duelsExtremes()`, registre `hebdo:<semaine>:duels:jeux`, noms `NOMS_DUELS`) : « Punto (23 parties), le moins joué : Pendu (2 parties) » ; seulement le plus joué si un seul duel a été joué.
     - ⚡ Les plus rapides : premier à trouver chaque manche publiée dans la semaine (heure de réponse `solvedAt` des archives, réponse juste seulement), regroupés par joueur : « Alice (Plat Pays, Pendu) » (`NOMS_MINI_JEUX`). Pêle-mêle : premier à trouver **tous** les mots de la manche (`completsPeleMele()` : nombre de mots `totalValidWords` lu dans l'état de la manche en cours, heure du dernier mot trouvé `lastFoundAt`) ; personne si aucun joueur n'a tout trouvé.
     - 🫣 Cache-cache (manche publiée dans la semaine) : « Kévina trouvée jeudi en 23 essais » (`state.trouve`), sinon « Kévina n'a pas encore été trouvée ».
     - 🔥 Records du mois des duels établis dans la semaine et toujours en place (liste `jeux/services/recordsDuels.js`, partagée avec `/kevina`), séries de moins de 3 victoires exclues (`SEUIL_SERIE` : les records repartent de zéro le 1er) ; records en points (Blackjack, Gobelet) tous comptés ; nombre de records par joueur : « libertade (4 records) », tous les joueurs cités (pas de limite `MAX_NOMS`, au plus un par record de `RECORDS_DUELS`).
     - 🎨 Skins du Pokédex gagnés dans la semaine (événements `skin`), regroupés par joueur : « Chloé (🌈 Mewtwo, 👑 Pikachu) ».
     - 🛂 Passeports devenus complets dans la semaine (registre `hebdo:<semaine>:passeports`, pseudo demandé à Discord).
  4. « Viens jouer dans #mini-jeux (rôle <rôle des jeux> dans le salon « Rôles-et-notifs »). » : mention du salon `DISCORD_CHANNEL_JEUX_PUBLIC` (`<#id>`) ; endroit où prendre le rôle réglé par `OU_PRENDRE_ROLE` de `jeux/serveur.js` (La Resistance : salon « Rôles-et-notifs » nommé en texte ; Alsace Commu : `<id:customize>`, lien Discord vers « Salons et rôles ») ; rôle par `texteRoleJeux()` (voir « Rôle des jeux » dans `jeux/CONTRIBUTING.md`).
- **Semaine calme** : moins de 3 joueurs (`MIN_JOUEURS`), rien n'est posté.
- **Données** :
  - joueurs, manches et duels (au total et par duel) : registre de la semaine du passeport (`lireHebdo()`, voir `jeux/docs/passeport-boss.md`), plus les collectionneurs du Pokédex (`pokedex:joueurs:<jour>`) ;
  - Pokédex : jours de jeu de la publication du jour et des 6 précédents, seulement si le Pokédex a publié dans la semaine (`pokedex:evenements:<jour>`, type `skin`).
  - Une manche compte pour la semaine de la première interaction du joueur avec elle dans le mois ; un joueur qui n'a que perdu ses duels n'est pas compté.
- **Nouveautés** : annoncées une seule fois, au premier récap publié dans les 30 jours suivant le lancement. Nouveaux mini-jeux des paires : automatiques (`REMPLACEMENTS` de `refonte.js`, s'ils sont dans `REFONTE_PRETS`, datés du 1er de leur saison). Autres lancements (jeu quotidien, duel, jeu spécial) : **ajouter une entrée à `NOUVEAUTES`** (`cle`, `date` du lancement, `texte`) dans le même changement que le lancement.
- **Redis** (écrit seulement après une publication `--public`) : `recapsemaine:derniere` (semaine du dernier récap publié, anti-doublon sauf `--force`), `recapsemaine:nouveautes` (SET des clés de nouveautés annoncées).
- **Variables** : `DISCORD_CHANNEL_GENERAL` (salon général, `--public`), `DISCORD_CHANNEL_JEUX_TEST` (sinon), `DISCORD_CHANNEL_JEUX_PUBLIC` (lien du message) ; secrets GitHub du workflow : ceux de Cache-cache plus `DISCORD_JEUX_CHANNEL_GENERAL` (passé en `DISCORD_CHANNEL_GENERAL`). Le bot des jeux doit pouvoir écrire et joindre des liens dans le salon général.
- **Scripts** : `recapsemaine:test` (salon de test, `--force`), `recapsemaine:test:dry`, `recapsemaine:public` (cron), `recapsemaine:public:dry` (aperçu console, sans écrire ni poster).

### Scripts npm (convention)

Dans le `package.json` racine (`node jeux/scripts/…`) :

| Commande                                                  | Effet                                                                                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `<groupe>:test` / `:test:dry` / `:public` / `:public:dry` | Orchestrateur (`culture`, `lettres`, `visuels`, `aveugle`, `clash`) ; `:public` = cron |
| `<jeu>:test`                                              | Nouvelle manche sur le salon de test, sans ping                                        |
| `<jeu>:test:dry`                                          | Aperçu console (+ récap éventuel), sans écrire ni poster                               |
| `<jeu>:public` / `:public:dry`                            | Post direct sur le salon public (avec ping), hors orchestrateur (les 10 jeux)          |
| `<jeu>:scores`                                            | Classement de la manche en cours + score de saison (+ joueurs n'ayant pas encore joué) |
| `<jeu>:reset`                                             | Remise à zéro complète. **Destructif**                                                 |

Les scripts propres à un jeu sont listés dans sa section.


## Frame (devine le film)

Groupe « 🎬 Ciné-club » (mercredi soir), en alternance avec Synopsis éclaté. Une image de film, les joueurs devinent le titre. Service `jeux/services/frames.js`, handler `jeux/discord/handlers/frames.js`.

### Barème

`computeScore(attemptsIncorrects, hintsUsedCount)` = `max(1, 10 − 2 × tentatives incorrectes − 3 × indices)` : 10 pts au 1er coup sans indice, −2 par tentative incorrecte, −3 par indice (2 indices : `indice1`, `indice2`), **plancher 1**. La tentative gagnante n'est pas comptée comme incorrecte.

### Réponse

Bouton « Répondre » → Modal. `checkAnswer()` : la réponse normalisée doit **contenir** un terme de `accepte` et **aucun** terme de `refuse`. Ex. `The Dark Knight` (`accepte: ["knight"]`, `refuse: ["rises", "joker"]`) : « dark knight » accepté, « the dark knight rises » refusé.

DM de fin de manche au joueur qui trouve.

### Données

- `jeux/data/frames/frames.json` : liste ordonnée (`image`, `indice1`, `indice2`, `titre`, `accepte`, `refuse?`), éditée à la main, parcourue dans l'ordre en boucle. `gameId` = nom du fichier image sans extension.
- `jeux/data/frames/images/*.webp`, servies uniquement par `GET /api/frames/image?gameId=` (`getFrameImageByGameId()`, garde `frame:posted_games`).

### Redis (`frame:*`)

Schéma commun, plus `frame:hints:<gameId>:<discordId>` (SET des indices pris). `frame:attempts:*` est un compteur `INCR`.

### Scripts npm spécifiques

`frame:move` : reposte la manche active dans un autre salon sans la faire avancer.


## Trivia, Trivia Geek, L'Intrus du Pokédex et Sékoidon (QCM)

Quatre instances du même moteur : service `jeux/services/triviaEngine.js` (`createTriviaService`), handlers `jeux/discord/handlers/triviaEngine.js` (`createTriviaHandlers`). Chaque instance a son préfixe Redis, son catalogue et son jour ; aucune donnée partagée.

| Jeu                              | Groupe                                                                                                  | Préfixe Redis | Catalogue                                          | Jour                 | Boutons              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------------------- | -------------------- | -------------------- |
| 🧠 Trivia (culture Clash Royale) | Jeux de culture (alternance avec Frame), puis Curiosités de novembre 2026 à décembre 2026 (alternance avec Zoom truc) | `trivia:`     | `jeux/data/triviaclash/trivia-clash.json`          | mercredi, puis mardi | `trivia_answer:`     |
| 🎮 Trivia Geek                   | Culture gé à partir de la refonte                                                                     | `triviageek:` | `jeux/data/triviageek/trivia-geek.json`            | lundi                | `triviageek_answer:` |
| 📕 L'Intrus du Pokédex           | Culture gé de la refonte à décembre 2026 (alternance avec Trivia Geek), remplacé ensuite par Dans les yeux | `intrus:`     | `jeux/data/jeux-visuels/intrus/` (voir ci-dessous) | lundi                | `intrus_answer:`     |
| 🤔 Sékoidon                      | Curiosités à partir de janvier 2027, à la place du Trivia (alternance avec Zoom truc)                   | `sekoidon:`   | `jeux/data/jeux-visuels/sekoidon/` (voir ci-dessous) | mardi              | `sekoidon_answer:`   |

- QCM A/B/C/D, essai unique. Catalogue parcouru dans l'ordre du fichier, en boucle. `id` = index zéro-paddé (`q000`…) : ne jamais réordonner un catalogue déjà joué, ajouter en fin.
- Champ optionnel `titre` : affiché en italique au-dessus de la question.
- Jour : `weekday` (service) et `jour` (handlers) acceptent une fonction `(seasonId) → jour` pour un jeu qui change de créneau (Trivia).
- Ordre des réponses mélangé par manche (`<préfixe>:order:<gameId>`).
- Barème : **1 pt** bonne réponse, 0 sinon, un seul clic verrouillé (`HSETNX`). La réponse éphémère révèle la bonne réponse et la source (`source`).
- Erratum : un champ `erratum` sur une question offre 1 pt à tous les participants de la manche (`grantErratumPoint()`, idempotent) et poste une annonce une seule fois (`<préfixe>:erratum_posted:<gameId>`).
- Pas de logique de récap interne (`skipSeasonRecap` ignoré) : le récap de fin de saison est posté par l'orchestrateur du groupe.
- Options du moteur : `loadCatalog` (service, catalogue qui n'est pas au format « √ ») et `imageUrl` (handlers, image propre à chaque manche, prioritaire sur `bannerPath`). Champs d'entrée optionnels : `label` (libellé du récap, à la place de la question), `optionNotes` (précision par proposition, affichée à la révélation) et `explication`.
- Scripts : `trivia:*`, `triviageek:*`, `intrus:*` et `sekoidon:*` (`test`, `test:dry`, `public`, `public:dry`, `reset`, `scores`) ; `postTrivia.js`, `resetTrivia.js` et `triviaScores.js` prennent `--geek` (Trivia Geek), `--intrus` (L'Intrus du Pokédex) ou `--sekoidon` (Sékoidon).

### L'Intrus du Pokédex

4 Pokémon : 3 partagent un critère caché, le 4e non. Service `jeux/services/intrus.js`, image `jeux/services/intrusImage.js`, handler `jeux/discord/handlers/intrus.js` (préfixe Redis et clés techniques `intrus` hérités du jeu précédent, jamais joué).

- Critères possibles, annoncés dans la consigne du post (jamais celui de la manche, ni de difficulté affichée, qui le trahirait) :
  - **Énergie** du JCC (Plante, Feu, Eau, Électrique, Psy, Combat, Obscurité, Métal, Dragon, Fée, Incolore) ;
  - **type** des jeux vidéo (un ou deux par Pokémon ; 3 Pokémon partagent un type que l'intrus n'a pas) ;
  - **évolution** : forme de base ou évoluée (évolué = évolue d'une espèce qui n'est pas un bébé : Pikachu est une forme de base) ;
  - **légendaire** (légendaire ou fabuleux) ;
  - **génération** d'apparition.
- Règle d'unicité (`isolements()`, vérifiée par `intrus.test.js`) : un Pokémon est isolé sur un critère si les 3 autres partagent une valeur qu'il n'a pas ; une manche n'est valide que si un seul Pokémon est isolé, tous critères confondus, et par les critères de son champ `critere`.
- Post : grille 2×2 des artworks officiels, nom de chaque Pokémon sous son artwork (pastilles A/B/C/D dans l'ordre mélangé de la manche), noms absents de l'embed (`afficherPropositions: false`), consigne avec les 5 critères à la place des propositions. Barème du moteur : **1 pt** si l'intrus est trouvé. La révélation donne la fiche de chaque Pokémon (`fiche()`) et l'explication, déduite des fiches (`expliquer()`), jamais saisie à la main.
- Catalogue `jeux/data/jeux-visuels/intrus/intrus.json` : `numero` (= position), `critere` (`energie+type`, `energie`, `type`, `legendaire`, `evolution`, `generation`), `intrus` (n° de Pokédex), `pokemons` (4 fiches `id`, `nom`, `energie`, `types`, `evolue`, `legendaire`, `generation`). Parcouru dans l'ordre, en boucle ; `gameId` = `i` + numéro sur 3 chiffres. Ne jamais réordonner, ajouter en fin. Chaque Pokémon dans une seule manche.
- Contenu (appliqué par l'outil) : générations 1 à 4, et au plus un Pokémon de 5e génération par manche ; hors bébés ; forme par défaut seulement (ni forme régionale, ni Méga, ni Gigamax) ; seulement les Pokémon dont toutes les cartes du JCC ont la même Énergie (hors cartes spéciales : Pokémon de dresseurs, Obscur, δ, Téracristal, V, GX) ; une seule lignée d'évolution par manche ; pas de légendaire hors des manches au critère légendaire. Types actuels (Fée compris). Chaque lot est joué et validé sur la page de relecture avant d'entrer au catalogue.
- Images : artworks officiels (dépôt de sprites de PokéAPI) réduits à 220 px dans `jeux/data/jeux-visuels/intrus/images/<n° de Pokédex>.png`, servis depuis Blob : après tout ajout, `npm run assets:upload-blob -- jeux-visuels/intrus`. Le dossier est aussi la banque d'artworks du Pokédex (jeu quotidien) : il contient les images des manches et tous les n°1 à 151 ; ne jamais en retirer une image de 1re génération.
- Outil `npm run intrus:generer` (`jeux/outils/intrus/genererManches.mjs`, données PokéAPI et pokemon-tcg-data en cache dans `temp/intrus-pokedex/`) : `-- --cible N [--graine G] [--gen-max 5]` tire N candidats parmi les Pokémon jamais joués (quotas par critère, puis complément) et écrit `temp/intrus-pokedex/relecture.html` (jouer, valider, exporter) ; `-- --ajouter <export.json>` ajoute les candidats validés en fin de catalogue ; `-- --images` télécharge les artworks manquants.

### Sékoidon

Une photo d'objet insolite et la question « À quoi sert cet objet ? », 4 usages possibles. Service `jeux/services/sekoidon.js`, image `jeux/services/sekoidonImage.js`, handler `jeux/discord/handlers/sekoidon.js`.

- Post : la photo seule (`GET /api/sekoidon/image?gameId=`, JPEG lu depuis Blob, rien pour une manche jamais postée) et les 4 propositions dans l'embed. La réponse éphémère donne le nom et l'époque de l'objet, l'`explication`, la source et le crédit de la photo (`creditPhoto`).
- Catalogue `jeux/data/jeux-visuels/sekoidon/sekoidon.json` : `numero` (= position), `objet`, `famille` (`etrange`, `moderne` = après 1950, `classique`), `univers` (médecine, guerre, transport…), `nom`, `epoque`, `bonne`, `leurres` (3), `explication`, `source`, `image`, `photo` (`page` Commons, `auteur`, `licence`). Parcouru dans l'ordre du fichier, en boucle ; `gameId` = `s` + numéro sur 3 chiffres. Ne jamais réordonner un catalogue déjà joué, ajouter en fin.
- Ordre de jeu : jamais le même `univers`, ni deux `moderne` ou deux `classique`, à moins de 3 manches d'écart, et jamais 3 `etrange` d'affilée (vérifié par `sekoidon.test.js`). Un ajout s'insère à une position qui respecte ces écarts.
- Contenu : surtout des objets vraiment étranges, des objets modernes et quelques insolites classiques ; usage vérifié sur Wikipédia ou la fiche du musée, jamais de mémoire ; leurres plausibles, pas d'em dash dans les textes joueurs. Chaque lot est validé sur une page de test avant d'entrer au catalogue.
- `secours.json` (même dossier) : objets validés mais gardés hors du jeu, sans image locale (photo sur Commons via `photo.page`), jamais lus par le code ; réserve pour un ajout ou un autre usage.
- Photos : licences libres ou non commerciales (Wikimedia Commons, Wellcome, musées en accès ouvert), crédit obligatoire ; jamais de photo d'agence, de boutique ou de site de vente. JPEG 1200 px dans `jeux/data/jeux-visuels/sekoidon/images/`, servis depuis Blob : après tout ajout, `npm run assets:upload-blob -- jeux-visuels/sekoidon`.


## Pendu (devine le mot de la semaine, lettre par lettre)

Groupe « Jeux de mots » (samedi soir), en alternance avec Pêle-mêle, à partir de janvier 2027 (140, `REMPLACEMENTS` de `refonte.js` : Concept, supprimé, garde novembre 2026 et n'est plus jamais lancé). Service `jeux/services/pendu.js`, handler `jeux/discord/handlers/pendu.js`. Règles pures, images et vue de jeu partagées avec le duel `/pendu` (`penduRules.js`, `penduImage.js`, `versV2()` de `handlers/penduDuel.js`, voir `jeux/docs/duels.md`) ; aucune clé commune avec le duel.

- **Mot** : tiré au hasard à la publication dans `jeux/data/pendu/mots.json` (liste du duel), **5 à 8 lettres** (accents ignorés, `motsEligibles()`), jamais un mot déjà joué (`pendu:mots`) ; le même pour tous. Les mots longs sont trop faciles, les mots de 4 lettres trop durs.
- **Partie** : bouton Jouer du post public → vue éphémère du joueur (voyelles en boutons, consonnes dans un menu, ✏️ Proposer le mot ; pas d'abandon). **Une seule partie par joueur et par manche** : Jouer la reprend telle quelle (chrono compris), puis rouvre la partie finie. Plusieurs joueurs jouent en même temps, chacun sa partie.
- **Règles** du duel : lettre absente = 1 erreur, mot faux = `ERREURS_MOT_FAUX` (2) erreurs, `ERREURS_MAX` (6) = pendu. **1 minute par proposition** (`DELAI_ACTION_SECONDES`), sinon pendu : délai appliqué avant chaque action (`agir()`) et, sans clic, par l'invocation qui attend l'échéance (`surveiller()`). Le post public le dit (« ⏰ 1 minute par proposition, sinon pendu »), la vue aussi (« ⏰ Limite : 1 minute. »).
- **Barème** : mot trouvé = `10 − erreurs` (5 à 10 pts) ; pendu ou délai dépassé = 0. Pas d'indice. Score figé à la fin de la partie.
- **Fin de partie** : mot trouvé, vue avec le mot et le score, DM (score de la manche et total de la saison) ; pendu, mot gardé secret jusqu'à la manche suivante (« ⏮️ Manche précédente »). Seuls les mots trouvés sont archivés (`solvedAt` = heure de fin, « ⚡ Les plus rapides »).
- **Post public** : potence vide et cases du mot (image de la vue du duel, seule la longueur dans l'URL), nombre de lettres, règles et barème ; pied « 👥 N participants » compté au premier clic sur Jouer.
- Redis (`pendu:*`) : `state` (dont le mot), `mots` (gameId → mot, permanent), `numero` (gameId = `p` + numéro sur 3 chiffres), `partie:<gameId>:<discordId>` (TTL 8 jours), `lock:<gameId>:<discordId>`, `participants:<gameId>`, `usernames:<gameId>` (purgés à la manche suivante), `season:<id>` (+ `pseudos`, `manche_seq`, `manche_numbers`), `archived:<id>`.
- `custom_id` : `pendu_jouer:<gameId>`, `pendu_lettre:<gameId>:<lettre>`, `pendu_consonne:<gameId>` (menu), `pendu_proposer:<gameId>` (fenêtre de saisie, réponse synchrone 9), `pendu_mot:<gameId>` (fenêtre soumise, réponse 6), `pendu_precedente`. Classement joueur : « 🛂 Mon passeport » de `/kevina`.
- Scripts : `pendu:test`, `pendu:test:dry`, `pendu:public`, `pendu:public:dry`, `pendu:scores` (`mancheScores.js pendu`), `pendu:reset` (le duel n'est pas touché).


## Synopsis éclaté (devine le film ou la série à partir du pire synopsis)

Groupe « Ciné-club » (mercredi soir) à partir de la refonte, en alternance avec Frame. Service `jeux/services/synopsis.js`, handler `jeux/discord/handlers/synopsis.js`, même parcours que Frame (Modal de réponse, deux indices, DM de fin de manche avec score de la manche et total de la saison). Bannière fixe `jeux/public/images/synopsis/synopsis-game.webp`.

- Catalogue `jeux/data/synopsis/synopsis.json` : `numero` (= position), `variante` (décrite dans le post par une phrase, `VARIANTE_PHRASES` de `handlers/synopsis.js`), `synopsis`, `indice1` (année de sortie du film ou de première diffusion de la série), `indice2`, `titre` (affiché à la résolution), `accepte`, `refuse?`. Parcouru dans l'ordre du fichier, en boucle ; `gameId` = `s` + numéro sur 3 chiffres. Ne jamais réordonner un catalogue déjà joué, ajouter en fin.
- `indice2` : réalisateur (premier crédité) pour un film, studio pour un film d'animation (Pixar, DreamWorks, Studio Ghibli), « Série » pour toute série, animée comprise. Libellé affiché : « Réalisation ».
- Variantes : Ultra-littéral, Une phrase, Leboncoin, Gros titre, Avis 1 étoile, Figurant, Administratif, Commentaire sportif, Djeunz, Enfant, Le truc là, Théorie du complot, Sortie d'anesthésie. Une variante imite un format de texte reconnaissable ; pas de variante « Classique ».
- Règles de contenu : un seul niveau, difficile (le synopsis passe par un angle détourné, sans l'élément signature de l'œuvre), années, réalisateurs et faits d'intrigue vérifiés par une source web, pas de tiret cadratin. Ordre : jamais deux séries ni deux films d'animation consécutifs, ni la même variante ou le même réalisateur/studio à moins de trois rangs. Les doublons d'œuvres avec Frame sont autorisés.
- Réponse : système de Frame (`checkAnswer` réexporté de `frames.js`) : un terme `accepte` en sous-chaîne de la réponse normalisée, aucun terme `refuse` (suites, autres épisodes). Les termes `accepte` font au moins 4 caractères (« up » validerait « super ») ; le titre complet doit toujours être accepté (vérifié par `synopsis.test.js`).
- Barème de Frame : `max(1, 10 − 2 × tentatives incorrectes − 3 × indices utilisés)`, score figé à la résolution.
- Redis (`synopsis:*`) : `state`, `participants:<gameId>`, `usernames:<gameId>`, `hints:<gameId>:<discordId>` (ensemble), `attempts:<gameId>:<discordId>` (purgés à la manche suivante), `season:<id>` (+ `pseudos`, `manche_seq`, `manche_numbers`), `archived:<id>`.
- Boutons `synopsis_hint1:`, `synopsis_hint2:`, `synopsis_answer:` (Modal `synopsis_answer_modal:`). Classement joueur : « 🛂 Mon passeport » de `/kevina`.
- Scripts : `synopsis:test`, `synopsis:test:dry`, `synopsis:scores`, `synopsis:reset`.


## Pêle-mêle (retrouve les capitales, fruits et légumes ou animaux cachés dans les lettres)

Groupe « 🔤 Jeux de mots » (samedi soir), en alternance avec le Pendu. Service `jeux/services/pelemele.js`.

Une manche = un **thème** et un **tirage** ouvert de `DRAW_SIZE` (14) lettres. Tout nom du pool du thème formable avec ces lettres est valide, chaque nom étant formé à partir du tirage complet (les lettres ne sont pas consommées d'un nom à l'autre) ; la manche n'est jamais « résolue », elle reste ouverte jusqu'à son remplacement. Chaque joueur propose autant de noms qu'il veut.

### Barème

- **5 pts** (`LONGEST_WORD_BONUS`) pour le ou les noms de longueur maximale possible sur ce tirage (`maxWordLength`).
- **+1 pt** (`EXTRA_WORD_POINTS`) pour chaque autre nom valide.
- Un nom déjà trouvé (forme canonique `canonicalWordForm`) ne rapporte rien.
- Score = somme des noms distincts ; le ZSET de saison est incrémenté à chaque nom. Constantes fixes, indépendantes de `DRAW_SIZE`.

### Thèmes

Les thèmes alternent d'une manche à l'autre dans l'ordre de `THEME_ORDER`, du plus facile au plus difficile : Animaux, Fruits et légumes, Capitales (`nextTheme()` d'après le thème de la manche précédente ; après une manche sans thème ou d'un thème retiré, on repart du premier). Une manche sans thème ou d'un thème retiré (ex. Pokémon) n'est plus jouable : `isPlayableTheme()` la traite comme terminée. Le thème est stocké dans l'état (`theme`, lu par `themeOf()`) et dans chaque résultat archivé. Un fichier de noms par thème dans `jeux/data/pelemele/`, un objet par nom : `key` (identifiant stable) et `fr`, seule graphie reconnue (pas de variante) ; en cas de doute sur l'orthographe usuelle, le titre de l'article Wikipédia français fait foi (« Yack »).

- **`capitales`** (`capitales.json`) : capitales des 193 États membres de l'ONU, du Vatican et de la Palestine, orthographe de Wikipédia (« Liste des capitales du monde ») ; toutes les capitales d'un pays qui en a plusieurs (La Paz et Sucre, Pretoria, Le Cap et Bloemfontein…), sans les localités qui ne sont pas des capitales (Tel Aviv, Vaiaku…). Orthographe française usuelle uniquement, sans variante acceptée (Pékin, pas Beijing ; Kiev, pas Kyiv). 209 entrées, 206 éligibles (Andorre-la-Vieille, Bandar Seri Begawan et Sri Jayawardenapura Kotte dépassent `DRAW_SIZE`).
- **`fruitslegumes`** (`fruitslegumes.json`) : fruits et légumes courants, au singulier (« Petit pois », « Pomme de terre »), y compris fruits à coque, fruits secs (Pruneau, Raisin sec), légumes secs et salades ; noms usuels de plus de `DRAW_SIZE` lettres ou bloquant la fourchette de solutions écartés plutôt que remplacés par un nom rare (pas de Maracuja faute de « Fruit de la passion », pas de « Banane plantain ») ; ni herbes aromatiques, ni épices, ni céréales, ni champignons. Orthographe française usuelle uniquement, sans variante acceptée (Litchi, pas Letchi ni Lychee) : le joueur ne doit pas avoir à deviner une graphie. 133 entrées, toutes éligibles.
- **`animaux`** (`animaux.json`) : animaux au singulier, candidats tirés des animaux du Petit Bac (catégories du Wiktionnaire) et de l'annexe « Animaux communs en français » du Wiktionnaire, gardés s'ils figurent dans Lexique 3.83 puis triés à la main pour rester abordables à tous (pas d'animaux peu connus comme Agouti, Avocette ou Bergeronnette ; exceptions demandées : Urubu, Wallaby, Wapiti, Wombat, Zébu, Zorille) : espèces (« Vache », « Rouge-gorge », « Ver de terre »), mâles, femelles et petits courants qui ont leur propre nom (Bélier, Coq, Brebis, Jument, Veau, Agneau, Chiot, Ânon…), Mammouth et Dodo ; pas de dinosaures ; ni féminin formé par suffixe (Lionne, Ânesse), ni catégorie générale (insecte, oiseau, poisson, reptile…), ni nom familier (Toutou, Matou), ni sens figuré, race, cri ou lieu. Quelques ajouts absents de ces sources mais connus (Zébu, Wapiti, Pangolin, Mygale). Sont aussi écartés les animaux dont les lettres contiennent à elles seules plus d'un nom de 3 lettres ou moins (Albatros : Ara, Bar, Boa, Rat ; Pigeon : Pie, Oie), qu'aucun tirage ne pourrait contenir (voir Tirage). Orthographe française usuelle uniquement, sans variante acceptée. 314 entrées, toutes éligibles. Les 36 animaux retirés pour cette raison sont gardés dans `animaux-retires.json` pour la seule manche lancée avant la règle (voir Pool et validation).

Textes joueurs propres à chaque thème : `THEME_TEXTES` du handler (annonce, progression). Règles et fenêtre de réponse communes aux thèmes.

### Pool et validation

- Éligible (`filterEligiblePool`) : `fr` connu, nombre de lettres (espaces/accents/ponctuation, apostrophe comprise, ignorés) ≤ `DRAW_SIZE`.
- Listes d'une manche : `loadRoundLists(state)`. Chaque nouvelle manche enregistre `listVersion` (`LIST_VERSION`) dans son état ; une manche sans `listVersion` garde en plus les noms retirés de son thème (`RETIRED_FILES`), car un nom valide au lancement le reste jusqu'au remplacement de la manche.
- `validateSubmission()` (pure), sur les listes de la manche : `invalid` (aucun nom connu), `not-eligible` (hors pool), `impossible` (ne rentre pas dans ce tirage), `ok`. Correspondance stricte normalisée sur `fr`, avec repli sans espaces ; les lettres comptées sont celles de `fr` (« N'Djaména » s'écrit NDJAMENA).

### Tirage

- Deux solutions garanties : nom principal en rotation équitable persistée par thème (`pelemele:order:<thème>`, `loadSeedOrder`/`pickNextIndex`) + second nom compatible (`pickCompatibleSecondarySeed`). Union de leurs lettres, complétée par des lettres pondérées selon les fréquences du Scrabble français (`FR_LETTER_WEIGHTS`), puis mélange (`buildLetterBagFromSeeds`).
- Chaque tirage doit offrir **4 à 9 noms trouvables** (`MIN_VALID_WORDS`/`MAX_VALID_WORDS`) : `generateDraw()` retire second nom et complément jusqu'à 1000 fois, sinon garde le tirage le plus proche. Tous les noms principaux de chaque thème atteignent la fourchette (vérifié par `pelemele.test.js`).
- **Au plus 1 nom de 3 lettres ou moins** par tirage (`MAX_SHORT_WORDS`, `SHORT_WORD_LENGTH`), compté dans la même boucle que la fourchette. Aucun nom d'une liste ne doit en contenir plus d'un à lui seul (vérifié par `pelemele.test.js`) : un tel nom n'apparaîtrait dans aucun tirage. Un tirage préparé qui dépasse la limite est retiré de la file (`refillPreparedDraws`) ou jeté à la consommation (`takeNextDraw`).
- **Nom principal** : seulement un nom dont les lettres, à elles seules, contiennent au plus `SEED_MAX_OWN_WORDS` (`MAX_VALID_WORDS` − 2 = 7) noms du pool (`filterSeedPool()`) ; au-delà, les lettres ajoutées font presque toujours dépasser la fourchette (« Grenouille » contient déjà Gorille, Grillon, Gnou…). Ces noms restent des réponses valides ; 6 animaux concernés (Chauve-souris, Fourmilier, Grenouille, Ornithorynque, Poisson-chat, Sanglier), gardés car connus, aucun nom des autres thèmes.
- Une manche n'est archivée (`pelemele:archived:<id>`) qu'à son remplacement : `getAllArchivedResults()` y ajoute la manche de `pelemele:state` tant qu'elle ne l'est pas.
- Tirages **préparés à l'avance**, une file par thème dans `pelemele:draws:<thème>` (`{ seedKey, letters }`) : la file du thème joué est remplie à `PREPARED_DRAWS_TARGET` (50) après chaque manche (`refillPreparedDraws`), `startNewGame()` consomme le premier. Un tirage dont le nom principal a quitté le pool, ou qui tombe sous `MIN_VALID_WORDS` noms trouvables après un retrait de la liste, est retiré de la file (`isQueuedDrawPlayable`, au remplissage comme à la consommation).
- La liste des noms valides est calculée une fois à `startNewGame()` (`computeValidWordsForDraw`, stockée en `totalValidWords`/`maxWordLength`).
- Image du chevalet : `GET /api/pelemele/image` (pas d'anti-spoiler, les lettres sont publiques).

### Spécificités d'affichage

- Bouton « ⏮️ Manche précédente » : lettres du tirage, tous les noms possibles (`computeValidWordsForDraw` sur les listes de la manche, `loadRoundLists`), ✅ sur ceux que le joueur avait trouvés, puis « ✅ 2/7 fruits et légumes trouvés (6 pts). » ou « Tu n'avais rien trouvé. ». Tirage lu par `readPastRound()` : `pelemele:manche_precedente` (écrite par `startNewGame()` au remplacement), sinon les archives des joueurs (version des listes : la courante) ; une manche sans participant n'est retrouvable que par la clé.
- Bouton « Journal » (`pelemele_journal`) : noms trouvés sur la manche en cours (`X/totalValidWords`) et les `JOURNAL_HISTORY_LIMIT` (10) dernières manches de la saison. Pas de DM de fin de manche.
- Récap : chaque manche est libellée par son tirage (lettres).

### Redis (`pelemele:*`)

Schéma commun, plus :

| Clé                                      | Type          | Contenu                                                 |
| ---------------------------------------- | ------------- | ------------------------------------------------------- |
| `pelemele:participants:<gameId>`         | HASH          | `discordId → { foundWords[], score, lastFoundAt }`      |
| `pelemele:attempts:<gameId>:<discordId>` | LIST          | Propositions valides (forme canonique), pour le Journal |
| `pelemele:order:<thème>`                 | STRING (JSON) | Rotation des noms principaux du thème                   |
| `pelemele:draws:<thème>`                 | LIST          | Tirages préparés du thème, dans l'ordre                 |
| `pelemele:manche_precedente`             | STRING (JSON) | `{ gameId, seasonId, theme, listVersion, letters }` de la dernière manche remplacée (bouton « Manche précédente »), effacée par le reset |

Les résultats de **tous** les participants sont archivés d'un coup (`finalizeRound`) quand `startNewGame()` remplace la manche.

### Scripts npm spécifiques

- `pelemele:test` force le post (ignore le gating).
- `pelemele:draws` : complète la file de chaque thème et affiche le nombre de noms trouvables par manche à venir (`-- --reveal` pour lettres et noms).
- `pelemele:reset` remélange aussi les rotations et vide les tirages préparés de tous les thèmes.


## Zoom truc (devine l'objet zoomé)

Groupe « 🧐 Curiosités » (mardi soir), en alternance avec Trivia (Sékoidon à partir de janvier 2027). Service `jeux/services/zoom.js`, image `jeux/services/zoomImage.js`, handler `jeux/discord/handlers/zoom.js`. Une manche = un objet (quotidien, métiers, sport, musique, jeux…) photographié puis zoomé à l'extrême. Les manches jouées sous l'ancien thème (cartes Clash Royale, « Zoom carte ») restent dans les archives `zoom:*` avec leur réponse.

### Barème

`computeScore(attemptsIncorrects, hintUsed)` = `max(1, 10 − 1 × tentatives incorrectes − (indice ? 3 : 0))` : réponse fausse à **−1** (`WRONG_ANSWER_COST`), un seul indice, **plancher 1**.

### Réponse et indice

- Modal ; `checkAnswer` compare la clé `answerKey` de la réponse à celles de `accept` : `normalizeAnswer`, puis article de tête retiré (`le`, `la`, `les`, `l'`, `un`, `une`, `des`, `du`, `de`) et chaque mot de plus de 3 lettres ramené au singulier (`s`/`x` final retiré). Égalité stricte ensuite, jamais de sous-chaîne. DM de fin de manche avec la photo entière.
- Indice = image dézoomée envoyée en **embed éphémère** (`/api/zoom/image?gameId=&stage=hint`), jamais une édition du post public. Révélation : `stage=reveal`. Après avoir trouvé, l'indice reste visible sans rien coûter (« _Tu as déjà trouvé, cet indice ne change plus ton score._ »), comme Zoom logo.
- Limite acceptée : l'URL `stage=hint` est reconstructible par qui a vu la manche, sans perdre les 3 pts.

### Catalogue (`jeux/data/jeux-visuels/zoom/zoom.json`)

- Écrit à la main. Entrée : `id` (= `gameId`, `t` + 3 chiffres, opaque car visible dans l'URL d'image et les `custom_id`, jamais réattribué), `answer`, `accept`, `image` (JPEG, 2000 px max sur le grand côté), `width`/`height` (dimensions réelles), `sourceUrl` (page du fichier sur Wikimedia Commons), `licence`, optionnellement `focal`/`zoomStages`.
- Photos libres de Wikimedia Commons uniquement, objet net et bien éclairé, sans marque ni texte qui donne la réponse au zoom de la manche ou de l'indice.
- `accept` : nom affiché + variantes courantes (synonymes, forme longue), sans mot trop général ; aucune variante redondante une fois passée par `answerKey`, aucune acceptée pour deux objets (vérifié par `zoom.test.js`).
- ⚠️ L'ordre du fichier **est** l'ordre de jeu (`pickNextZoomIndex` : index + 1, en boucle). Il est mélangé de façon qu'un même univers (cuisine, bureau, couture, maison, métiers, sport, musique, jeux) ne revienne jamais à moins de trois manches d'écart. Un ajout s'insère à une position qui respecte cet écart, jamais en tri alphabétique.
- Images dans `jeux/data/jeux-visuels/zoom/images/`, servies depuis Blob : après tout ajout, `npm run assets:upload-blob -- jeux-visuels/zoom`.

### Recadrage

Point focal normalisé (défaut `(0.5, 0.5)`) et facteur de zoom par rapport au « cover » : `DEFAULT_STAGE0_SCALE = 6.0` (post public), `DEFAULT_STAGE1_SCALE = 2.5` (indice), surchargeables par objet (`focal`, `zoomStages.stage0/stage1`, avec `stage0 ≥ stage1 ≥ 1`). Le cadrage est ramené dans la photo : jamais de bande vide près d'un bord. Fond sombre, rendus PNG ; la révélation est la photo entière centrée. Un embed est partagé par tout le salon : le zoom ne varie pas par joueur. ⚠️ Chaque objet est réglé et vérifié visuellement (`renderZoomStages`) avant son ajout : le zoom de la manche doit laisser deviner une matière ou un détail, l'indice ne doit pas donner la réponse d'emblée.

### Redis (`zoom:*`)

Schéma commun avec `zoom:posted_games`, plus `zoom:hint:<gameId>:<discordId>` (flag `SETNX`). `zoom:participants` : `{ solved, solvedAt, score, attempts }`.

### Scripts npm spécifiques

`zoom:move` (reposte la manche active dans un autre salon sans l'avancer).


## Zoom logo (devine la marque à partir d'un zoom sur son logo)

Groupe « Coup d'œil » (vendredi soir) à partir de la refonte, en alternance avec Plat Pays. Service `jeux/services/zoom2.js`, image `jeux/services/zoom2Image.js`, handler `jeux/discord/handlers/zoom2.js` : même mécanique que Zoom truc (réponse stricte normalisée, -1 pt par erreur (`WRONG_ANSWER_COST`), plancher 1), mais deux indices indépendants (`HINT_COSTS`) : indice 1 = domaine d'activité de la marque (texte éphémère, **-1 pt**), indice 2 = logo moins zoomé (image éphémère, **-3 pts**), DM de fin de manche avec le logo entier, score de la manche et total de la saison. Récap de fin de saison posté uniquement par `postJeuxVisuels.js` (`skipSeasonRecap` ignoré).

- Catalogue `jeux/data/jeux-visuels/zoom2/zoom2.json` : `numero` (= position), `answer`, `accept`, `domaine` (indice 1, obligatoire : secteur d'activité sans rien qui trahisse la marque, ex. « Constructeur automobile », « Banque »), `image`, `width`/`height` (dimensions réelles du PNG), `sourceUrl` (fichier Commons ou Wikipédia), optionnellement `focal`/`zoomStages`. Parcouru dans l'ordre du fichier, en boucle ; `gameId` = `l` + numéro sur 3 chiffres, opaque car visible dans l'URL d'image et les `custom_id`. Ordre mélangé : deux logos d'une même famille de domaines (`FAMILLES` de `zoom2.test.js` : automobile, jeux vidéo, mode, tech…) sont toujours séparés d'au moins 4 positions, bouclage compris ; tout nouveau domaine est rangé dans une famille. Un logo déjà publié (`zoom2:posted_games`) garde sa position et son numéro ; seuls les suivants peuvent être réordonnés, puis renumérotés. Ajouter en fin en respectant l'écart.
- Logos : toujours la version graphique (symbole) quand la marque en a une, jamais sa seule version typographique. Le logo Wikidata (`P154`) est souvent le logotype : chercher le symbole sur Commons, ou sur Wikipédia en anglais pour les logos non libres. Pas de marque trop évidente même zoomée (Apple, Nike, McDonald's…).
- `accept` : nom affiché + variantes courantes (sigle, nom complet, orthographe fréquente), sans prénom seul ni mot courant ; aucune variante redondante une fois normalisée, aucune acceptée pour deux logos (vérifié par `zoom2.test.js`).
- Recadrage : formule de Zoom truc, mais **fond blanc** (beaucoup de logos sont noirs sur fond transparent) et zooms par défaut `×3,5` (post public) / `×1,8` (indice), point focal `(0.5, 0.45)`. Réglage logo par logo validé visuellement avant l'ajout au catalogue ; la révélation (`stage=reveal`) est le logo entier centré sur fond blanc.
- Images dans `jeux/data/jeux-visuels/zoom2/images/`, servies depuis Blob : après tout ajout, `npm run assets:upload-blob -- jeux-visuels/zoom2`.
- Redis (`zoom2:*`) : schéma commun avec `zoom2:posted_games`, `zoom2:hint:<gameId>:<discordId>` (indice image) et `zoom2:domaine:<gameId>:<discordId>` (indice domaine), flags `SETNX` ; `zoom2:reset` purge aussi `posted_games`.
- Boutons `zoom2_domaine:`, `zoom2_hint:`, `zoom2_answer:` (Modal `zoom2_answer_modal:`), route `/api/zoom2/image`. Classement joueur : « 🛂 Mon passeport » de `/kevina`.
- Scripts : `zoom2:test`, `zoom2:test:dry`, `zoom2:public`, `zoom2:public:dry`, `zoom2:scores`, `zoom2:reset` (`zoom2:scores` = `mancheScores.js zoom2`).


## Dans les yeux (devine la personnalité à partir d'un gros plan sur ses yeux)

Groupe « 🧠 Culture gé » (lundi soir) à partir de février 2027 (saison 141, `REMPLACEMENTS` de `refonte.js`), à la place de L'Intrus du Pokédex, en alternance avec Trivia Geek. Service `jeux/services/yeux.js`, image `jeux/services/yeuxImage.js`, handler `jeux/discord/handlers/yeux.js` : mécanique et barème de Zoom logo (réponse libre par Modal, -1 pt par erreur, indice 1 = domaine **-1 pt**, indice 2 = image **-3 pts**, plancher 1), DM de fin de manche avec la photo entière, le score de la manche et le total de la saison. Récap de fin de saison posté uniquement par `postJeuxAveugle.js` (`skipSeasonRecap` ignoré).

- Images (`GET /api/yeux/image?gameId=&stage=`, PNG, anti-spoiler `yeux:posted_games`) : bandeau 3:1 de 600 × 200 centré sur les yeux. Manche : bandeau **serré** (`SERRE` = 0,65 × la largeur normale) ; indice (`stage=hint`) : bandeau **normal** (les deux yeux et les sourcils) ; révélation (`stage=reveal`) : photo entière. Cadrage ramené dans la photo (`cadrageBandeau()`).
- Réponse (`checkAnswer`) : un terme de `accepte` (nom de famille, ou nom de scène pour un artiste à nom unique) doit apparaître **en mots entiers** dans la réponse normalisée (`normalizeAnswer` : accents, tirets et apostrophes ignorés). Le prénom est facultatif et peut être mal écrit, le nom doit être juste : « sy » valide Omar Sy, « Sylvie » non ; « de funes » valide Louis de Funès. Jamais le vrai nom d'un artiste à nom unique (Stromae, pas Van Haver).
- Catalogue `jeux/data/jeux-visuels/yeux/yeux.json` : `numero` (= position), `nom` (affiché à la révélation et dans le récap), `categorie` (`cinema`, `musique`, `sport`, `personnalite`), `domaine` (indice 1 : « Acteur », « Chanteuse », « Footballeur », « Homme politique »…), `accepte`, `image` (`y<numéro sur 3 chiffres>.jpg`, jamais le nom de la personne), `width`/`height`, `yeux` (`x`, `y` = centre entre les deux yeux en fraction de la largeur et de la hauteur ; `largeur` = largeur du bandeau normal en fraction de la largeur de la photo). Parcouru dans l'ordre, en boucle ; `gameId` = `y` + numéro sur 3 chiffres. Ne jamais réordonner, ajouter en fin. Chaque `categorie` est répartie sur toute la liste : deux personnalités de même catégorie sont séparées d'au moins 60 % de l'écart moyen de leur catégorie (2 au minimum), bouclage compris ; aucun terme accepté pour deux personnes (vérifié par `yeux.test.js`).
- Photos : de face, nettes, sans lunettes ni mèche sur les yeux ; pas de personnage de fiction (trop facile) ni de personnalité dont un trait suffit à la trahir (couleur de peau d'un personnage, accessoire). JPEG qualité 82 d’au plus 1200 px, sans métadonnées, dans `jeux/data/jeux-visuels/yeux/images/`, lus depuis Blob : après tout ajout, `npm run assets:upload-blob -- jeux-visuels/yeux`.
- Relecture : `npm run yeux:apercu [-- --depuis N]` (`jeux/outils/yeux/apercu.mjs`) écrit et ouvre `temp/yeux-apercu/planche-serre.png` et `planche-normal.png` (numéro et nom sous chaque bandeau) : chaque ajout est vérifié sur les deux planches (yeux au centre du bandeau serré) avant d'entrer au catalogue.
- Redis (`yeux:*`) : schéma de Zoom logo, `yeux:posted_games`, `yeux:hint:<gameId>:<discordId>` (indice image) et `yeux:domaine:<gameId>:<discordId>` (indice domaine), flags `SETNX` ; `yeux:reset` purge aussi `posted_games`.
- Boutons `yeux_domaine:`, `yeux_hint:`, `yeux_answer:` (Modal `yeux_answer_modal:`), `yeux_precedente`. Classement joueur : « 🛂 Mon passeport » de `/kevina`.
- Scripts : `yeux:test`, `yeux:test:dry`, `yeux:public`, `yeux:public:dry`, `yeux:scores`, `yeux:reset`, `yeux:apercu` (`yeux:scores` = `mancheScores.js yeux`).


## Plat Pays (devine le pays d'origine d'un plat)

Groupe « Coup d'œil » (vendredi soir) à partir de la refonte, en alternance avec Zoom logo. Service `jeux/services/platpays.js`, image `jeux/services/platpaysImage.js`, handler `jeux/discord/handlers/platpays.js` : mécanique de Frame (photo affichée entière dès le post, réponse libre via Modal, deux indices textuels), DM de fin de manche avec le pays, le nom du plat, le score de la manche et le total de la saison. Récap de fin de saison posté uniquement par `postJeuxVisuels.js` (`skipSeasonRecap` ignoré).

- Barème : `computeScore(tentativesIncorrectes, indicesPris)` = `max(1, 10 − 1 × tentatives incorrectes − coût des indices)`, avec `HINT_COSTS` : indice 1 (ingrédients) **−1**, indice 2 (continent) **−3**. Plancher 1. Réponse fausse à **−1** (`WRONG_ANSWER_COST`, contre −2 pour Frame) : certains pays restent très difficiles même en connaissant le continent.
- Réponse : le **pays**, en égalité stricte après normalisation (pas de sous-chaîne : « Niger » ne valide pas « Nigeria »), articles et prépositions de tête ignorés (« le Japon », « au Japon », « l'Inde »). Acceptés : `pays` + `accepte`.
- Catalogue `jeux/data/jeux-visuels/platpays/platpays.json` : `numero` (= position), `plat`, `pays`, `continent` (Europe, Asie, Afrique, Amérique du Nord, Amérique du Sud, Océanie ; Amérique centrale et Caraïbes → Amérique du Nord), `ingredients` (indice 1, sans rien qui trahisse le pays), `accepte` (variantes du nom du pays), `image`, `credit` (`auteur`, `licence`, `source` = page Commons). Mélangé une fois (jamais deux plats consécutifs du même continent, jamais le même pays à moins de 6 manches). Parcouru dans l'ordre du fichier, en boucle ; `gameId` = `p` + numéro sur 3 chiffres. Ne jamais réordonner, ajouter en fin.
- Plats : origine incontestée de préférence, au plus 2 plats par pays, pas d'évidence (pizza, sushi, croissant…). Si deux pays revendiquent le plat, le second va dans `accepte` et le champ optionnel `origine` (« Mali ou Sénégal ») remplace `pays` à l'affichage (réponse, DM, récap) : mafé, lamington.
- Photos : Wikimedia Commons sous licence libre. Le post n'affiche que « Photo : Wikimedia Commons (licence) » : le nom de l'auteur (écriture, langue) peut trahir le pays. Le crédit complet (auteur, licence, page Commons) est donné dans la réponse « Bravo » et le DM de fin de manche. Fichiers nommés d'après le `gameId` (`p001.webp`), jamais d'après le plat, WebP de 835 px de large sans métadonnées (l'EXIF peut contenir le titre de la photo), crédit sans lieu (« from Santiago, Chile » trahirait le pays), et servis uniquement par `/api/platpays/image?gameId=`, gardé par `platpays:posted_games` : aucune URL ne trahit la réponse. Images dans `jeux/data/jeux-visuels/platpays/images/`, lues depuis Blob : après tout ajout, `npm run assets:upload-blob -- jeux-visuels/platpays`.
- Redis (`platpays:*`) : schéma commun avec `platpays:posted_games` et `platpays:hints:<gameId>:<discordId>` (SET des indices pris) ; `platpays:reset` purge aussi `posted_games`.
- Boutons `platpays_hint1:`, `platpays_hint2:`, `platpays_answer:` (Modal `platpays_answer_modal:`). Classement joueur : « 🛂 Mon passeport » de `/kevina`.
- Scripts : `platpays:test`, `platpays:test:dry`, `platpays:scores`, `platpays:reset` (`platpays:scores` = `mancheScores.js platpays`).


## Cache-cache (trouve tous ensemble le nombre caché par Kévina)

Jeu **collaboratif** du jeudi soir, hors paires et hors alternance saisonnière : exception assumée au périmètre stabilisé. Service `jeux/services/cachecache.js`, image `jeux/services/cachecacheImage.js`, handler `jeux/discord/handlers/cachecache.js`. Pas de barème, de classement ni de récap de fin de saison ; pas de « Merci de ne pas spoiler » non plus : partager ses indices est le principe du jeu. Salons, verrou de ping (`postCacheCache`, testé dans `miniJeuxPing.test.js`) et conventions Redis restent communs.

- **Manche** : publiée chaque jeudi soir (`jeux/scripts/postCacheCache.js`, cron `jeux-cachecache.yml`, refuse un autre jour que le jeudi UTC sans `--force`), elle dure jusqu'à la manche suivante. Kévina cache un nombre entier entre **1 et 10 000** (`PLAGE_MAX`). La plage est enregistrée dans l'état de la manche (`state.plage`) et vaut pour toute la manche : un état sans plage est une manche à 1000 (`PLAGE_HISTORIQUE`, `plageDe()`), avec plage, paliers et record de 1000. Si un joueur le trouve, **tout le serveur gagne** : la manche est close jusqu'au jeudi suivant. Une seule annonce : un **nouveau message** en bas du salon (`corpsAnnonceVictoire` / `buildVictoireEmbed` : pseudo du joueur, nombre trouvé, image de victoire, « Nouvelle manche : jeudi prochain »), qui pingue le rôle notifié par la manche (`state.roleId`, enregistré à la publication ; aucun ping hors salon public) et porte le bouton « ⏮️ Manche précédente » s'il y en a une. Le message de la manche est alors supprimé (`messageId` remis à null, identifiant de l'annonce dans `annonceId`). À la manche suivante, l'annonce reste mais perd son bouton, qui montrerait la manche qu'elle annonce. Si l'annonce échoue, le message de la manche est réduit à une ligne (`buildMancheEmbed` avec `trouve` : « Kévina a été trouvée au N par <pseudo> ») et l'image de victoire, sans bilan ni bouton.
- **Propositions** : **1 par joueur et par jour** (jour calendaire, heure de Paris, `jourDeJeu()`), réservée par un `SADD` atomique ; le jour change à **minuit, heure de Paris**. Le bouton « Proposer » vérifie avant d'ouvrir la fenêtre (`blocageProposition()`) : joueur ayant déjà proposé aujourd'hui ou manche close → message privé (avec ses essais) au lieu de la fenêtre ; l'envoi refait le contrôle. Saisie hors de la plage de la manche : refusée, non comptée (espaces de milliers tolérés, « 10 000 »). Nombre que le joueur a déjà proposé lui-même : refusé, non compté, avec son indice rappelé. Nombre déjà proposé par un autre joueur : signalé (« avait déjà été proposé ») et l'essai compte quand même, avec son indice. Chaque réponse privée liste les essais du joueur et leur indice ; bouton « 📜 Mes essais » pour les revoir sans proposer.
- **Indice** : privé et immédiat, il ne donne que la **distance** au nombre caché, jamais le sens (`indice()`). Paliers propres à chaque plage (`paliersPour()`) :

  | Écart (plage 10 000) | Indice |
  | --- | --- |
  | ≤ 10 | 🔥 tu brûles |
  | ≤ 200 | tu chauffes |
  | ≤ 500 | tiède |
  | ≤ 1000 | frais |
  | ≤ 2000 | froid |
  | ≤ 3500 | très froid |
  | > 3500 | 🧊 tu gèles |

  Plage 1000 (manches d'avant) : 🔥 tu brûles ≤ 20, tu chauffes ≤ 50, tiède ≤ 100, frais ≤ 200, froid ≤ 350, 🧊 tu gèles au-delà.

  Calibrage (simulation) : à 10 000, médiane d'environ 22 essais pour trouver (90 % des manches en moins de 35) quand une partie des joueurs ignore les indices partagés ; le palier de ±10 accélère la fin de recherche.

  Les paliers sont rappelés dans le post : les joueurs décident seuls de partager ou non leurs indices sur le salon, c'est le cœur de la coopération.
- **Plateau public** (« 10 000 cachettes », dessiné en 900 × 600, PNG de 600 px de large) : une toile où chaque nombre distinct proposé laisse une **tache de peinture** opaque (`tache()` : couleur, taille et forme tirées d'un aléa fixé par le nombre, sans aucun indice de proximité ; ni transparence ni largeur supérieure, qui alourdissent le PNG), à côté du compteur de propositions et du record. Les nombres sont rangés le long d'une courbe de Hilbert généralisée de 80 × 50 cases (`positionNombre()`) : deux nombres proches restent proches sur la toile, les essais qui se rapprochent de la cachette forment donc un amas, sans qu'on puisse lire un nombre précis. Débordements rognés au bord de la toile. L'URL `/api/cachecache/plateau?g=<gameId>&e=<essais>` (`lirePlateau`/`queryPlateau`) ne porte aucun nombre : `e` sert de clé de cache, nombres proposés (`HKEYS cachecache:nombres:<gameId>`), plage et record sont lus dans Redis au rendu (`donneesPlateau()`), jamais le nombre caché ; URL sans `g` : toile vide. Cache d'un jour. Le message public est mis à jour (`majMessagePublic`) au plus une fois toutes les 30 s (`SET NX EX`), et toujours à la victoire.
- **Jour de manche** : titre « 🫣 Cache-cache (Jour N) », Jour 1 = jour de publication, Jour N+1 dès minuit à Paris (`jourDeManche()`) ; pied « N joueurs aujourd'hui · Une proposition par jour, nouveau jour à minuit » (`joueursDuJour()`), « 📆 Nouvelle manche : jeudi prochain. » une fois trouvée. Le cron `jeux-cachecache-minuit.yml` (`jeux/scripts/majCacheCache.js`, 22:02 et 23:02 UTC pour tomber à 0h02 à Paris été comme hiver) rafraîchit le message sans ping, même si personne n'a encore proposé ; rien sans manche en cours ou une fois trouvée.
- **Image de victoire** (900 × 600, JPEG), seule image montrée une fois Kévina trouvée, portée par l'annonce de victoire (`nouveauRecord` renvoyé par `proposer()`) : illustration « Coucou ! » de Kévina tenant une pancarte vierge (`jeux/data/cachecache/images/cachecache-trouvee.jpg`, lue dans Blob ; après remplacement : `npm run assets:upload-blob -- cachecache/images`). Le nombre trouvé s'écrit sur la pancarte (position et inclinaison dans `PANCARTE`, à remesurer si l'illustration change), sous « Coucou ! » ; bande du bas : « Trouvée par <pseudo> » (tronqué à 22 caractères) et « N essais · N joueurs · nouveau record ! ». Rendu sans état depuis `/api/cachecache/victoire?n=<nombre>&e=<essais>&j=<joueurs>&u=<pseudo>&r=1` (`lireVictoire`/`queryVictoire`), URL postée seulement à la victoire ; l'image est préchargée avant l'envoi de l'annonce (`prechargerImages`), comme le plateau.
- **Bilan** en tête du post du jeudi (`texteBilan`), seulement si personne n'a trouvé : le nombre caché, avec les essais et les joueurs. Manche trouvée : aucun bilan, la victoire a déjà été annoncée. Le post de la manche précédente est supprimé.
- **Record collectif** (`cachecache:record`, avec sa `plage`) : la manche trouvée avec le moins d'essais, pour une plage donnée. `readRecord(plage)` ignore le record d'une autre plage (bilan : plage de la manche terminée ; nouvelle manche : `PLAGE_MAX`) ; la première manche trouvée dans une nouvelle plage le remplace. Aucun classement individuel, aucun historique général ; les stats ne l'affichent pas.
- **/kevina** : ligne « 🫣 Cache-cache » avec la fin de manche (« trouvé ! » une fois gagnée) ; « 🛂 Mon passeport » : ✅/❌ et nombre d'essais du joueur.
- **Passeport** : chaque proposition comptée appelle `noterManche(…, "cachecache", gameId)` : une manche par semaine pour les tampons « jeux » et « manches », quel que soit le nombre d'essais.
- **Redis** (`cachecache:*`) : `state` (JSON : `gameId` = `c` + date UTC de publication, `cible`, `startedAt`, `channelId`, `messageId`, `roleId`, `annonceId`, `embedsBilan`, `trouve` = { `discordId`, `pseudo`, `nombre`, `essais`, `joueurs`, `at` } ou null, `precedente` = { `gameId`, `cible`, `plage`, `essais`, `joueurs`, `trouve` = { `pseudo`, `nombre` } ou null } ou null), `record` (JSON : `essais`, `joueurs`, `gameId`), `compteur:<gameId>` (INCR), `essais:<gameId>` (HASH `discordId → "n1,n2,…"`, `HLEN` = joueurs), `nombres:<gameId>` (HASH `nombre → discordId`, `HSETNX`), `jour:<gameId>:<AAAA-MM-JJ>` (SET, TTL 2 jours), `trouve:<gameId>` (verrou du gagnant, `SET NX`), `maj:<gameId>` (limiteur, 30 s). Clés de manche à TTL 21 jours, purgées au lancement de la manche suivante.
- Boutons `cachecache_proposer:` (Modal `cachecache_proposer_modal:`) et `cachecache_essais:` sur le message de la manche ; `cachecache_precedente` (« ⏮️ Manche précédente », routé par `MANCHE_PRECEDENTE`) sur l'annonce de victoire : réponse privée « Kévina a été trouvée au N par <pseudo> (N essais par N joueurs). » ou « Personne n'a trouvé Kévina : elle se cachait au N (…). », lue dans `state.precedente`, résumé écrit par `startNewGame()` avant la purge (`resumeManche()` ; conservé par une relance le même jour). Sans résumé : « Pas encore de manche précédente. »
- Scripts : `cachecache:test`, `cachecache:test:dry`, `cachecache:public`, `cachecache:public:dry`, `cachecache:reset` (efface la manche et le record, **destructif**).
- **Équilibrage** : simulé pour environ 20 participants par jour (`jeux/outils/cachecache-simulation/simuler.mjs`). Le nombre est trouvé le jeudi soir dans 17 à 64 % des cas selon la coopération, sinon le plus souvent le vendredi, en 20 à 43 essais en moyenne. Variantes écartées : indice révélé le lendemain (coopérer ne sert plus à rien) et quota d'essais pour tout le serveur (la plupart des joueurs se verraient refuser leur essai chaque jour).
