# 🎲 Kévina : Jeux spéciaux sur 7 jours et jeu quotidien

Partie de la documentation des jeux ; architecture, périmètre, routes et conventions communes : [`jeux/CONTRIBUTING.md`](../CONTRIBUTING.md). Source de vérité : à consulter avant de modifier un jeu de ce type, et à mettre à jour dans le même changement.

## Jeux spéciaux : fonctionnement commun

Jeux à avancée quotidienne (un message actif à la fois, publié par `jeux/scripts/post<Jeu>.js`, boutons routés par `jeux/discord/routes/jeuxSpeciaux.js`) : Robinson, Mario Clash, Gobelet, Blackjack, Meow, Goblin Hunters, Pont du Troll, Le Coffre (+ Qui est-ce ?, archivé). Un seul jeu spécial actif à la fois sur le salon public, affiché dans `/mini-jeux` (`SPECIAL_GAMES`, `jeux/discord/handlers/minijeux.js`, premier état non terminé sur le salon public).

### Lancement : jour d'annonce obligatoire

- ⚠️ Tout jeu spécial publie d'abord un **jour d'annonce** (ou d'inscription) au lancement manuel ; le Jour 1 n'arrive qu'au passage suivant du cron. Jamais de lancement direct au Jour 1.
- État : `phase: "annonce"` (`"inscription"` pour Goblin Hunters), `jour: null`. `/mini-jeux` affiche alors « Phase de présentation du jeu ». Un état sans `phase` est traité comme un jour normal.
- Modèle : `postMarioClash()` (`jeux/discord/handlers/marioclash.js`).

### Textes communs : annonce, fin de partie, Journal

- Pied de l'annonce : « La partie commence demain à <heure>. », heure de Paris calculée (été/hiver) : `heureCron(<jeu>)` (Robinson, Mario Clash, Pont du Troll, Le Coffre), `debutJournee(<jeu>)` pour Blackjack et Gobelet (début de la première main). Jeux à inscriptions (Meow, Goblin Hunters) : pied « Clôture des inscriptions : … ».
- Titre de fin : « 🏁 <Nom du jeu> : fin de partie » (Robinson, Blackjack, Jeu du Gobelet, Meow, Goblin Hunters, Mario Clash, Pont du Troll, Le Coffre, Qui est-ce ?) ; l'issue propre au jeu (Radeau parti, naufrage, bande gagnante…) va dans la description.
- Bouton Journal seulement si l'historique des actions individuelles a un intérêt (Blackjack, Gobelet, Meow, Goblin Hunters, Mario Clash) ; sans objet pour Robinson, le Pont du Troll et Le Coffre.

### Cron et `--require-active`

- Workflow `.github/workflows/<jeu>.yml` : `workflow_dispatch` (lancement) + `schedule` quotidien. Horaires : voir « Crons GitHub Actions (jeux spéciaux) » (de 7h02 à 7h20 UTC).
- ⚠️ Heures de cron : source unique `jeux/services/horairesCrons.js` (`CRONS`), utilisée par la clôture des inscriptions (`dateCloture()`) et par toute heure affichée aux joueurs (`heureCron()` : heure du cron à Paris, été/hiver ; `heureRondeCron()` pour les plages « de 8h à minuit »). Format unique : « 8h » pile, « 8h02 » sinon. `horairesCrons.test.js` vérifie que chaque `.yml` porte ces horaires : modifier les deux ensemble.
- Le run `schedule` passe `--require-active` (`requireActiveState`) : sans état en Redis, ne fait rien. Pour économiser les minutes GitHub Actions, une première étape du workflow lit `<jeu>:state` dans Upstash (API REST, `curl …/get/<jeu>:state`) et, sur `{"result":null}` seulement, saute checkout, `npm ci` et le script (output `actif`, `if:` sur chaque étape) ; toute autre réponse (erreur réseau, état présent, terminé compris) exécute le script. Jamais sauté en `workflow_dispatch`. `actions/setup-node` avec `cache: npm`. ⚠️ Le cron ne démarre jamais une partie seul ; seul un lancement manuel le fait (l'annonce compte comme partie active).
- Garde-fou anti-double-avancée : `isTooSoonSinceLastClosure()` refuse de clôturer un jour publié depuis moins de `MIN_HOURS_BETWEEN_CLOSURES` (8 h) (cron en retard après une relance manuelle). `--force` le contourne ; automatique hors `--public`. (Meow n'en a pas besoin : son jour se déduit de l'horloge de la partie, `jourDe()`, et un second passage le même jour est ignoré, `dejaPublie`.)
- Partie terminée (`state.termine`) : les runs suivants sont des no-op.

### Salon test / salon public : état partagé

- Tous les jeux réutilisent `DISCORD_CHANNEL_JEUX_TEST` (par défaut) et `DISCORD_CHANNEL_JEUX_PUBLIC` (`--public`) ; aucune variable de salon dédiée. Redis : même instance (`KV_REST_API_URL`/`KV_REST_API_TOKEN`), `automaticDeserialization: false`, un espace de clés par jeu.
- ⚠️ **Un seul état Redis par jeu, partagé entre les deux salons.** Si une partie est active sur l'autre salon, `post<Jeu>()` renvoie `wrongChannel` et ne publie rien : `npm run <jeu>:reset` avant de changer de salon.
- Archivage des manches (`<jeu>:manches`, `<jeu>:manche_seq`, `archiveManche()`) **uniquement** en publication réelle sur le salon public (`isPublic`), jamais en dry-run ni sur le salon de test. `npm run <jeu>:reset` conserve l'archive ; `<jeu>:reset:manches` l'efface (filet de sécurité).

### Deux mains par jour (Blackjack, Gobelet)

Jeux spéciaux Blackjack et Gobelet seulement (pas leurs duels) : `jeux/services/creneaux.js`, heure de Paris.

- **Créneaux** : ☀️ journée (`JOURNEE`, 8h30-20h) et 🌙 soir (`SOIR`, 20h-8h), une main par créneau. Le jour de jeu va de 8 h à 8 h (`jourDeJeu()`) : la main du soir appartient au jour publié le matin même. Aucun créneau ouvert de 8 h à 8h30.
- L'été, le jour n'est publié qu'à 9h04 (Blackjack) ou 9h06 (Gobelet) : la main de journée n'ouvre qu'à la publication. ⚠️ Tout texte joueur qui donne le début de la journée (Règles, annonce, pied, « rendez-vous demain à … », clic hors créneau) le calcule avec `debutJournee(jeu)` (`creneaux.js` : 8h30, ou l'heure du cron si elle est plus tardive), jamais en dur.
- **Décompte à 8 h** : `creneauJouable(publishedAt)` renvoie le créneau ouvert, ou null si le jour de jeu du clic n'est plus celui de la publication (jour suivant pas encore publié) ; plus aucune action après 8 h, le cron résout ensuite le jour tel qu'il était à 8 h. Une main pas finie à la fin de son créneau (20 h ou 8 h) est figée et résolue à la clôture comme une main en cours.
- Le créneau de Jouer se décide à l'heure du clic ; les boutons de la main le portent (`<action>:<jour>:<créneau>`, absent = journée) et sont refusés une fois le créneau passé (« ta main est figée »).
- Main du soir stockée à part (`<jeu>:hand:<jour>:2`) ; historique `{ jour, results, resultsSoir, … }` ; bilan du jour en deux blocs ☀️ Journée / 🌙 Soir ; Journal avec les deux mains du jour. `/mini-jeux` : « a joué » = main du créneau ouvert, participants = joueurs ayant joué au moins une main du jour.

### Ping `@MINI-JEUX`

- Rôle résolu par `getRoleIdByName(MINI_JEUX_ROLE_NAME)` (`@clash/commun/discordRoles.js`), injecté via `buildRolePingFields()`.
- ⚠️ **Jamais de ping pendant les tests d'un jeu** (salon de test, dry-run, outils e2e), ni rôle ni joueurs : double verrou.
  - Script : `NO_PING = --no-ping || !PUBLIC` dans chaque `post*.js`.
  - Fonction de publication : `if (!isPublic) noPing = true;` en tête de chaque `post<Jeu>()`, quel que soit l'appelant, et en tête de `publishAndWriteState()` quand une fin de partie (annulation comprise) peut partir d'un clic avec l'état stocké (Meow, Goblin Hunters, Qui est-ce ?).
  - Tout nouveau jeu reprend ce verrou et un test qui publie hors public en demandant le ping (`noPing: false`) puis vérifie qu'aucun message n'a de `content` ni d'`allowed_mentions` (modèle : `jeux/services/pont.test.js` ; Blackjack, Gobelet, Meow, Goblin Hunters et Mario Clash : `jeux/discord/handlers/jeuxSpeciauxPing.test.js`, qui vérifie aussi l'annulation au clic de Meow et Goblin Hunters : ping en public, une seule annonce, aucun ping hors public).
  - Les mentions dans un embed ne notifient jamais : seul le `content` du message pingue.
- Ping à l'annonce, à chaque jour de jeu et à la fin de partie (y compris annulation). Au Jour 1 des jeux à inscriptions (Meow, Qui est-ce ?, Goblin Hunters), seuls les inscrits sont mentionnés (`buildUserPingFields()`, PNJ exclus), pas le rôle. Rappels de la fenêtre d'inscription : sans ping. Un jeu à deux messages par jour ne pingue qu'au premier (Pont du Troll : le matin).

### Inscriptions (Meow, Qui est-ce ?, Goblin Hunters)

- Fenêtre de `fenetre_inscription_jours` (2) jours. `closingAt` = J + 2 à l'heure du cron du jeu (`dateCloture()` de `horairesCrons.js` : Meow 7h08, Goblin Hunters 7h10 UTC ; Qui est-ce ?, archivé, 8h20 UTC en dur), affichée en pied d'embed. ⚠️ `closingAt` ne doit jamais tomber après le passage du cron, sinon le Jour 1 attend 24 h de plus : il est stocké à l'ouverture, donc un changement d'heure de cron ne vaut que pour les inscriptions ouvertes ensuite.
- Pendant la fenêtre, chaque passage du cron republie un rappel (sans ping). Effectif `effectif_max` atteint : lancement anticipé au passage suivant du cron.
- **Clôture à l'heure** (`inscriptionsCloses(state)`) : dès `closingAt` passé, S'inscrire et Se désinscrire sont refusés en éphémère, et le premier clic déclenche `cloturerInscriptions()` :
  - moins de `effectif_min` inscrits → « partie annulée » (dates d'ouverture/clôture, effectif minimum), `termine: true`, publiée comme au passage du cron (`publierAnnulation()`) : message d'inscription supprimé, nouveau message avec ping du rôle (une édition sur place ne notifie pas), état `isPublic`/`noPing` relu pour le double verrou. ⚠️ Une seule annonce même si cron et clic se croisent : verrou `<jeu>:annulation` (SET NX, 3 jours, libéré si la publication échoue, effacé par `<jeu>:reset`) ; Qui est-ce ? (archivé) édite encore sur place sans ping ;
  - sinon → « inscriptions closes », message remplacé sur place, `cloture: true` ; le Jour 1 part au passage du cron.
- Au passage du cron après `closingAt` : annulation (sans prolongation) si effectif minimum non atteint, sinon Jour 1. Les inscrits ayant quitté le serveur (404 sur `GET /guilds/{id}/members/{id}`, `membresPartis()` dans `@clash/commun/discordUsers.js`) sont désinscrits à chaque passage et avant le décompte.
- Effectifs (`jeux/data/<jeu>/<jeu>.json`) : Meow 14-22, Qui est-ce ? 10-18, Goblin Hunters 10-18.
- Tests : `--force-close` ignore `closingAt` (automatique hors `--public` pour Meow et Qui est-ce ?) ; sur le salon de test, Meow et Qui est-ce ? complètent l'effectif avec des PNJ.

### Classements

- Rangs ex aequo : deux joueurs à égalité partagent le même rang (« 1, 2, 2, 4 ») via `rangExAequo()` (`@clash/commun/classement.js`) ; les récaps utilisent `findTiedRank()`.
- ⚠️ Rang écrit avec le point échappé (`` `${rang}\\. ${nom}` ``, rendu « 1. ») : une ligne « 1. … » est une liste markdown que Discord renumérote (1, 2, 3…), ce qui efface les ex aequo. Appliqué aux classements du Pont du Troll, du Coffre, de Pile Poil, de Blackjack, Gobelet, Blackjack Duel et Gobelet Duel, de Mario Clash (rang hors podium) et de Meow (actions cumulées par bande). Départages propres à un jeu : voir sa section.


## Crons GitHub Actions (jeux spéciaux)

Chaque jeu à avancée quotidienne a son propre workflow `.github/workflows/<jeu>.yml`. ⚠️ Règle : jeux spéciaux, Pile Poil et Boss de **7h02 à 7h20 UTC**, une minute paire **distincte** chacun (après 7h00 UTC, donc après le décompte de 8h à Paris en hiver, condition des jeux dont le jour bascule à 8 h ; Meow avant sa distribution de 8h30 en hiver). Mini-jeux hebdomadaires de 18h02 à 18h10 UTC (voir leurs workflows `jeux-*.yml`). Horaires déclarés dans `jeux/services/horairesCrons.js` (`CRONS`), vérifiés par `horairesCrons.test.js`. Heure de Paris : +1 h en hiver, +2 h en été.

| Jeu                   | Workflow            | Cron UTC                                                                       |
| --------------------- | ------------------- | ------------------------------------------------------------------------------ |
| Robinson              | `robinson.yml`      | `2 7 * * *` (l'île dort de minuit à 8 h)                                       |
| Blackjack             | `blackjack.yml`     | `4 7 * * *` (après le décompte de 8 h des deux mains)                          |
| Jeu du Gobelet        | `gobelet.yml`       | `6 7 * * *` (après le décompte de 8 h des deux mains)                          |
| Meow                  | `meow.yml`          | `8 7 * * *` (après le bilan de 8 h)                                            |
| Goblin Hunters        | `goblinhunters.yml` | `10 7 * * *`                                                                   |
| Mario Clash           | `marioclash.yml`    | `12 7 * * *`                                                                   |
| Pont du Troll         | `pont.yml`          | `14 7 * * *` (résultat et Vrai/Faux) et `4 13 * * *` (ponts)                   |
| Le Coffre             | `coffre.yml`        | `16 7 * * *` (code de la veille et nouveau coffre)                             |
| Pile Poil             | `pilepoil.yml`      | `18 7 * * *` (jeu quotidien sans fin : voir « Pile Poil »)                     |
| Boss de fin de saison | `boss.yml`          | `20 7 * * *` (tous les jours, sans `--require-active` : voir « Boss de fin de saison ») |

Qui est-ce ? (`quiestce.yml`, `20 8 * * *`) a son cron commenté : voir « Jeux archivés et supprimés ».

- Le cron lance `npm run <jeu>:public -- --require-active` : il n'avance qu'une partie déjà lancée. Le lancement se fait à la main (`workflow_dispatch`, bouton « Run workflow » ou `gh workflow run <fichier>.yml`).
- ⚠️ Ne jamais caler deux crons sur la même minute ni sur une heure ronde : les triggers `schedule` de GitHub sont _best-effort_ et retardés aux heures chargées.
- Coût : étape préalable qui saute l'installation sans partie lancée et cache npm (voir « Cron et `--require-active` »).
- ⚠️ Un trigger `schedule` peut se désynchroniser silencieusement côté GitHub (aucun run, `workflow_dispatch` fonctionne toujours). Correctif officiel : pousser un commit sur la branche par défaut qui touche le workflow ([community#185355](https://github.com/orgs/community/discussions/185355)).
- Rattrapage d'un cron manqué : `workflow_dispatch`. Sans risque grâce aux garde-fous anti-double-avancée (ex. `isTooSoonSinceLastClosure()`, `jeux/services/robinson.js`).


## Robinson (survie collaborative)

Jeu spécial collaboratif de 7 jours (`duree_jours`) : la communauté, naufragée et sans espoir de secours, doit construire un Radeau et partir avant le tsunami de l'aube du Jour 8. Chaque jour, chaque membre choisit une action : 🎣 Pêcher, 💧 Eau, 🪵 Bois ou 🛶 Radeau. La météo du jour fixe ce que rapporte chaque action ; le Radeau ne part qu'à une aube ensoleillée. Pas de commande slash, pas d'inscription. Mécaniques communes (annonce, cron `--require-active`, salon test/public, ping) : voir « Jeux spéciaux : fonctionnement commun ».

| Rôle | Fichier |
| --- | --- |
| Règles pures, Redis | `jeux/services/robinson.js` |
| Image du jour | `jeux/services/robinsonImage.js` (`GET /api/robinson/plateau?d=`, `jeux/server/imageRoutes.js`) ; rendu local : `node jeux/outils/robinson/renderPlateau.mjs <sortie.jpg> [jour]` |
| Discord (message du jour, boutons, `postRobinson()`) | `jeux/discord/handlers/robinson.js` (Components V2 : `jeux/discord/composantsV2.js`, partagé avec le Pont du Troll) |
| Routage (`robinson_vote:<jour>:<action>`, `robinson_embarquer:<jour>`, `robinson_regles`) | `jeux/discord/routes/jeuxSpeciaux.js` |
| Publication (manuel/cron) | `jeux/scripts/postRobinson.js` |
| Config | `jeux/data/robinson/robinson.json`, `jeux/data/robinson/narratifs.json` (textes cosmétiques) |
| Simulation d'équilibrage | `jeux/outils/robinson-simulation/simuler.mjs` (`--n`, `--v 6,10,15,22`, surcharges `--fiab`, `--soleil`, `--planches`) |
| Illustrations | `jeux/public/images/robinson/` : `rob-01` annonce, `rob-10` départ du Radeau, `rob-04` défaite |
| Tests | `jeux/services/robinson.test.js` |

### Règles (Robinson)

- **Journée de 8 h à minuit, heure de Paris** (`journeeOuverte()`, `parisParts()`) : de minuit à 8 h, « toute l'île dort », plus aucun clic n'est accepté (éphémère « 🌙 Toute l'île dort ») ; après 8 h, le jour reste fermé jusqu'à la publication du suivant par le cron (`7h02 UTC`, 8h02 à Paris en hiver, 9h02 en été). Textes joueurs : « minuit » est fixe ; l'heure du réveil (Règles) est calculée selon la saison (`heureReveil()`, 8h ou 9h), le pied de l'annonce et l'éphémère « nouveau jour vers … » donnent l'heure du cron (`heureCron("robinson")`).
- **Un choix par jour, définitif** (`recordVote()`, `HSETNX`) : même action recliquée = rappel, autre action = refus. **Rien n'est appliqué au clic** : stocks et planches ne bougent qu'à la nuit (cron).
- **Météo** (`config.meteos`, tirage pondéré indépendant chaque jour, `tirerMeteo()`) : celle du jour est **certaine** et affichée dès la publication ; elle fixe ce que rapporte chaque joueur (`rendement()`).

| Météo | Poids | 🐟 | 💧 | 🪵 | Départ à l'aube |
| --- | --- | --- | --- | --- | --- |
| ☀️ Soleil | 45 | 5 | 4 | 5 | oui |
| ☁️ Nuages | 25 | 5 | 4 | 4 | non |
| 🌧️ Pluie | 20 | 4 | 6 | 3 | non |
| ⛈️ Tempête | 10 | 2 | 2 | 2 | non |

- **Prévision de demain** (`prevoirMeteo()`) : la vraie météo de demain avec la probabilité `fiabilite_prevision` (3/4), sinon une des trois autres. La vraie météo de demain (`state.meteoSuivante`) est tirée à l'avance et reste secrète.
- **Repas de la nuit** (`repasDeLaNuit()`) : 1 🐟 et 1 💧 par joueur **de la veille** (`state.vVeille`, votants uniques du jour précédent), 1 🪵 pour 2 (arrondi au supérieur). Connu dès le matin, il ne bouge pas de la journée ; une baisse de participation coûte donc cher (même repas, moins de bras). Aucun la nuit du Jour 1 (`nuit1_gratuite`) ni si personne n'a joué la veille. Un stock insuffisant = **défaite** (famine).
- **Radeau** : chaque vote 🛶 ajoute 1 planche (sans coûter de Bois). Il est **prêt** quand `planches ≥ planches_par_joueur × V` (2 par joueur du jour, `radeauPret()`) ; l'objectif suit donc les joueurs du jour.
- **Embarquement** (`robinson_embarquer:<jour>`, `embarquer()`) : bouton 🚣 sur une seconde rangée dès que le Radeau est prêt (planches du jour comprises, il peut apparaître ou disparaître en cours de journée). Geste gratuit en plus de l'action du jour, refusé sans action du jour, **durable** jusqu'à la fin de la partie (`HSETNX robinson:a_bord`). Ni minimum ni places limitées.
- **Départ** : à l'aube, si ☀️, Radeau prêt et au moins un joueur à bord → victoire. Ceux qui n'ont pas embarqué « restent sur l'île » (badge). Pas de départ à l'aube du Jour 8 → défaite (le tsunami emporte le camp, narré dans l'annonce, l'intro du Jour 1, les Règles et la prévision du Jour 7).

### Nuit (`postRobinson()` → `resoudreNuit()`, fonction pure)

Ordre : récoltes (`votes × rendement`), planches du jour, repas des joueurs de la veille (défaite si un stock passe sous 0, stocks affichés à 0), puis aube avec la vraie météo du lendemain (départ). Sinon : jour suivant (météo du lendemain révélée, nouvelle météo tirée pour le surlendemain, nouvelle prévision), votes du jour effacés. Le bilan de la nuit (`state.bilan`) s'affiche en tête du message suivant.

⚠️ Le repas passe avant l'aube : une famine empêche le départ, même au soleil.

### Interface (Robinson)

- **Components V2** (`versV2()`, comme le Pont du Troll) : un seul bloc, l'image en galerie. Titre `🏝️ Robinson (Jour N/7)`.
- Texte : bilan de la nuit (« 🌙 Cette nuit » : travail, repas, aube), météo du jour en titre `###` et rendements, texte narratif, prévision (« 🔭 Demain : 🌧️ Pluie probable »). Sous l'image : stocks récoltes du jour comprises, repas de la nuit (« 🍽️ Repas de cette nuit pour 10 joueurs d'hier »), alerte « ⚠️ Il manque encore… pour cette nuit ! », Radeau (« 21 planches à l'aube, il en faut 24 pour 12 joueurs »), « ✅ Le Radeau est prêt : embarquez ! » et « 🚣 N joueurs à bord ». Pied : joueurs du jour.
- Boutons : `[🎣 Pêcher (n)]` `[💧 Eau (n)]` `[🪵 Bois (n)]` `[🛶 Radeau (n)]` `[📖 Règles]`, puis `[🚣 Embarquer]` quand le Radeau est prêt. Répartition et projection sont visibles (jeu collaboratif, les joueurs se coordonnent).
- Chaque vote ou embarquement rafraîchit le message (`refreshPublicMessage()`, PATCH direct).
- Vocabulaire joueur : « cette nuit » (repas) et « à l'aube » (départ, planches), jamais « ce soir ». Pied du message : « Jusqu'à minuit ».
- **Fin de partie** : bilan de la nuit, récit de l'issue, illustration, **badge de participation** (pas de classement) : « 🚣 Partis en Radeau » et « 🏝️ Restés sur l'île » en cas de victoire, « 🏅 Naufragés de cette aventure » sinon, joueurs groupés par jours joués (`groupesBadge()`, `robinson:jours_joues`), puis les 10 dernières manches (🏆 sur la meilleure).
- **PNJ du salon de test** : 5 joueurs fictifs (`pnj-1` à `pnj-5`) choisissent une action au hasard à chaque publication et embarquent une fois sur deux quand le Radeau est prêt (`jouerPnj()`). Jamais sur le salon public, même demandés (`pnj && !isPublic`) ; `--sans-pnj` les désactive. Pas de passeport.
- ⚠️ **Jamais de ping hors salon public** : `postRobinson()` ne pingue que si `isPublic` et sans `noPing` (annonce, chaque jour, fin). Testé dans `robinson.test.js`.

### Image du jour

`robinsonImage.js` : SVG **900 × 600** rastérisé par `@resvg/resvg-js` (police Inter), JPEG. Bandeau (titre, frise des 7 jours : météo passée, jour courant entouré, prévision de demain en pointillés, « ? » au-delà), météo du jour et rendements, prévision de demain, trois stocks (stocks du matin + récoltes déjà cliquées, mis à jour à chaque vote) avec le repas de la nuit (trait blanc, fixe de la journée ; vert couvert, orange sous le besoin, rouge à 0), Radeau (une case par planche sur l'objectif, « N à bord » quand il est prêt). Icônes dessinées (resvg ne rend pas les emojis en couleur).

Rendu sans état (`encodePlateau()`, JSON en base64url). ⚠️ Anti-spoiler : seule la **prévision** de demain est encodée, jamais `meteoSuivante` (testé). ⚠️ Lisibilité mobile : aucun texte < 36 px sur 900 px, tout changement vérifié réduit à 360 px (`sips -Z 360`).

### Équilibrage

⚠️ Calibré par `jeux/outils/robinson-simulation/simuler.mjs` (lit la config réelle et `resoudreNuit()`) : tout changement de météo, de rendements, de repas ou de planches doit être revalidé. Cibles : groupe organisé de 15 joueurs dont 15 % hors plan ≈ 60 % de victoire, groupe au hasard ≤ 10 %, départs étalés du Jour 5 à l'aube du Jour 8, défaites partagées entre famine et absence de départ. La fiabilité de la prévision (3/4 ou 4/5) ne change presque rien ; la fréquence du soleil règle la difficulté. Les petits groupes gagnent moins (≈ 32 % à 6 joueurs) : une absence y pèse plus lourd, le repas suivant les joueurs de la veille.

Contraintes issues de la simulation :
- 2 planches par joueur, pas 1 : sinon tout le groupe vote Radeau le même jour et part aussitôt ;
- nuit du Jour 1 gratuite : sans elle, 10 % de victoire environ ;
- embarquement gratuit : s'il coûtait l'action du jour, la victoire tomberait à ≈ 16 % à 15 joueurs ;
- pas de classement individuel : tout score personnel pousse à jouer contre le groupe (seul le badge récompense l'assiduité).

### Manches

`archiveManche({ outcome, cause, jour, planches, nbJoueurs, nbABord, resolvedAt })`, **uniquement en publication publique**. Score (`computeMancheScore()`) : départ à l'aube du Jour d → `1000 + (duree_jours + 2 − d)` ; défaite = dernier jour joué. `victoire_jour11` (ancienne victoire par survie, 500) n'existe plus que dans l'archive (`outcomeLabel()` garde son libellé).

### Config (`jeux/data/robinson/robinson.json`)

`duree_jours` (7), `planches_par_joueur` (2), `fiabilite_prevision` (0,75), `nuit1_gratuite` (true), `repas` (`{ poisson: 1, eau: 1, bois_par_joueurs: 2 }`), `actions` (`label`, `emoji`, `resource`), `meteos` (`nom`, `emoji`, `poids`, `rendements`, `depart`). Chargée une fois (`loadRobinsonConfig()`), jamais mutée.

### Redis (`robinson:*`)

| Clé | Type | Contenu |
| --- | --- | --- |
| `robinson:state` | STRING | `{ phase, jour, channelId, messageId, publishedAt, termine, stocks, planches, meteo, meteoSuivante, prevision, meteosPassees, vVeille, bilan, issue, cause }`, muté **uniquement au cron** (`meteoSuivante` secrète) |
| `robinson:votes:<jour>` | HASH | `discordId → action` (`HSETNX`, effacé à la nuit) |
| `robinson:vote_usernames:<jour>` | HASH | `discordId → pseudo` (affichage admin, effacé à la nuit) |
| `robinson:jours_joues` | HASH | `discordId → jours joués` (badge), remis à zéro au Jour 1 |
| `robinson:a_bord` | HASH | `discordId → jour d'embarquement` (`HSETNX`), remis à zéro au Jour 1 |
| `robinson:usernames` | HASH | `discordId → dernier pseudo` (badge), remis à zéro au Jour 1 |
| `robinson:manches` / `robinson:manche_seq` | HASH / compteur | archive permanente des manches |

`resetRobinson()` efface aussi les clés de l'ancienne version du jeu (stocks séparés, constructions, épuisement, historique) si elles existent encore.

### Scripts et workflow

| Commande | Effet |
| --- | --- |
| `npm run robinson:test` / `:test:dry` | salon de test (`DISCORD_CHANNEL_JEUX_TEST`, 5 PNJ, jamais de ping) / aperçu console |
| `npm run robinson:public` / `:public:dry` | salon public (`DISCORD_CHANNEL_JEUX_PUBLIC`) / aperçu |
| `npm run robinson:reset` | efface la partie en cours (**destructif**, garde les manches) |
| `npm run robinson:reset:manches` | idem + `robinson:manches`/`manche_seq` |
| `npm run robinson:status` | état courant, votes du jour, joueurs à bord, projection de la nuit ; vraie météo de demain seulement avec `-- --spoiler` |
| `npm run robinson:refresh` / `:refresh:dry` | réédite le message du jour en place (sans résoudre la nuit) après un correctif de texte |

Workflow `.github/workflows/robinson.yml` : cron `2 7 * * *` UTC (avec `--require-active`) + `workflow_dispatch` (lancement). Variables : `DISCORD_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_CHANNEL_JEUX_PUBLIC`/`_TEST`, `KV_REST_API_URL`/`KV_REST_API_TOKEN` (aucune spécifique). Changement de règles : uniquement entre deux parties, suivi de `npm run robinson:reset`.


## Blackjack — bats le Croupier

Jeu spécial de 7 jours (`duree_jours`) : chaque membre affronte le Croupier en solo, deux mains par jour (☀️ 8h30-20h, 🌙 20h-8h, voir « Deux mains par jour »), classement cumulé révélé après le Jour 7. Pas de commande slash.

| Rôle                                         | Fichier                                                  |
| -------------------------------------------- | -------------------------------------------------------- |
| Règles, Redis                                | `jeux/services/blackjack.js`                             |
| Discord (embeds, boutons, `postBlackjack()`) | `jeux/discord/handlers/blackjack.js`                     |
| Routage des boutons                          | `jeux/discord/routes/jeuxSpeciaux.js`                    |
| Publication quotidienne                      | `jeux/scripts/postBlackjack.js`                          |
| Config                                       | `jeux/data/blackjack/blackjack.json` : `duree_jours` (7) |
| Simulation (équilibrage des règles)          | `jeux/outils/blackjack-simulation/simulation.mjs`        |

### Déroulement (Blackjack)

- Un seul message actif. `postBlackjack()` clôture le jour actif (`resolveDay()`, points attribués), puis publie le jour suivant ou, après le Jour 7, la révélation finale (`termine: true`, les runs suivants sont des no-op). Points et mains remis à zéro au passage au Jour 1.
- Garde-fou `isTooSoonSinceLastClosure()` (`MIN_HOURS_BETWEEN_CLOSURES` = 8 h) : empêche un cron en retard de re-clôturer un jour rouvert à la main. Contourné par `--force`, et automatiquement hors `--public` (`postBlackjack.js`).
- Une main `en_cours` à la clôture est figée sur son score courant (jamais ignorée).

### Croupier

Règles officielles (choix validés par simulation, `jeux/outils/blackjack-simulation/simulation.mjs`), communes au jeu spécial et au duel contre le Croupier :

- `dealerPlay()` : 2 cartes, puis le Croupier pioche jusqu'à 17 et reste sur tout 17 (souple compris). Sa main entière est tirée à l'ouverture du jour (sabot infini, indépendant des joueurs) ; il peut dépasser 21 (environ 28 % des mains jouées jusqu'au bout).
- **Carte visible** : seule `dealer.cards[0]` est montrée à l'ouverture (« 🎩 Carte visible du Croupier : K♠️ »), la seconde est cachée. ⚠️ Ni la carte cachée ni le score ne doivent fuiter (texte comme URL d'image) avant la clôture, sauf sur un Blackjack du Croupier.
- **Blackjack du Croupier** (`dealerHasNatural()`) : vérifié d'emblée, la main du joueur s'arrête dès la distribution (`dealHand()`), Blackjack contre Blackjack = égalité.
- **Jeu spécial** : un Croupier par créneau pour tous les joueurs (`state.dealer` journée, `state.dealerSoir` soir, tirés tous deux à l'ouverture du jour ; seule la carte visible du Croupier de la journée est dans le message public, celle du soir s'affiche quand on joue), ses mains sont dévoilées au bilan du lendemain (jamais au joueur qui a fini, l'info circulerait). **Duel contre le Croupier** : sa main est dévoilée dès que la main du joueur est finie (la manche se résout aussitôt).

### Main du joueur

- `drawCard()` : rang uniforme parmi 13 (sabot virtuel par joueur, pas de deck partagé), couleur cosmétique. As = 11 ou 1. `drawUniqueCard()` évite deux fois la même carte exacte dans une main.
- 🃏 **Jouer** (2 cartes, `dealHand()`, `stand` automatique sur 21), 👆 **Piocher** (répétable), 🛑 **Arrêter**, 💰 **Doubler** (seulement sur les 2 cartes de départ, `canDouble()` : une seule carte de plus, puis la main s'arrête, `double: true`). Actions pures dans `applyHandAction()`. Au-delà de 21 : `bust`, main perdue, même si le Croupier dépasse aussi.
- **Blackjack naturel** (`isNatural()`) : 21 avec les 2 cartes de départ ; il bat un 21 en 3 cartes ou plus.
- Tout se joue en éphémère : rien n'est repatché sur le message public, la main reste secrète jusqu'au bilan du lendemain.

### Barème et classement (Blackjack)

| Résultat (`compareToDealer()`)                      | Points (`pointsForResult(result, double)`) |
| --------------------------------------------------- | ------------------------------------------ |
| Blackjack naturel (`blackjack`)                     | 3                                          |
| Victoire (`win`, dont tout dépassement du Croupier) | 2                                          |
| Égalité (`push`)                                    | 1                                          |
| Défaite, dépassement, main non jouée                | 0                                          |

- Main doublée : points ×2 (victoire 4, égalité 2). Le drapeau `double` suit la main jusqu'au résultat (`resolveDay()`).

- `buildRanking(points, usernames, cardsDrawn)` : points décroissants, puis **moins de cartes piochées** sur la manche (`sumCardsPerPlayer()`, jours clôturés seulement, les deux créneaux, d'après `blackjack:historique`). Deux joueurs ne sont ex aequo qu'à points **et** cartes égaux. Le critère n'est pas affiché dans les embeds, seulement dans `blackjack:status`/`blackjack:scores` (colonne `Cartes`).
- Score de manche cumulé dans l'historique de saison des mini-jeux (`miniJeuxHistory.js`, champ `points`).

### Interface (Blackjack)

- Titre `🃏 Blackjack (Jour X/7)`. Carte visible du Croupier en texte rang+couleur (`K♠️`) : ⚠️ ne pas utiliser les glyphes Unicode de cartes (U+1F0A0-1F0DF), minuscules sur Discord.
- **Image de la main** (éphémère, jeu spécial et duel) : `jeux/services/blackjackImage.js`, route `/api/blackjack/main?d=` (`encodeMain()`, rendu sans état, format portrait 600 px pour le mobile). Tapis vert, cartes classiques dessinées en SVG : Croupier en haut (jeu spécial et duel), absent en 1v1, joueur en bas, score en pastille, palette du Gobelet (bleu en cours, vert victoire, gris égalité, rouge défaite ou dépassement ; un Blackjack garde le vert avec un contour doré et une étoile ; Croupier gris, étoile sur un Blackjack, rouge s'il dépasse), puce « ×2 » sur une main doublée, légende « Jour N » / « Manche N/M ». Les cartes se chevauchent dès qu'elles ne tiennent plus côte à côte. ⚠️ Tant que la main du Croupier n'est pas dévoilée, l'URL ne contient que sa carte visible : cette carte, un dos et une pastille « ? ». Le texte de l'embed ne garde que le message de statut.
- Bilan de la veille (`formatResultsSection()`) : main du Croupier (« Blackjack » ou « dépasse 21 »), résumé, seuls les gagnants sont nommés (Blackjacks et égalités comptés).
- Boutons du message public `[🃏 Jouer]`, `[📜 Journal]` (main du jour, classement cumulé, 10 derniers jours), `[📖 Règles]`.
- Illustrations : `jeux/public/images/blackjack/blackjack-start.webp` (Jour 1, révélation finale) et `blackjack-game.webp` (autres jours), suffixe `?v=` (`BLACKJACK_IMAGE_VERSION`) à incrémenter après remplacement d'un fichier.
- La révélation finale liste les vainqueurs des manches précédentes.

### Manches (Blackjack)

`archiveManche({ ranking, winners, maxPoints, resolvedAt })` archive chaque partie terminée dans `blackjack:manches` (numéro via `INCR blackjack:manche_seq`), **uniquement en publication publique** (`isPublic: true`), jamais en dry-run ni sur le salon de test.

### Stockage Redis (`blackjack:*`)

| Clé                                                 | Type   | Contenu                                                                                                |
| --------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| `blackjack:state`                                   | STRING | `{ phase, jour, dealer, dealerSoir, channelId, messageId, publishedAt, termine }`                      |
| `blackjack:points`                                  | HASH   | `discordId → points` de la manche (`HINCRBY`)                                                          |
| `blackjack:usernames`                               | HASH   | `discordId → pseudo` (repli d'affichage)                                                               |
| `blackjack:hand:<jour>` / `blackjack:hand:<jour>:2` | HASH   | main de la journée / du soir : `discordId → { cards, score, status, username, double? }`               |
| `blackjack:historique`                              | HASH   | `jour → { jour, dealer, results, dealerSoir, resultsSoir, resolvedAt }`, effacé par `resetBlackjack()` |
| `blackjack:manches`                                 | HASH   | `manche → { manche, ranking, winners, maxPoints, resolvedAt }`, jamais nettoyé sauf `--manches`        |
| `blackjack:manche_seq`                              | STRING | compteur de manches                                                                                    |

### Scripts et cron (Blackjack)

| Commande                                   | Effet                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| `npm run blackjack:test` / `:test:dry`     | Salon de test (`DISCORD_CHANNEL_JEUX_TEST`) / aperçu console          |
| `npm run blackjack:public` / `:public:dry` | Salon public (`DISCORD_CHANNEL_JEUX_PUBLIC`)                          |
| `npm run blackjack:reset`                  | **Destructif** : partie en cours effacée, `blackjack:manches` préservé |
| `npm run blackjack:reset:manches`          | **Destructif** : efface aussi l'archive des manches                    |
| `npm run blackjack:status`                 | État courant et projection de la clôture, sans Discord                 |
| `npm run blackjack:scores`                 | Classement cumulé seul                                                 |

Cron `.github/workflows/blackjack.yml` : `4 7 * * *`. Variables : `DISCORD_CHANNEL_JEUX_TEST`/`PUBLIC`, `DISCORD_TOKEN`, `KV_REST_API_URL`/`KV_REST_API_TOKEN`.


## Jeu du Gobelet — dés façon Yahtzee

Jeu spécial de 7 jours sur le squelette de Blackjack, sans adversaire : deux fois par jour (☀️ 8h30-20h, 🌙 20h-8h, voir « Deux mains par jour »), chaque membre lance 5 dés, en conserve 0 à 5 et relance les autres jusqu'à 2 fois (3 tirages), puis marque une combinaison. Pas de commande slash.

| Rôle                      | Fichier                                                          |
| ------------------------- | ---------------------------------------------------------------- |
| Règles, Redis             | `jeux/services/gobelet.js`                                       |
| Discord (`postGobelet()`) | `jeux/discord/handlers/gobelet.js`                               |
| Publication quotidienne   | `jeux/scripts/postGobelet.js`                                    |
| Config                    | `jeux/data/gobelet/gobelet.json` : `duree_jours` (7), `trophees` |

Même déroulement et mêmes garde-fous que Blackjack (`isTooSoonSinceLastClosure()` : copie propre dans `gobelet.js`, chaque jeu à cron a la sienne). Points et combinaisons utilisées remis à zéro au passage au Jour 1.

### Barème

`COMBINATIONS` (`gobelet.js`, ordre croissant) est la source unique du calcul et des règles affichées (`formatBaremeLines()`). Règles communes au jeu spécial et à Gobelet Duel.

| Résultat           | Condition                                            | Points          | Proba. visée seule (3 tirages) |
| ------------------ | ---------------------------------------------------- | --------------- | ------------------------------ |
| Aucune combinaison | rien de libre, Joker déjà utilisé                    | 0               |                                |
| Joker (`JOKER`)    | voir ci-dessous                                      | somme des 5 dés |                                |
| Double quelconque  | au moins 2 dés identiques                            | 10              | 99,9 %                         |
| Brelan             | au moins 3 dés identiques                            | 20              | 74 %                           |
| Petite Suite       | 4 valeurs consécutives parmi les 5 dés (5ᵉ dé libre) | 25              | 62 %                           |
| Tout différent     | 5 valeurs distinctes, consécutives ou non            | 25              | 53 %                           |
| Pairs              | 5 dés pairs                                          | 30              | 51 %                           |
| Impairs            | 5 dés impairs                                        | 30              | 51 %                           |
| Full               | exactement 3 + 2                                     | 35              | 36 %                           |
| Carré              | au moins 4 dés identiques                            | 40              | 29 %                           |
| Grande Suite       | 1-2-3-4-5 ou 2-3-4-5-6                               | 40              | 26 %                           |
| Somme ≤ 7          |                                                      | 50              | 10 %                           |
| Somme ≥ 28         |                                                      | 50              | 10 %                           |
| Gobelet            | 5 dés identiques                                     | 60              | 4,6 %                          |

- **Calibrage** : barème évalué sur la partie complète en stratégie optimale (5, 7 et 10 manches ; Joker, unicité et choix de la combinaison compris). Critère : une combinaison plus facile à obtenir est marquée au moins aussi souvent qu'une plus difficile, et l'espérance d'une partie reste d'environ 150 / 200 / 265 pts sur 5 / 7 / 10 manches. Gobelet (60) et Double (10) sont fixes par habitude des joueurs. Exceptions assumées : le Full (35) est un peu surpayé (marqué plus souvent que Pairs ou Impairs, pourtant plus faciles) et Tout différent (25) un peu sous-payé (marqué moins souvent que Carré ou Grande Suite, pourtant plus difficiles). Toute modification du barème se revérifie par ce calcul.
- Avec Tout différent, des dés sans doublon forment toujours une combinaison : « Aucune combinaison » et le Joker automatique ne surviennent qu'une fois les combinaisons présentes déjà réalisées.
- **Unicité** : chaque combinaison ne rapporte qu'**une fois par partie**. Jeu spécial : une fois **par créneau** (combinaisons réalisées et Joker séparés pour la journée et le soir, comme deux parties de 7 mains dont les points s'additionnent : le calibrage sur 7 manches reste valable). `computeBestCombination(dice, used)` retient la plus payante parmi les combinaisons présentes (`listMatchingCombinations()`) et pas encore réalisées ; égalité de points départagée par `CATEGORY_PRIORITY` (la plus rare d'abord).
- ⚠️ Double, Brelan et Carré sont des motifs « **au moins** N dés » (un Carré contient un Brelan), pour qu'un joueur ayant déjà fait Carré puisse marquer Brelan. Le Full reste strict.
- **Joker** (une fois par partie, hors `COMBINATIONS`) : retenu automatiquement seulement si rien d'autre n'est libre, ou choisi volontairement dans le select de fin de main. Le bouton Valider l'ignore (`allowJoker: false`) : impossible de le griller dès le 1ᵉʳ tirage.
- « Aucune combinaison » vaut 0 et n'est jamais consommée (`withUsedCategory()`).
- **Choix de la combinaison** : en fin de main (3ᵉ tirage ou Valider), `listChoices(dice, used)` liste les combinaisons libres présentes plus le Joker s'il est libre. Avec 2 choix ou plus, `finishHand()` passe la main en statut `"choix"` et le joueur choisit dans un select (`gobelet_choix:<jour>` / `gobeletduel_choix:<manche>`, validé par `pickChoice()`) ; sinon la main est figée directement.
- Combinaisons réalisées : `gobelet:used` (journée), `gobelet:used_soir` (soir) / `gobeletduel:used` (`discordId → tableau JSON`), mises à jour **uniquement à la résolution** du jour ou de la manche ; affichées dans l'éphémère (« 🚫 Déjà réalisées »).

### Main du joueur (Gobelet)

- 🎲 **Jouer** lance 5 dés. Un bouton par dé (🔒 gardé / 🎲 relancé, la valeur en libellé ; pas les faces de dé communes, sélection moins lisible) : basculer ne consomme pas de tirage. La sélection **persiste** d'un tirage à l'autre (seuls les dés relancés repartent « non gardés »).
- 🔁 **Relancer** : relance les dés non gardés, 2 fois au plus.
- 👍 **Valider** : affiché dès que les dés courants forment une combinaison encore libre (hors Joker), y compris au 1ᵉʳ tirage ; son libellé ne nomme pas la combinaison. Un clic sur un bouton obsolète est ignoré, le message est repeint.
- Une main `en_cours` ou `"choix"` à la clôture est résolue par `resolveJour()` sur les dés courants (`computeBestCombination()`, Joker en dernier recours).
- Verrou par joueur et par jour, commun aux deux créneaux (`withHandLock()`, clé `gobelet:lock:<jour>:<discordId>`, 10 s) : un clic qui trouve le verrou pris est ignoré (sinon des clics simultanés relançaient sans faire avancer le compteur).
- ⚠️ Dés gardés stockés à part, un champ de hash par dé (`gobelet:kept:<jour>:<discordId>`, soir `gobelet:kept:<jour>:2:<discordId>`, `readKept`/`setKeptField`/`resetKept`) : deux clics simultanés sur des dés différents ne s'écrasent pas. Idem `gobeletduel:kept:<manche>:<discordId>`.

### Interface (Gobelet)

- Titre `🎲 Jeu du Gobelet (Jour X/7)`. Dés en titre Markdown avec des keycaps (`# 3️⃣ 5️⃣ 6️⃣ 2️⃣ 4️⃣`) : ⚠️ pas les glyphes U+2680-2685, minuscules sur Discord.
- Boutons `[🎲 Jouer]`, `[📜 Journal]`, `[📖 Règles]`.
- Illustrations `jeux/public/images/gobelet/gobelet.webp` (Jour 1, révélation finale) et `dices.webp` (autres jours), suffixe `?v=` (`GOBELET_IMAGE_VERSION`) ; originaux dans `jeux/data/gobelet/images/`.
- **Mentions spéciales** : `trophees` (`{ emoji, label, username }`, saisie à la main) affichées en « 🎖️ Mentions spéciales » dans la révélation finale. À vider pour la partie suivante.
- Archivage des manches : comme Blackjack (`archiveManche()`, public seulement). Le Gobelet n'est **pas** compté dans l'historique de saison des mini-jeux.

### Stockage Redis (`gobelet:*`)

| Clé                                             | Type            | Contenu                                                                                           |
| ----------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------- |
| `gobelet:state`                                 | STRING          | `{ phase, jour, channelId, messageId, publishedAt, termine }`                                     |
| `gobelet:points`                                | HASH            | `discordId → points` (`HINCRBY`)                                                                  |
| `gobelet:usernames`                             | HASH            | `discordId → pseudo` (repli)                                                                      |
| `gobelet:hand:<jour>` / `gobelet:hand:<jour>:2` | HASH            | main de la journée / du soir : `discordId → { dice, tirage, status, category, points, username }` |
| `gobelet:kept:<jour>:<discordId>`               | HASH            | `"0".."4" → "1"/"0"`                                                                              |
| `gobelet:lock:<jour>:<discordId>`               | STRING          | verrou de main (10 s)                                                                             |
| `gobelet:used` / `gobelet:used_soir`            | HASH            | `discordId → [catégories réalisées]` (journée / soir)                                             |
| `gobelet:historique`                            | HASH            | `jour → { jour, results, resultsSoir, resolvedAt }`, effacé par `resetGobelet()`                  |
| `gobelet:manches` / `gobelet:manche_seq`        | HASH / compteur | `manche → { manche, ranking, winners, maxPoints, resolvedAt }`, jamais nettoyé sauf `--manches`   |

### Scripts et cron (Gobelet)

Mêmes commandes que Blackjack avec le préfixe `gobelet:` (`test`, `test:dry`, `public`, `public:dry`, `reset`, `reset:manches`, `status`, `scores`). Cron `.github/workflows/gobelet.yml` : `6 7 * * *`. Variables : celles de Blackjack.


## Qui est-ce ? — démasquer les cartes secrètes en 7 jours

> 📦 **Archivé** (grille de cartes Clash Royale) : absent de `/mini-jeux`, cron commenté. Voir « Jeux archivés et supprimés ».

Jeu spécial 100 % asynchrone : chaque joueur reçoit en secret une carte d'une grille commune et enquête sur les cartes des autres, avec **une question par jour** sur sa cible puis une accusation. Un objet gratuit par jour et un par démasquage, offensif (contre sa cible) ou défensif (contre son enquêteur).

| Rôle                                               | Fichier                             |
| -------------------------------------------------- | ----------------------------------- |
| Règles pures (testées par `quiestceRules.test.js`) | `jeux/services/quiestceRules.js`    |
| Redis                                              | `jeux/services/quiestce.js`         |
| Grille                                             | `jeux/services/quiestceImage.js`    |
| Discord                                            | `jeux/discord/handlers/quiestce.js` |
| Publication                                        | `jeux/scripts/postQuiEstCe.js`      |
| Config                                             | `jeux/data/quiestce/quiestce.json`  |

Effectif `effectif_min` (10) à `effectif_max` (18), fenêtre d'inscription `fenetre_inscription_jours` (2), clôture calée sur le cron (`dateCloture()` : 8h20 UTC). Roster figé au lancement (aucune arrivée ensuite).

### Grille et questions

- **Grille** (`tirerGrille()`) : `taille_grille` (30) cartes de `jeux/data/cardNames.json` (au moins une par joueur), **une seule carte par profil de réponses** (sinon deux cartes seraient indiscernables), au moins 4 sorts, 2 bâtiments, 3 troupes aériennes, 1 ou 2 champions.
- **Compléments** : les troupes sans PV ni portée dans `cardNames.json` (sans stats dans `jeux/scripts/generateCardStats.js`) sont complétées pour Qui est-ce ? seulement par `complements` de `quiestce.json` (`completerCartes()`) : Gobelin géant, Machine gobeline, Dragon de l'enfer, Maître Mineur, Moine, Cavabélier, Buisson suspicieux, Trois mousquetaires. ⚠️ Ne pas les ajouter à `cardNames.json` (elles entreraient dans La Juste Carte).
- **Cartes écartées** (`carteEligible()`) : toute carte sans coût connu (Miroir) ou troupe sans PV/portée après compléments (Gang de gobelins, Fripons, Impératrice spirituelle : réponses ambiguës).
- **6 questions en tranches** (`QUESTIONS`) :

| Question         | Réponses                                                                 |
| ---------------- | ------------------------------------------------------------------------ |
| 💎 Rareté        | commune, rare, épique, légendaire ou champion (regroupés)                |
| 💧 Élixir        | 1 ou 2, 3, 4, 5 ou plus                                                  |
| 🧩 Type          | troupe terrestre, troupe aérienne, sort, bâtiment                        |
| 🏹 Portée        | mêlée, distance ; « sans objet » (sort, bâtiment)                        |
| 👪 Famille       | humain, gobelin, squelette, gargouille, aucune                           |
| ❤️ Points de vie | moins de 500, 500 à 1500, plus de 1500 ; « sans objet » (sort, bâtiment) |

- **Questions du jour** : 3 de base (`pool`, par jour) plus une 4e débloquée par la Loupe (`pool_loupe`). Une question déjà connue sur la cible n'est plus proposée ; si toutes celles du jour le sont, choix libre parmi les autres (`questionsPossibles()`).

### Règles (Qui est-ce ?)

- **Jour 1** (`demarrer()`) : grille tirée, une carte secrète par inscrit, première cible **en cercle** (chacun enquête sur le suivant d'un ordre aléatoire). Le message mentionne les inscrits (pas le rôle `@MINI-JEUX`, pingué à l'annonce, aux jours suivants et à la fin).
- **Indice de départ** (`assignerCible()`/`donnerIndice()`) : à chaque nouvelle cible, une caractéristique inconnue tirée au hasard, de préférence hors des questions du jour (Loupe comprise).
- **Chaque jour** : `questions_par_jour` (1) question, toutes cibles confondues ; puis une accusation au plus (`accusationsRestantes()`), parmi les cartes encore possibles.
- **Accusation juste** : +`points_carte` (3), plus `bonus_efficacite` selon le nombre d'indices connus (indice de départ compris) : +3 avec 1, +2 avec 2, +1 avec 3, rien au-delà. La cible perd `malus_demasque` (2). Le démasquage est public, la carte reste connue du seul enquêteur ; la cible garde sa carte (peut être redémasquée par un autre).
- **Choix de la cible suivante** (`choisirCible()`, `ciblesDisponibles()`) : au plus `enqueteurs_max` (2) enquêteurs par cible, jamais un joueur déjà démasqué par cet enquêteur ; liste triée du meneur au dernier, meneur présélectionné (« 🎯 Viser X (N pts) »).
- **Accusation ratée** : carte barrée, comptée dans le départage, note privée uniquement ; gratuite les `erreur_gratuite_jours` (1) premiers jours et pour la première ratée sous Double accusation, sinon −`malus_erreur` (1) point (ajouté à `malus`), pour qu'accuser au hasard chaque jour ne soit pas gratuit.
- **Survie** : +`bonus_survie_jour` (1) à chaque clôture pour tout joueur **actif ce jour-là** (`actifJour` : question, accusation, objet ou choix de cible) et non démasqué (`demasqueJour`). Un absent ne marque rien et peut finir en négatif.
- **Bots remplaçants** (`remplacerAbsents()` dans `cloturer()`, `jouerBots()`) : un joueur absent `absences_avant_remplacement` (2) clôtures de suite (compteur `absences`, amorcé par `veille.absents` s'il manque) est repris par un bot libre de `bots_remplacants` (« Kévina », « Georgette ») : même `discordId`, carte, cible, enquête et points, pseudo « Kévina (bot) », avatar : celui du bot Discord pour Kévina (`GET /users/@me` à chaque clôture, `avatarsDesBots()`), sinon la créature Clay fixe du rang du bot (`clay-01`, `clay-02` pour Georgette, reconnue par `quiestceImage.js`), annonce dans le bilan « 📰 Hier » (`veille.remplacements`). Plus de bot libre → le joueur reste absent. L'humain est bloqué (`agir()` → `remplace`, Journal refusé) ; son score de manche est figé au remplacement (`pointsRemplacement`, `classement()` → `remplace`, utilisé par l'archive des manches), le classement de la partie affiche le bot. À chaque clôture, avant `cloturer()`, chaque bot : toujours actif (survie), cible tirée au hasard parmi `ciblesDisponibles()` (pas le meneur, pour rester neutre), la question qui partage le mieux les cartes possibles, une accusation seulement quand une seule carte reste (jamais ratée), aucun objet utilisé. Les PNJ du salon de test, jamais actifs, sont remplacés aussi.
- **Fiche d'enquête** (`candidats()`) : cartes incompatibles barrées, ainsi que sa propre carte et les cartes déjà découvertes (`cartesConnues`).
- **Fin** à la clôture du jour `duree_jours` (7). **Classement** (`classement()`) : `points()` = `pointsCartes` + `bonus` + `survie` − `malus` (démasquages et accusations ratées), puis le plus de cartes découvertes, le moins d'accusations ratées, le premier à avoir atteint son total (`seqScore`), l'arrivée. Score de manche = points, cumulé dans l'historique de saison des mini-jeux.

**Équilibrage** : `jeux/outils/quiestce-sim/` (`sim-v2.mjs` avec `CHOIX=1 BROUILLARD_FORT=1` pour cibles et objets, `bareme.mjs` pour le barème, `accelerateurs.mjs` pour l'indice de départ). Le choix de la cible fait du meneur la cible naturelle (rattrapage sans règle dédiée) ; le barème 3/−2 avec survie limitée aux jours joués écarte les scores et pénalise les absents.

### Objets

Un objet tiré au hasard à la **première action du jour** (`debutAction()`, `tirage_objets` équiprobable), plus un à **chaque démasquage** (`objet_demasquage`, note privée et message de l'accusation), gardé jusqu'à `inventaire_max` (3, au-delà rien n'est reçu). **Autant d'objets utilisés par jour que voulu** (`objets_par_jour` : 0 = sans limite ; `etatObjet()` donne la raison d'un objet inutilisable). Seuls les objets de `tirage_objets` sont distribués et affichés dans les Règles.

| Objet                | Famille  | Effet                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🔍 Loupe             | offensif | 4e question au choix aujourd'hui (`pool_loupe`), toujours une seule question. Inutilisable une fois la question posée.                                                                                                                                                                                                                                                                                     |
| 🎯 Double accusation | offensif | Deux accusations aujourd'hui sur la cible actuelle (`doubleCible`), même si une accusation a déjà visé une cible précédente ; la première accusation ratée sur cette cible ne coûte aucun point (`doubleGratuite`).                                                                                                                                                                                        |
| 🎧 Écoute            | offensif | Secret : un indice sur la cible, tiré au hasard parmi ceux que son autre enquêteur connaît et pas soi (source « Écoute », compte dans `bonus_efficacite`). Toujours utilisable : sans rival ou si le rival n'en sait pas plus, l'objet est consommé sans rien apprendre (à chacun de vérifier s'il y a un rival). Le rival n'est pas prévenu ; le Brouillard ne la bloque pas (ce n'est pas une question). |
| 🧨 Désamorçage       | offensif | Coupe la défense active de la cible (Brouillard, sinon Miroir, sinon Bouclier), sinon détruit un objet défensif de sa réserve. La cible est prévenue.                                                                                                                                                                                                                                                      |
| 🌫️ Brouillard        | défensif | Public, jusqu'à la clôture : questions sur le joueur sans réponse (question perdue) et, avec `brouillard_bloque_accusation`, aucune accusation possible.                                                                                                                                                                                                                                                   |
| 🎭 Déguisement       | défensif | **Hors tirage** (retiré de `tirage_objets` : l'effacement des indices frustrait les enquêteurs ; code conservé). Carte échangée contre une carte libre (`cartesLibres()` : ni attribuée ni déjà découverte) ; indices des enquêteurs et renseignements du Miroir sur lui effacés ; annoncé publiquement.                                                                                                   |
| 🪞 Miroir            | défensif | Secret, jusqu'à la clôture : la prochaine question posée sur le joueur lui révèle la même caractéristique de la carte de son enquêteur (`renseignements`, réinjectés si cet enquêteur devient sa cible).                                                                                                                                                                                                   |
| 🛡️ Bouclier          | défensif | Secret, jusqu'à la clôture : le prochain démasquage ne coûte pas `malus_demasque` au joueur (démasquage compté, l'enquêteur marque normalement), puis s'use. Le joueur est prévenu par note privée.                                                                                                                                                                                                        |

### Interface (Qui est-ce ?)

- **Message officiel** (réédité après chaque action, `rafraichirMessage()`) : bilan de la veille (« 📰 Hier » : cartes démasquées, nombre d'accusations ratées, inscrits n'ayant pas joué, `veille.absents` noté par `cloturer()`), faits du jour ; pas de classement en texte (l'image l'affiche). **Tableau des enquêtes en image** (`enquetesUrl()`), **joint au message** (`attachment://` : confiée par URL, le proxy de Discord dépasse parfois son délai et le message s'affiche sans image) : pensé pour mobile (Discord le réduit à ~360 px de large) : 2 colonnes de vignettes horizontales dans l'ordre du classement, peu d'informations en gros (rang, avatar Discord, pseudo tronqué à 11 caractères, points suivis de deux pictos (viseur doré : cibles démasquées ; masque rouge : fois démasqué, expliqués dans les Règles), flèche vers l'avatar de sa cible ou « ? » sans cible), voile de brume et pastille « Brouillard » sous Brouillard ; aucune carte secrète. Pas de tampon « démasqué » du jour (chacun l'est 2 à 3 fois par partie). La grille des cartes n'est plus publique : chacun la voit dans sa fiche d'enquête. Boutons **Jouer**, **Règles**, **Journal**.
- **Avatars** : hash de l'avatar Discord (`body.member.user.avatar`) retenu dans `joueur.avatar` (`"id/hash"`, null sans avatar) à l'inscription et à chaque clic sur **Jouer** (`agir()`, option `avatar`) ; sans avatar ou si le CDN Discord ne répond pas, créature « Clay » (`avatars/`, selon la position).
- **Enquête** (`buildEnqueteView()`, éphémère) : objet reçu, carte secrète, points, défenses actives, enquêteurs et nombre de questions posées sur soi, rival sur la même cible, « Ce que tu sais sur X » (indices et source), et trois menus : question du jour, accusation (25 cartes par menu, masqués sous Brouillard), « 🎒 Utiliser un objet » ; fiche d'enquête en image. Sans cible : bouton « Viser » et menu des autres cibles.
- **Journal** : sa carte secrète en tête (à jour après un Déguisement), puis ce qui concerne le joueur, par jour ; format d'entrées `texteJournal()`. Seulement l'essentiel : démasquages (faits et subis), nouvelles cibles, qui le prend pour cible, Désamorçages, Déguisements, effets d'objets ; ni réponses aux questions, ni accusations ratées, ni indices de départ, ni objets gagnés (la fiche d'enquête les montre déjà). Une action n'y figure qu'une fois (pas de note privée doublée d'une entrée publique).
- **Fin** : classement aux points avec toutes les cartes tenues (`anciennesCartes`, Déguisements compris), **📰 La partie en bref** (`compteRendu()`, chaque phrase omise si rien ne se démarque : déroulé de la course d'après `partie.soirs` (mené de bout en bout, renversement si le vainqueur a été 4e ou pire un soir, sinon jour de prise de tête ; écart final ≤ 2 pts ou départage), changements de meneur (3 ou plus), plus beau coup `partie.coup` (démasquage avec le plus de cartes possibles, 3 ou plus), série la plus chaude (le plus de démasquages sur des jours consécutifs avec au moins un démasquage chacun, 3 ou plus, d'après le journal ; à égalité, la série la plus courte), main la plus chanceuse (`valeurMain()` : objets reçus pondérés par `POIDS_CHANCE`, Brouillard 3, Bouclier, Double accusation, Écoute et Déguisement 2, Miroir, Loupe et Désamorçage 1, d'après le gain de points par utilisation simulé par `sim-v2.mjs` ; 6 ou plus, citée avec ses 3 objets qui pèsent le plus), pile ou face gagnés (2 ou plus), pas de chance (pile ou face perdus, 2 ou plus, sinon accusations ratées, 3 ou plus), proie favorite (démasqué 3 fois ou plus), questions perdues dans le Brouillard (2 ou plus), jamais démasqués (1 à 3 joueurs actifs), jours sans jouer de chacun (d'après `partie.passifs`, remplacement par un bot signalé), joueur le plus épargné (le plus de jours avec au moins un enquêteur passif, absent ou bot remplaçant, 3 ou plus, avec ces enquêteurs) ; un record n'est cité que s'il est détenu par un seul joueur), manches précédentes, illustration de lancement (`illustrationUrl()`).

### Images (Qui est-ce ?)

- `/api/quiestce/enquetes?d=…` (`jeux/server/imageRoutes.js`) : tableau des enquêtes, 2 colonnes (les premiers à gauche). État compressé dans l'URL (`encodeEnquetes()` : deflate + base64url, environ 500 caractères pour 18 joueurs ; au-delà de 2000, pas de repli sur l'URL si la pièce jointe échoue), avatars téléchargés au rendu (`cdn.discordapp.com`, id et hash validés), cache CDN.
- `/api/quiestce/grille?d=…` (`jeux/server/imageRoutes.js`) : grille 6 colonnes (cartes via `cardImage.js`), fiche d'enquête (cartes barrées). État encodé dans l'URL (`encodeGrille()`), cache CDN. Rendu local : `node jeux/outils/quiestce/renderGrille.mjs <sortie.png>`.
- `/api/quiestce/illustration` : `quiestce-launch.webp`, jointe au message (`attachment://`) : confiée par URL, elle disparaissait à la réédition. Asset Blob : `npm run assets:upload-blob -- quiestce`.

### Stockage Redis (`quiestce:*`)

| Clé                                        | Type            | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quiestce:state`                           | STRING          | `{ phase, jour, channelId, messageId, publishedAt, termine, isPublic, noPing, closingAt, openedAt, cloture }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `quiestce:partie`                          | STRING          | `{ demarree, grille, cartes, joueurs, journal, numeroJour, seq, termine, jour, veille }` ; joueur : `{ username, avatar, arrivee, carte, anciennesCartes, cible, enquete: { infos, ordre, sources, posees, eliminees }, demasques, cartesConnues, nbDemasque, pointsCartes, bonus, survie, malus, actifJour, demasqueJour, erreurs, seqScore, objets, renseignements, questionsJour, loupe, accusationsJour, accusationsCible, doubleCible, doubleGratuite, objetJour, objetsJour, objetRecuJour, brouillard, miroir, bouclier, stats: { recus, utilises, pileFaceGagnes, pileFacePerdus, brouillees } }` ; compte-rendu : `soirs` (points de chacun à chaque clôture), `coup` (`{ s, v, n, j }`), `passifs` (à chaque clôture `{ absents, bots }` : joueur passif → sa cible du moment). Réécrite sous verrou. |
| `quiestce:resultat`                        | STRING          | classement final                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `quiestce:lock`                            | STRING          | verrou (10 s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `quiestce:manches` / `quiestce:manche_seq` | HASH / compteur | `{ manche, vainqueur, scoreGagnant, nbJoueurs, ranking, resolvedAt }`, jamais nettoyé sauf `--manches`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### Scripts et cron (Qui est-ce ?)

| Commande                                                                | Effet                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run quiestce:test`                                                 | Salon de test : 1er lancement = inscriptions, 2e = Jour 1 immédiat (clôture forcée), puis un jour par lancement. Inscrit des **PNJ** (6 ou 7, ou plus pour atteindre `effectif_min`) qui ont carte et cible mais ne jouent jamais (`-- --sans-pnj` pour s'en passer). |
| `npm run quiestce:test:dry` / `quiestce:public` / `quiestce:public:dry` | Aperçu / public / aperçu public                                                                                                                                                                                                                                       |
| `npm run quiestce:reset` / `quiestce:reset:manches`                     | **Destructif**                                                                                                                                                                                                                                                        |
| `npm run quiestce:status`                                               | Vue organisateur : une ligne par joueur dans l'ordre du classement (points, carte secrète, cible et cartes encore possibles, actions du jour : √ fait, ✗ accusation ratée), derniers événements                                                                       |

Options de `postQuiEstCe.js` : `--force` (garde-fou anti-double-avancée), `--force-close` (ignore la date de clôture). E2E local : `node --import @clash/commun/testing/registerFakeRedis.js jeux/outils/quiestce/e2eQuiEstCe.mjs [joueurs]`. Cron `.github/workflows/quiestce.yml` : `20 8 * * *`. Variables : `BLOB_READ_WRITE_TOKEN` (police et illustration).


## Meow — trois bandes de chats squattent la maison en 7 jours

Jeu spécial **en équipe et en temps réel** : un Risk simplifié. Trois bandes (🟠 Roux, ⚫ Chats noirs, 🔵 Chartreux) se disputent les 20 coins d'une maison ; chaque joueur reçoit des chats deux fois par jour (8h30 et 20h, mêmes horaires que Blackjack et Gobelet), les **appelle** sur les coins de sa bande et **squatte** les coins voisins (dés du Risk). Chaque coin rapporte 1 point par heure tenue à sa bande, de 8h30 à minuit ; bilan chaque matin à 8h. Les chats disponibles sont limités pour tous : le volume de clics ne décide pas.

| Rôle                                           | Fichier                                                         |
| ---------------------------------------------- | --------------------------------------------------------------- |
| Règles pures (testées par `meowRules.test.js`) | `jeux/services/meowRules.js`                                    |
| Redis                                          | `jeux/services/meow.js`                                         |
| Carte                                          | `jeux/services/meowImage.js`                                    |
| Discord                                        | `jeux/discord/handlers/meow.js`                                 |
| Publication                                    | `jeux/scripts/postMeow.js`                                      |
| Config                                         | `jeux/data/meow/meow.json`                                      |
| Simulateur                                     | `jeux/outils/meow-simulation/simulate.mjs <parties> <scénario>` |

Effectif `effectif_min` (14) à `effectif_max` (22), fenêtre `fenetre_inscription_jours` (2), clôture calée sur le cron (`dateCloture()` : 7h08 UTC).

### Carte (Meow)

- Les joueurs voient des **territoires** ; le code dit **coins** (`COINS`, `partie.coins`).
- **5 pièces de 4 coins** (`PIECES`) : Chambre (Fenêtre, Couette, Armoire, Carton), Grenier (Malle, Chapeaux, Poutre, Lucarne), Salon (Radiateur, Canapé, Tapis, Bibliothèque), Cuisine (Évier, Frigo, Corbeille, Gamelle), Jardin (Arbre, Perron, Potager, Cabane).
- **Voisinage** (`VOISINS`) : tous les coins d'une pièce se touchent ; entre pièces, seulement par les **6 passages** (`PASSAGES`, 🐾) : Carton ↔ Canapé, Armoire ↔ Malle, Évier ↔ Chapeaux, Gamelle ↔ Bibliothèque, Tapis ↔ Perron, Cabane ↔ Lucarne.
- ⚠️ **Carte symétrique** : chaque pièce de départ a deux sorties sur deux coins distincts (une vers le Salon, une vers le Grenier) et aucune bande n'en touche une autre au départ. Une pièce dont toutes les sorties partent d'un seul coin est enfermée dès que ce coin tombe.
- **Départs** (`BANDES`) : Roux en Chambre, Chats noirs au Jardin, Chartreux en Cuisine, `chats_depart` (2) par coin ; Salon et Grenier : `chats_errants` (2) chats errants par coin (`b = -1`), qui ne squattent ni ne reçoivent jamais de chats.
- **Paniers imprenables** (`PANIERS`) : Fenêtre (Roux), Potager (Noirs), Frigo (Chartreux), hors passages. Jamais squattables : une bande n'est jamais éliminée. Seule la bande d'origine peut donc tenir sa pièce de départ entière.

### Règles (Meow)

- **Lancement** (`demarrer()`) : bandes égales tirées au sort parmi les premiers inscrits ; les 1 ou 2 derniers inscrits au-delà d'un multiple de 3 (ordre `arrivee`) vont chacun dans une bande différente. Première distribution immédiate. Chaque joueur (hors PNJ) reçoit en MP sa bande, sa pièce, son panier et la composition des trois bandes (`envoyerBandesEnMp()` ; un MP refusé ne bloque rien).
- **Temps réel paresseux** (`rattraper()`) : aucun cron horaire. Les événements passés (heure de Paris, `evenementsEntre()`) sont rattrapés dans l'ordre au début de chaque action et publication : distributions (`distributions` : 8.5 et 20, soit 8h30 et 20h), bilan (`heure_decompte` = 32 : 8h le lendemain, daté du jour qui s'achève, comme le décompte de 8h de Blackjack et Gobelet), sieste (0 h à `fin_sieste` = 8.5, soit 8h30). Heures de la config fractionnaires (`parisInstant()`), affichées par `formatHeure()` (« 8h30 », « minuit »). Combats abandonnés expirés au même moment.
- **Distribution** (`distribuer()`) : `chats_par_distribution` (3) chats par joueur, réserve plafonnée à `stock_max` (4) ; squats et déplacements remis à zéro. ⚠️ **Recharge équilibrée** : une petite bande reçoit au total autant de chats qu'une grande (chaque joueur cumule `(taille max / taille de sa bande − 1) × chats_par_distribution` dans `frac`, versé chat par chat) ; sans elle, une bande de 4 contre 3/3 gagnait 74 % des parties.
- **Croquettes** : à chaque distribution, une bande qui tient une pièce entière reçoit `croquettes[pièce]` (1) chat, posé sur le coin le plus menacé de la pièce.
- **Appeler** (`appeler()`) : toute la réserve va sur un coin de sa bande, à toute heure (sieste comprise), sauf coin en combat.
- **Déplacer** (`deplacer()`) : 1 chat d'un coin de sa bande (qui en garde au moins 1) vers un coin voisin de sa bande, `deplacements_par_distribution` (1) fois entre deux distributions, à toute heure (`deplacementsPossibles()` : vers le coin le plus menacé d'abord).
- **Sieste** (0 h à 8h30) : aucun squat (de 8h à 8h30, pause comme Blackjack et Gobelet). À 0 h, **1 seul chat** en réserve par joueur s'installe sur le coin le plus menacé de la bande (`siester()`, `j.nuit` affiché le lendemain). `menace()` = plus forte pile adverse voisine moins 1, moins les chats présents (errants exclus). Un absent ne perd jamais ses chats.
- **Squatter** (`lancerSquat()`) : depuis un coin de sa bande d'au moins 2 chats vers un coin voisin d'une autre bande ou errant (jamais un panier) ; 1 chat reste garder, les autres partent. `squats_par_distribution` (1) par joueur entre deux distributions, compté dès le lancement. Les chats d'un coin appartiennent à la bande : tout membre peut les engager.
- **Crêpage de poils** (`jouerManche()`) : l'attaquant lance jusqu'à 3 dés, le défenseur jusqu'à 2 ; plus hauts dés comparés deux à deux, le plus petit perd un chat, **égalité au défenseur**. 1re manche jouée au lancement, puis **Finir la baston** (`jusquauBout()`) ou **Battre en retraite** (`retraite()`, survivants rentrés). Victoire : les survivants occupent le coin pris. Pendant un combat, les deux coins sont verrouillés. Sans clic pendant `delai_combat_minutes` (5) : retraite automatique (le jeton d'un éphémère expire à 15 min).
- **⚔️ Mercenaires** (`envoyerMercenaires()`) : une fois, à la première distribution du jour `mercenaires.jour` (3), la bande dernière aux points (à égalité, le moins de coins) reçoit `mercenaires.par_joueur` (1) chat par joueur sur son coin le plus menacé (`partie.mercenaires`). Annoncé dans le message du jour, le Journal de bande et par MP (une fois, `notifie`). Effet surtout moral.
- **Points au temps de détention** (`accumuler()`, `points_par_heure` = 1, `heures_points` = [8.5, 24]) : chaque coin rapporte 1 point par heure tenue à sa bande, de 8h30 à minuit ; la nuit ne compte pas, donc un bilan à minuit ou à 8h donne le même total. Crédité au prorata (à la minute près) par `rattraper()` avant chaque événement et chaque action, `partie.detentionT` = instant jusqu'où c'est compté ; points exacts en flottant, affichés arrondis (`pointsAffiches()`), classement sur la valeur exacte. ⚠️ Un décompte instantané (ancien barème, encore actif si `points_par_heure` est absent : `points_territoire` par coin tenu à minuit) faisait squatter tout le monde juste avant minuit, sans riposte possible avant 8h : avantage décisif aux joueurs disponibles tard.
- **Bilan du jour** (`decompter()`, 8h le lendemain) : points gagnés dans la journée (`partie.pointsBilan` = points au bilan précédent), coins tenus, ligne « 📊 Décompte du jour N » du Journal.
- **Fin** : après le décompte du jour `duree_jours` (7). Classement des bandes aux points, puis aux coins tenus (`classementBandes()`).
- **🏅 Caïd des coussins** (classement individuel, la victoire reste collective) : `caid.coin` (3) par coin pris + `caid.chat` (1) par chat adverse délogé (`scoreCaid()`). Secret jusqu'au message de fin (ni vue Jouer ni `/mini-jeux`).
- Meow n'est **pas** compté dans l'historique de saison des mini-jeux (jeu d'équipe).

**Équilibrage** (`simulate.mjs`, bots malins/naïfs, profils assidu/régulier/occasionnel/abandon) : chaque bande gagne entre 32 et 36 % de 12 à 20 joueurs (bandes inégales comprises), une bande naïve nettement moins, une bande entièrement assidue pas plus que les autres. Scénarios `actifs` (réserve et fréquence de jeu), `deblocage` (mercenaires) et `deux` (2 distributions par jour, profil `travailleur` qui joue à 8-9 h et 18-23 h). ⚠️ 2 distributions demandent 3 chats et une réserve de 4 : à 2 chats la maison se fige (−20 % de territoires pris), réserve 3 = chats perdus, réserve 5 ou plus = l'absent rattrape tout d'un coup (bande d'occasionnels 40-50 %). 2 squats par distribution : +40 % de territoires pris et défenses deux fois plus minces. Croquettes à 2 : rien de mieux. Scénario `minuit` (une visite par distribution pour tous, seule l'heure change) : avec le décompte de minuit, une bande de couche-tard (visite à 23h) gagne 79 % des parties et une bande qui ne joue jamais à 23h face à des couche-tard 9 % ; au temps de détention 8h-minuit, 49 % et 28 % (matinaux 32 %). Écartés : 3 décomptes (12h, 18h, minuit : 67 %), détention 24h/24 (57 %, la nuit protège le dernier squat), détention 8h-20h (61 %), couvre-feu des squats à 22h (61 %). ⚠️ Les bots doivent trancher leurs égalités au hasard (`bruit: true` dans `BASE`) : trancher par l'ordre des coins biaise les comparaisons de départs. Écartés : 3 dés en défense, plafond de chats par coin, bonus de départ par bande.

### Interface (Meow)

- **Message officiel** (réédité après chaque appel et fin de squat, `rafraichirMessage()`) : intro au J1, **🏆 Classement des bandes** (« 42 pts (8 territoires) »), **💥 Aujourd'hui** (bilan des squats, puis les 5 derniers territoires changés de main et « … et N autres plus tôt »), mercenaires le cas échéant, carte jointe. Boutons **Jouer**, **Ma bande**, **Règles**, **Journal**.
- **Jouer** (`buildJouerView()`, éphémère sans image) : bande, réserve, squats restants, compte à rebours avant la prochaine distribution (avertissement si réserve pleine), sieste, croquettes ; menus « 🐱 Appeler », « 😼 Squatter » (« Carton → Canapé · 4 chats contre 2 chats errants · 79 % de réussite », `pVictoire()` en jouant jusqu'au bout), « 🚚 Déplacer », toujours affichés et grisés quand l'action est impossible (réserve vide, sieste, quota atteint). Pendant un combat : vue Crêpage de poils (dés, chances, 2 boutons). Après un squat : titre « 🎉 Victoire ! », « 😿 Raté » ou « 🏃 Retraite » (`TITRES_ISSUE`).
- **💬 Ma bande** : messagerie signée réservée à la bande (`posterMessage()`, `messagesBande()`). Affiche les `messages_affiches` (15) derniers du jour de jeu (ceux de la veille sont masqués, `messagesBande()`) ; **Écrire** ouvre une fenêtre Discord (`type: 9`, `message_max` 200 caractères, espaces compactés) ; `messages_par_jour` (10) par joueur et par jour de jeu, revérifié à l'envoi ; 30 messages gardés par bande ; ouvrir la vue marque comme lu (`marquerLus()`), libellé « Ma bande (N) » en vert s'il y a du nouveau (`nouveauxMessages()`). Pas de ping.
- **Journal** : en tête, **Ont joué depuis la distribution de 20h** (prochaine à 8h) (`derniereDistribution()`, `actionsDistribution()`, `texteActions()` : chaque membre de sa bande et ses actions du créneau en cours, « appel √ squat √ déplacement √ » ou « pas encore joué » ; par créneau et non par jour car celui de 20h passe minuit : appels et squats d'après le journal, un squat comptant à son lancement `debut`, déplacement d'après `deplacementT`, comme `meow:status`), puis aujourd'hui et hier, ce qui concerne sa bande (territoires pris, perdus, retraites), du plus récent au plus ancien avec l'heure ; croquettes regroupées par jour.
- **Fin** : classement des bandes, **📰 La partie en bref** (`compteRendu()` : déroulé de la course, record de territoires, plus bel exploit `partie.exploit` si moins de 50 % de chances, effet des mercenaires ; chaque phrase omise si la donnée manque), **🐾 Actions cumulées par bande** (`activiteBandes()` : appels, squats lancés et déplacements comptés dans `partie.actions`, écart en % avec la bande la plus active), **😿 Chats perdus au combat** (`chatsPerdus()`, de la bande la plus touchée à la moins touchée), 3 premiers du Caïd (classement complet archivé dans la manche), manches précédentes, illustration.
- **Ping** `@MINI-JEUX` : ouverture des inscriptions, chaque jour à partir du Jour 2, annulation et fin ; au Jour 1, mention des seuls inscrits.

### Images (Meow)

- `/api/meow/carte?d=…` (`jeux/server/imageRoutes.js`) : carte en **JPEG** (`jpeg-js`, qualité 80) ; ⚠️ pas de `sharp` (trop lourd pour le Function Storage Vercel). Rendu sans état (`encodeCarte()` : par coin, bande `r`/`n`/`c`/`e` et nombre de chats sur 2 chiffres). Fond `meow-map.jpg` (1000×667) ; positions des pastilles dans `POSITIONS` (`meowImage.js`), à recalibrer si le fond change. Rendu local : `node jeux/outils/meow/renderCarte.mjs <sortie.jpg>`.
- `/api/meow/illustration` : `meow-launch.webp` (présentation et fin), jointe au message comme la carte.
- ⚠️ Pas de cache des cartes dans Vercel Blob (quota d'opérations avancées ~2 000/mois) : la carte est jointe au message (`attachment://`).
- Assets Blob : `npm run assets:upload-blob -- meow` après modification.

### Stockage Redis (`meow:*`)

| Clé                                | Type            | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meow:state`                       | STRING          | `{ phase, jour, channelId, messageId, publishedAt, termine, isPublic, noPing, closingAt, openedAt, cloture }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `meow:partie`                      | STRING          | `{ demarree, termine, joueurs, coins, combats, messages, points, decomptes, journal, exploit, mercenaires, actions, pertes, jourDebut, debut, curseur, decalage, seqInscription, pnjActifs }` (`messages` : 3 listes de `{ p, t, txt }` ; `actions` : actions cumulées par bande ; `pertes` : chats perdus au combat par bande, attaque et défense, chats errants exclus (`chatsPerdus()`) ; `journal` : 400 entrées au plus ; `curseur` : instant du dernier rattrapage) ; joueur : `{ username, arrivee, bande, stock, frac, squats, deplacements, coinsPris, chatsDeloges, jourActif, nuit, messagesJour: { jour, n }, deplacementT, vuMessages }` ; coin : `{ b, n }` |
| `meow:lock`                        | STRING          | verrou (10 s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `meow:annulation`                  | STRING          | annulation faute d'inscrits déjà publiée (SET NX, 3 jours, voir « Inscriptions ») |
| `meow:manches` / `meow:manche_seq` | HASH / compteur | `{ manche, vainqueur, points, nbJoueurs, bandes, ranking, resolvedAt }`, jamais nettoyé sauf `--manches`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### Scripts et cron (Meow)

| Commande                                    | Effet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run meow:test`                         | Salon de test : 1er lancement = inscriptions, 2e = Jour 1 immédiat (clôture forcée) avec des **PNJ** pour atteindre l'effectif, qui jouent seuls à chaque distribution (`jouerPnj()`, `partie.pnjActifs` : chats sur le coin le plus menacé, sinon le plus garni, squats tant qu'une cible offre ≥ 60 %). Ensuite un jour par lancement : la partie de test suit sa propre horloge (`horloge()` = heure réelle + `partie.decalage`), avancée au lendemain à l'heure du cron (`instantCron("meow", …)`), après le bilan de 8h (`avancerHorloge()`), événements sautés rattrapés. |
| `npm run meow:test:distribution`            | Salon de test : avance seulement jusqu'à la prochaine distribution (8h35 ou 20h05).                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm run meow:test:dry` / `meow:public:dry` | Aperçus console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `npm run meow:status`                       | Résumé organisateur sans Discord : points des bandes et, par bande, chats en jeu (carte et squats en cours, réserves exclues), chats perdus au combat et actions de chaque joueur depuis la dernière distribution, comme le Journal de bande (un √ par appel, squat ou déplacement), puis le podium du Caïd des coussins ; rattrape les événements en mémoire seulement                                                                                                                                                                 |
| `npm run meow:public`                       | Salon public (heure réelle) ; ne republie jamais deux fois le même jour sans `--force`.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `npm run meow:reset` / `meow:reset:manches` | **Destructif** (le second efface aussi l'archive)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Options de `postMeow.js` : `--force`, `--force-close`. E2E local : `node --import @clash/commun/testing/registerFakeRedis.js jeux/outils/meow/e2eMeow.mjs [joueurs]` ; autres outils de diagnostic dans `jeux/outils/meow/`. Cron `.github/workflows/meow.yml` : `8 7 * * *` (8h08 à Paris en hiver, après le bilan de 8 h). Variables : `BLOB_READ_WRITE_TOKEN` (fond, police, illustration).


## Goblin Hunters (identité secrète, camps cachés)

Jeu à identité secrète (Shadow Hunters / Loups-Garous) au rythme quotidien : **Villageois** (majorité, camp `chasseur`) contre **Gobelins infiltrés** (minorité ~2/5), sur **`duree_jours` (7) jours** au plus. Modèle Boss Raid : rien ne s'applique en direct (sauf la Messagerie), tout se résout **une fois à la clôture** dans la fonction pure `computeCloture()`.

- Service : `jeux/services/goblinhunters.js` (tests des fonctions pures dans `goblinhunters.test.js`, jamais des wrappers I/O). Handler : `jeux/discord/handlers/goblinhunters.js`. Image : `jeux/services/goblinhuntersImage.js`.
- Config : `jeux/data/goblinhunters/goblinhunters.json` ; textes : `narratifs.json`.
- Pas de commande slash : publication/clôture uniquement par `jeux/scripts/postGoblinHunters.js`.

### Déroulement

1. **Inscription** (`state.phase === "inscription"`) : ouverture manuelle (boutons ✅ S'inscrire / ✖️ Se désinscrire, ping `@MINI-JEUX`), rappel quotidien avec décompte, fenêtre de `fenetre_inscription_jours` (2). Clôture calée sur le cron (`dateCloture()` : 7h10 UTC). Dès `closingAt` passé, inscriptions et désinscriptions sont refusées (`refuserApresCloture()`) et un clic avant le passage du cron fige le message sur place, ou publie l'annulation avec ping (`cloturerInscriptions()`, voir « Inscriptions »). Les inscrits ayant quitté le serveur sont désinscrits à la clôture. Au passage du cron :
   - moins de `effectif_min` (10) inscrits → partie **annulée** (`termine: true`, ping) ;
   - sinon `launchGame()` : roster figé, camps/rôles attribués, DM de rôle à chacun, inscriptions vidées ; le message du Jour 1 mentionne les inscrits (pas le rôle).
   - `effectif_max` (18) atteint : inscription refusée au-delà (`registerPlayer()` → `full`) et lancement anticipé au prochain cron sans attendre `closingAt`.
2. **Jour de jeu** : chaque vivant choisit un lieu (bouton éphémère) qui détermine son action. Rien n'est publié en cours de journée.
3. **Clôture quotidienne** (`closeDayAndAdvance()`) : résout vote, combat, enquêtes, positions ; envoie les DM ; publie le bilan et le jour suivant (ping `@MINI-JEUX`). Victoire ou fin du dernier jour : embed de fin avec révélation complète, ping `@MINI-JEUX`, `termine: true` (les runs suivants sont des no-op). Garde-fou anti-double-avancée : pas de nouvelle clôture moins de `MIN_HOURS_BETWEEN_CLOSURES` (8 h) après la précédente (`isTooSoonSinceLastClosure()`, contournable par `--force`).

### Lieux

| N°  | Lieu (clé)                       | Action                       | Ciblage                                                                                                                                                       |
| --- | -------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Château (`chateau`)              | vote d'accusation            | libre sur tout vivant (sauf l'immunisé du jour)                                                                                                               |
| 2   | Arène (`camp_entrainement`)      | combat (seul lieu de combat) | joueurs présents à ce lieu sur le **dernier plateau connu** (`joueursAvant`), + joueurs révélés à l'attaquant par sa Clairière de la veille ; sauf l'immunisé |
| 3   | Tour de Guet (`tour_de_guet`)    | enquête (révèle le camp)     | présents sur le dernier plateau connu, hors cibles déjà enquêtées                                                                                             |
| 4   | Taverne (`taverne`)              | protection                   | aucun                                                                                                                                                         |
| 5   | Clairière (`clairiere_mystique`) | vision                       | aucun : 2 vivants tirés au hasard                                                                                                                             |

Les numéros (`numero` dans la config) apparaissent sur l'image, les boutons (`1. Château`) et les règles. Le menu de cible ne propose que des cibles valides ; `computeAttacksFromActions()` / `computeInvestigations()` re-filtrent par défense.

### Règles de choix (handler `handleLieuButton()`)

- **Confirmation anti-missclick** : un clic sur un lieu répond d'abord « Ce choix sera définitif » avec [✅ Confirmer] (`goblinhunters_lieuok:<jour>:<lieu>:<slot>`) / [✖️ Annuler] (`goblinhunters_lieuko`). Rien n'est enregistré ni aucun nom de cible affiché avant confirmation.
- **Action définitive** sur tous les lieux : `isActionLocked(existingAction, slot, lieu)` refuse tout nouveau choix sur un slot déjà rempli. Exception `pending` : Arène et Tour de Guet enregistrent le lieu dès l'ouverture du menu de cible (`{ lieu, cibleId: null, pending: true }`), seul le même lieu peut être rouvert pour choisir la cible. ⚠️ Sans ce verrou, ouvrir le menu révélait gratuitement les noms des présents puis permettait de changer de lieu. Sans cible choisie avant la clôture, le filet de sécurité tire une cible.
- `recordAction()` reste « bête » (écrit ce qu'on lui donne, jamais d'état partiel) : toutes les gardes sont côté handler (et revérifiées dans `handleTargetSelect`).
- **Anti-camping** : `isLieuRepeatAllowed()` interdit le même lieu que la veille à partir du Jour 2 (sinon rester au Château donnerait une immunité totale au combat). Un joueur passif n'est jamais bloqué.
- **Éclaireur** : sa 2ᵉ action (`secondary`) doit viser un lieu **différent** de la 1ʳᵉ (pas 2 votes ni 2 attaques). Le verrou est par slot.
- **Jour 1** : Château et Arène restent cliquables mais sans effet (`LIEUX_SANS_CIBLE_JOUR1`, pas de menu de cible, confirmation dédiée, ligne d'info sur l'embed). Aucune élimination possible le Jour 1.
- ⚠️ Tout nouveau type d'action doit passer par `recordAction()` et le hash `goblinhunters:actions:<jour>`, jamais par un stockage parallèle (le vote est `{ lieu: "chateau", cibleId }`, extrait par `computeVoteTally()` / `extractVote()`).

### Résolution (`computeCloture()`)

Ordre : actions des bots de remplacement → **vote** (l'éliminé est retiré du combat) → **combat** → conversion Zombie → riposte Explosif / Guet-Apens → enquêtes → positions → Clairière → victoire → tirage de l'immunisé du lendemain.

- **Vote** (`resolveVoteElimination()`) : quorum `vote_quorum_min` (2) votes au total, sinon personne ; égalité au sommet → personne (pas de tirage). Voix contre l'immunisé ignorées.
- **Combat** : dégâts fixes (aucun aléa) selon l'attaquant : `degats_base` (1) Villageois, `degats_gobelin` (2) Gobelin, Bûcheron `roles.bucheron.degats` (2). Plusieurs attaques sur une même cible s'additionnent.
- **Plafond anti-snowball** (`resolveCombat()`) : 1 mort au combat par jour au plus ; si plusieurs cibles tombent à 0, seule la plus touchée meurt (égalité → tirage), les autres restent à 1 PV. Donc au plus 2 morts par jour (1 vote + 1 combat).
- **Taverne** (`computeTavernProtection()`) : protège ses occupants seulement si leur nombre est ≤ `taverne_seuil_protection` (3) ; au-delà, personne n'est protégé.
- **Tour de Guet surpeuplée** (`isTourDeGuetOvercrowded()`) : si **strictement plus** de `tour_de_guet_seuil_ratio` (0,5) des vivants y vont, aucune enquête n'aboutit ce jour-là (action consommée), annoncé dans le bilan et les règles.
- **Filet de sécurité** (`fallbackActorsFor()`) : un joueur à l'Arène ou à la Tour sans cible résolue (personne d'éligible, cible éliminée au vote, pas de cible choisie) agit sur un vivant tiré au hasard. À la Tour, le tirage exclut les cibles dont le camp lui est déjà connu (`knownEnqueteTargets()`, `pickRandomTarget(…, extraExcludeIds)`) ; une cible délibérée déjà connue bascule aussi sur le filet.
- ⚠️ `computeIndicesForDay()`, la riposte et le Guet-Apens réutilisent `result.attacks` du **même** tirage que la résolution des PV, jamais recalculé (sinon le carnet d'indices diverge de ce qui s'est passé).
- **Clairière** (`computeClairiereReveals()`) : révèle la position **finale du jour** de 2 vivants au hasard (jamais soi-même, jamais un éliminé du jour), en DM (la réponse éphémère du clic expire avant la clôture). Ces joueurs deviennent ciblables à l'Arène par ce voyant le lendemain, où qu'ils soient (`revealedTargetsForDay()`).
- **Immunité** : chaque clôture tire un survivant (`immuneIdSuivant` → `state.immuneId`, aucun en cas de victoire ni le Jour 1), annoncé publiquement ; le lendemain ses voix reçues ne comptent pas, il est protégé du combat et de la riposte, et exclu des menus du Château et de l'Arène (pas de la Tour).
- **Absents** : vivants sans action `primary` (une action `pending` compte comme jouée) replacés au Château et affichés dans le bilan (« 💤 N'a pas joué »). Après `absences_avant_remplacement` (2) absences consécutives, le joueur est remplacé par un bot de `bots_remplacants` (« Kévina », « Georgette ») : même `discordId`/camp/rôle/PV/position, pseudo « Kévina (bot) », annonce publique. Bot neutre (`computeBotActions()`) : au Château, il rejoint le meneur du vote seulement si majorité claire (meneur unique, quorum atteint sans lui), sinon Clairière le lendemain. Aucun DM aux bots ; l'ancien joueur humain est bloqué. Plus de bot libre → le joueur reste absent.
- **Victoire** (`checkVictory()`) : Gobelins vivants ≥ Villageois vivants (et > 0) → `gobelins_parite` ; plus aucun Gobelin → `chasseurs_gobelins_elimines` ; dernier jour atteint → `chasseurs_survie`.

### Rôles et PV

`assignCampsAndRoles()` : 1 exemplaire de chaque rôle par partie, quel que soit l'effectif.

| Rôle                | Camp       | Effet                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🧭 Éclaireur        | Villageois | 2 actions/jour, sur 2 lieux différents                                                                                                                                                                                                                                                                                                             |
| 🪓 Bûcheron         | Villageois | 1 PV, 2 dégâts                                                                                                                                                                                                                                                                                                                                     |
| 🪤 Guet-Apens       | Villageois | mort au combat → camp de tous ses attaquants du jour révélé publiquement (jamais au vote)                                                                                                                                                                                                                                                          |
| 🎭 Infiltré         | Gobelin    | une enquête sur lui renvoie toujours Villageois                                                                                                                                                                                                                                                                                                    |
| 💣 Gobelin explosif | Gobelin    | à sa mort : `degats_riposte` (1) à un Villageois, jamais mortel (`max(pv - 1, 1)`). Cible : un Villageois qui l'a attaqué (combat) ou un Villageois qui a voté contre lui (vote), hors immunisé                                                                                                                                                    |
| 🧟 Gobelin-zombie   | Gobelin    | une fois par partie : un Villageois achevé au combat par une attaque du Zombie vivant n'est pas tué mais **converti** (`camp: "gobelin"`, `role: null`, `roleOrigine` conservé, PV max d'un Gobelin, `converti: jour`) ; pas de Guet-Apens ni de riposte. Annonce publique « 🧟 … converti », DM au converti et aux Gobelins (`sendConversionDMs`) |

- PV : `pv_base` (2) pour tous (+ `gobelin_pv_bonus`, 0 actuellement), Bûcheron 1.
- `minority_table` (effectif → Gobelins) : 8→3, 9→4, 10→4, 11→5, 12→5, 13→6, 14→6, 15→6, 16→7, 17→7, 18→8. ⚠️ Ne jamais atteindre N/2 : la parité serait acquise dès le Jour 1 (100 % de victoires Gobelins). Les 3 rôles Gobelins doivent tenir à l'effectif plancher.
- Les Gobelins se connaissent (`otherGobelinsLine()` : coéquipiers vivants et ☠️ morts, dans le DM de rôle et le Journal). Le nombre de Gobelins est public (découle de la table) : l'embed affiche « 👺 Gobelins en vie : **N** ». Seul « qui » est secret.
- Les rôles sont décrits par `roleDescription(roleKey, config)`, partagée entre le DM de rôle (`sendRoleDM()`) et les Règles (`buildReglesEmbed()`), qui ne listent que les rôles de la partie en cours (`roleOrigine ?? role`, pour ne pas trahir une conversion).

### DM et vues privées

- **DM d'élimination** (`sendEliminationDM()`, vote et/ou combat) : jour, camp/rôle, cause (nombre de votes, ou combat avec le **camp** des attaquants via `formatAttaquantsCamps()`), effets Guet-Apens/Explosif le concernant. ⚠️ Jamais le nom des votants ni des attaquants (un mort n'a plus d'enjeu à se taire).
- DM d'enquête (`sendInvestigationDM()`) et de Clairière (`sendClairiereDM()`).
- **Journal** (bouton, éphémère, strictement personnel) : camp/rôle, coéquipiers Gobelins, position, PV, choix déjà validé du jour (`readPlayerAction()`), vivants annotés du camp connu (`vivantsLine()` : un Gobelin voit tout, un Villageois ses résultats d'enquête, donc l'Infiltré en 🗡️), et carnet d'indices cumulé (`computeIndicesForDay()`, `goblinhunters:indices`) : `enquete` (camp), `combat` (lieu de l'affrontement, jamais le camp), `reveal` (position courante).
- **Messagerie** (📬, en direct) : les 3 derniers messages anonymes (« Jour N », jamais l'auteur), lisibles par tous ; ✍️ Écrire réservé aux vivants n'ayant pas posté aujourd'hui (Modal, 200 caractères max). ⚠️ Anonymat structurel : le contenu (`goblinhunters:messages`) ne stocke jamais le `discordId` ; le quota vit à part (`goblinhunters:messages_sent:<jour>`) et est revérifié à l'écriture sur le jour relu depuis l'état.
- Bouton 📖 Règles en style vert (`3`), sur les embeds d'inscription et de jour.

### Embeds et images

- **Messages de tension** (`buildJourEmbed()`, `pickFlavor()` déterministe par jour) : `tension_gobelin_dernier` (1 Gobelin vivant), `tension_parite_proche` (Gobelins = Villageois − 1), `tension_double` (les deux), puis `tension_dernier_jour` (dernier jour) ou `tension_derniers_jours` (avant-dernier).
- **Plateau** (`GET /api/goblinhunters/image?jour=`) : `board.jpg` en fond SVG rastérisé par `@resvg/resvg-js`. Pastilles neutres pour les vivants (⚠️ ni initiale ni couleur de camp), éliminés en bande grisée avec la couleur de leur camp révélé (jamais le rôle), pastilles numérotées des lieux (`LIEU_ANCHORS`, `buildLieuBadgesSvg`). Reflète l'état courant ; `jour` sert seulement à invalider le cache Discord. Référencée par URL, jamais en pièce jointe.
- **Inscription** (`/api/goblinhunters/start-image`, `start.webp`) sur les 3 gabarits d'inscription (annonce, rappel, report : le message est PATCHé avec le gabarit rappel à chaque clic). **Fin** (`/api/goblinhunters/end-image`, `end.webp`) dans `buildOutcomeEmbed()`, avec ✅/☠️ et rôle de chaque joueur.
- Routes dans `jeux/server/imageRoutes.js` ; images et police (`fonts/Inter-Bold.ttf`) lues depuis Vercel Blob (`@clash/commun/blobAssets.js`), les sources restant dans `jeux/data/goblinhunters/images/`.
- ⚠️ resvg ignore **silencieusement** un `<image>` WebP ou AVIF embarqué (seuls PNG/JPEG/GIF) : d'où `board.jpg` (`board.webp` archivé, inutilisé). Toujours vérifier un rendu resvg visuellement. ⚠️ Police embarquée obligatoire (`loadSystemFonts: false`) : aucune police système sur Vercel, le texte disparaîtrait sans erreur. Les WebP servis tels quels (start/end) ne sont pas concernés.

### Stockage Redis (`goblinhunters:*`)

| Clé                       | Type   | Contenu                                                                                                                                                                                                                                |
| ------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `state`                   | STRING | `{ phase, jour, channelId, messageId, publishedAt, termine, isPublic, noPing, closingAt?, cloture?, immuneId?, joueurs? }` (roster complet une fois lancé)                                                                                               |
| `inscriptions`            | HASH   | `discordId → { username, registeredAt }`, vidée au lancement                                                                                                                                                                           |
| `actions:<jour>`          | HASH   | `discordId → { primary: { lieu, cibleId, pending? }, secondary? }`, purgée après clôture                                                                                                                                               |
| `action_usernames:<jour>` | HASH   | `discordId → username`, purgée après clôture                                                                                                                                                                                           |
| `historique`              | HASH   | `jour → { eliminationsParVote, deathIdCombat, investigations, voteTally, explosifRetaliation, guetApensReveal, tourDeGuetSurpeuplee, absents, remplacements, conversionId, immuneId, victory, actions, resolvedAt }` (manche en cours) |
| `indices`                 | HASH   | `discordId → JSON[]` carnet d'indices (manche en cours)                                                                                                                                                                                |
| `messages`                | LIST   | 3 derniers messages `{ content, jour }` (`RPUSH` + `LTRIM -3 -1`)                                                                                                                                                                      |
| `messages_sent:<jour>`    | HASH   | `discordId → "1"` (quota)                                                                                                                                                                                                              |
| `manches`                 | HASH   | `manche → { manche, victory, jourFinal, resolvedAt }`, jamais nettoyé                                                                                                                                                                  |
| `manche_seq`              | STRING | compteur `INCR` des manches (jamais en dry-run)                                                                                                                                                                                        |
| `annulation`              | STRING | annulation faute d'inscrits déjà publiée (SET NX, 3 jours, voir « Inscriptions ») |

`resetGoblinHunters()` efface tout sauf `manches`/`manche_seq` (sauf `--manches`).

### Scripts, cron et environnement

| Commande                                       | Effet                                                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm run goblinhunters:test`                   | Étape courante sur `DISCORD_CHANNEL_JEUX_TEST` (sans ping, sans garde-fou 8 h)                                               |
| `npm run goblinhunters:test:dry`               | Aperçu console sans écrire ni poster (en inscription : répartition camps/rôles simulée)                                       |
| `npm run goblinhunters:test:force-close`       | ⚠️ Tests uniquement : ignore `closingAt` et lance dès l'effectif minimum (combinable avec `--dry-run`)                        |
| `npm run goblinhunters:seed-test-pool`         | ⚠️ Tests : inscrit de faux joueurs `test_fake_N` (10 par défaut, nombre en argument du script) ; leurs DM échouent proprement |
| `npm run goblinhunters:scatter-test-pool`      | ⚠️ Tests : répartit les faux joueurs sur les 5 lieux (à relancer chaque jour de test)                                         |
| `npm run goblinhunters:public` / `:public:dry` | Salon public `DISCORD_CHANNEL_JEUX_PUBLIC` (cron)                                                                            |
| `npm run goblinhunters:reset`                  | ⚠️ Destructif : efface la manche en cours, garde `manches`                                                                    |
| `npm run goblinhunters:reset:manches`          | ⚠️ Idem + `manches`/`manche_seq`                                                                                              |
| `npm run goblinhunters:status`                 | État complet. ⚠️ Admin uniquement (spoile camps et rôles)                                                                     |

- `node jeux/scripts/goblinHuntersRecap.js` : compte-rendu admin (votes, attaques contre son camp, enquêtes, absences) à partir de l'historique. ⚠️ Spoile, lecture seule.
- **Production** : seule l'ouverture des inscriptions est manuelle (`workflow_dispatch` de `.github/workflows/goblinhunters.yml` ou `npm run goblinhunters:public`). Le cron `10 7 * * *` (7h10 UTC, `--require-active` : ne fait rien sans partie ouverte) gère rappels, lancement/annulation et clôtures.
- **Test complet** : `seed-test-pool` → `test` (ouvre) → `test:force-close` (lance) → chaque jour `scatter-test-pool` puis clic(s) puis `test` (clôture) → `reset`.
- **Environnement** : aucune variable dédiée (`DISCORD_CHANNEL_JEUX_TEST`/`PUBLIC`, `KV_REST_API_URL`/`TOKEN`, secrets GitHub déjà en place).


## Mario Clash (course communautaire)

Course façon Mario Kart sur un plateau de 49 cases (départ case 0, arrivée `case_arrivee` 48), sur `duree_jours` (7) jours. **Participation libre**, sans inscription : un joueur est créé au premier clic (`ensureJoueur()`, `colorIndex` figé par ordre d'arrivée pour la couleur de son pion, `avatar` Discord `id/hash` mis à jour à chaque clic sur Dé, Boutique ou Sort, `vehicule` choisi une fois pour toutes, voir « Véhicules »).

- Service : `jeux/services/marioclash.js` (tests `marioclash.test.js`) ; handler : `jeux/discord/handlers/marioclash.js` (routé par `jeux/discord/routes/jeuxSpeciaux.js`) ; image : `jeux/services/marioclashImage.js`.
- Config : `jeux/data/marioclash/marioclash.json` ; textes : `narratifs.json` ; images sources dans `jeux/data/marioclash/images/`.
- Script : `jeux/scripts/postMarioClash.js` (`postMarioClash()`).

### Déroulé

1. **Jour de présentation** (aucun état, lancement manuel) : embed d'annonce + Règles, ping `@MINI-JEUX` (`phase: "annonce"`).
2. **Jour 1** au passage suivant (rien à clôturer), ping `@MINI-JEUX`.
3. **Chaque jour** : clôture du jour actif (`closeDayAndAdvance()`), résumé narratif, nouveau message (l'ancien est supprimé), ping `@MINI-JEUX`.
4. **Fin** après le jour `duree_jours` (la course ne s'arrête pas au premier arrivé) : classement final, historique des manches, trophées (`config.trophees`), ping `@MINI-JEUX`, `termine: true`. La manche est archivée (`archiveManche()`) seulement en public et hors dry-run.

Garde-fou anti-double-avancée : 8 h minimum entre deux clôtures (`isTooSoonSinceLastClosure()`, `--force` pour forcer). Une course active sur un autre salon bloque la publication (`wrongChannel`).

### Actions du jour (une de chaque, au choix)

- **🎲 Dé** (résolu **au clic**, `rollDiceForPlayer()`) : le joueur choisit son dé ; l'Or ne s'obtient qu'en lançant le dé.

| Dé                                                      | Avance | Or  |
| ------------------------------------------------------- | ------ | --- |
| 🎲 classique                                            | 1 à 6  | 1   |
| 🐢 prudent                                              | 3      | 1   |
| 💰 épargne                                              | 1 à 2  | 2   |
| 🃏 Farceur (`reserve_sort`, imposé par sort uniquement) | 0 ou 7 | 1   |

- Effets du sort de la veille appliqués à ce dé : Gel (avance 1, Or conservé), Rage (+N), dé imposé.
- **Cases spéciales**, déclenchées uniquement par un arrêt de dé (jamais par objet/sort, pas d'enchaînement, pas de redéclenchement sur place) : Turbo +3 (4, 27), Coffre +2 Or (7, 22, 41), Glace −2 Or (12, 31), Feu −3 (19, 44), Turbo inversé −2 (36).

- **🛍️ Boutique** (achat au clic, `purchaseItem()`, un achat par jour) : achat = utilisation, l'objet s'applique à la clôture. Cible choisie après l'achat pour un objet « adversaire » (cibles vérifiées avant le débit) ; objet acheté sans cible validée → remboursé à la clôture.

| Objet             | Coût | Effet                                                                                                                             |
| ----------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------- |
| 🚀 Accélérateur   | 2    | +4 cases                                                                                                                          |
| 💣 Bombe          | 2    | adversaire au choix −3                                                                                                            |
| ⭐ Étoile         | 4    | immunité du jour : bloque les sorts (même les siens) et **renvoie** les objets adverses (l'attaquant recule de `recul_renvoi`, 3) |
| 🍌 Peau de banane | 5    | échange de place avec un adversaire **devant** soi, à 10 cases au plus (sinon le(s) plus proche(s) devant)                        |
| 🔵 Carapace bleue | 5    | le leader (hors lanceur) −5                                                                                                       |

- **✨ Sort** (`castSpellForPlayer()`, avec confirmation) : toujours sur **soi-même**, effet tiré au clic et annoncé, appliqué à la clôture. Sorts actifs : Recul −2, Gel, Dé Farceur demain, Clone (rejoue le déplacement du dé du jour, sans case spéciale), Rage +2 demain, Avance +3. L'échange aléatoire (id 3, `retire: true`) n'est plus tiré mais reste dans la config.
- **🔋 Concentration** : chaque jour sans sort charge la jauge (max `concentration_max`, 2) ; le prochain sort est tiré sans Gel dès le niveau 1, sans Recul au niveau 2 (`retire_concentration`), puis la jauge retombe à 0.

### Véhicules

Au premier clic sur Dé, Boutique ou Sort, un message éphémère (« Tu n'as pas encore choisi de véhicule… ») affiche la **fiche technique** d'un véhicule (Kart par défaut) : embed avec description fantaisiste, effet réel et image générée (véhicule, nom, statistiques fantaisistes en étoiles). Les boutons des véhicules servent d'**onglets** (`marioclash_vehicule_voir:<jour>:<action>:<véhicule>`, onglet affiché désactivé), seul le bouton vert « Partir en … » valide (`marioclash_vehicule:<jour>:<action>:<véhicule>`, action `de`/`boutique`/`sort`). Choix **définitif pour toute la course** (`choisirVehicule()` refuse un second choix), puis l'action demandée reprend. Config `config.vehicules` : `label`, `emoji` Unicode de repli, `emoji_id` emoji d'application, `effet` (texte des règles et de la fiche), `couleur` (fiche), `fiche` (description fantaisiste), `stats` (`{ nom: étoiles }`, 4 au plus, pour rire, sans effet en jeu) :

| Véhicule            | Effet                                                                 |
| ------------------- | --------------------------------------------------------------------- |
| 🏎️ Kart classique   | aucun                                                                 |
| 🚲 Vélo du Glacier  | dé classique 2 à 6 (`des`) ; jamais Rage ni Avance de 3 (`sorts_retires`) |
| 🚐 Van de Scoobidoo | dé classique 1 à 5 ; Concentration au moins 1 (`concentration_min`, jamais de Gel ; la jauge retombe à 1 après un sort) |
| 🛒 Caddie Liddl     | dé classique 1 à 5 ; +1 Or au dé les jours pairs (`or_jours_pairs`)   |

- Effets appliqués par `deDuJoueur()` (dé lancé, menu des dés, cases atteignables), `sortsDuJoueur()` et `concentrationMin()` (`castSpellForPlayer()`).
- Emoji du véhicule devant le pseudo dans les classements (Journal, fin de course), sur les boutons de choix et dans les Règles ; rien sur le plateau (avatar seul).
- **Fiche** : `GET /api/marioclash/vehicule?id=` (`getFicheVehiculeImage()`, `marioclashImage.js`, 800×480, cache par instance). Images sources `jeux/data/marioclash/vehicules/<id>.png`, servies par Vercel Blob (`npm run assets:upload-blob -- marioclash` après tout ajout ou changement d'image).
- **Emojis** : images `jeux/data/marioclash/vehicules/<id>.png` (512×512, fond transparent, < 256 Ko) uploadées comme emojis d'application `vehicule_<id>` par `npm run marioclash:emojis` (`jeux/scripts/uploadVehiculeEmojis.js`, `DISCORD_APP_ID` + `DISCORD_TOKEN`), qui écrit `emoji_id` dans la config (à committer). Options : `--vehicule <id>`, `--remplacer` (obligatoire pour changer une image) ; `npm run marioclash:emojis:dry` vérifie les images sans appel Discord. Repli sur l'emoji Unicode `emoji` tant que `emoji_id` manque.
- ⚠️ Équilibrage : un véhicule ne doit pas s'écarter de plus de 10 % des chances de victoire du Kart. Simuler toute modification avec `jeux/outils/marioclash-simulation/simulerVehicules.mjs` (lit `config.vehicules`, candidats à tester dans `CANDIDATS`) : `node --import @clash/commun/testing/registerFakeRedis.js jeux/outils/marioclash-simulation/simulerVehicules.mjs [courses] [joueurs]`. Écartés : Diligence blindée (aucun réglage équilibré), 4×4 (aucun effet mesurable).

### Clôture (`computeCloture()`, pure)

Ordre : 1) Étoiles actives → immunisés ; 2) **sorts** (bloqués si immunisé) ; 3) **objets** (Accélérateur, Bombe, Banane), puis **Carapaces bleues** en dernier sur un classement figé une fois (égalité départagée par pseudo) ; 4) remboursement des objets non utilisés. Gel/Rage/dé imposé de la veille sont purgés avant les sorts.

- **Arrivée** (`estArrive()`) : un joueur sur la case 48 ne joue plus, n'est plus ciblable, plus rien ne le déplace ; un objet visant un arrivé est remboursé. Classement : arrivés par `arriveJour` (premier arrivé = vainqueur), puis par position ; ex æquo au même rang.
- ⚠️ Le classement public n'affiche jamais l'objet possédé (les achats restent cachés jusqu'au bilan, pour le bluff autour de l'Étoile).
- Historique : instantané positions/Or par jour pour le récit de fin.

### Images

- Plateau : `GET /api/marioclash/image?jour=` (`mario-clash-board.jpg` + pions sur `CASE_ANCHORS`, calibrées par détection de pixels ; pion = avatar Discord dans un anneau de la couleur du joueur, créature Clay à défaut, pions d'une même case qui se chevauchent). Illustration : `GET /api/marioclash/illustration` (`mario-clash.webp`). Routes dans `jeux/server/imageRoutes.js`, assets et police via Vercel Blob. Mêmes pièges resvg que Goblin Hunters (JPEG obligatoire, police embarquée).

### Redis (`marioclash:*`)

| Clé                      | Type          | Contenu                                                                                                                                                        |
| ------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `state`                  | STRING        | `{ phase: "annonce"\|"jour", jour, channelId, messageId, publishedAt, termine }`                                                                               |
| `joueurs`                | HASH          | `discordId → { username, avatar, vehicule, position, points, objet, dernierAchatJour, colorIndex, concentration, gel, rage, deImpose, arriveJour }`            |
| `actions:<jour>`         | HASH          | `discordId → { dice, diceValue, diceAvance, deId, positionDe, caseSpeciale, item: { target }, spell: { target, sortId, concentration } }`, purgée à la clôture |
| `historique`             | HASH          | `jour → { lignes, immunises, positions, resolvedAt }`                                                                                                          |
| `manches` / `manche_seq` | HASH / STRING | `{ manche, vainqueur, positionFinale, nbJoueurs, resolvedAt }` (compté par 📊 Stats de `/mini-jeux`)                                                           |

### Scripts et cron

| Commande                                    | Effet                                         |
| ------------------------------------------- | --------------------------------------------- |
| `npm run marioclash:test` / `:test:dry`     | Salon de test (sans ping, sans garde-fou 8 h) |
| `npm run marioclash:public` / `:public:dry` | Salon public (cron)                           |
| `npm run marioclash:reset`                  | Efface la course en cours, garde `manches`    |
| `npm run marioclash:reset:manches`          | Idem + `manches`/`manche_seq`                 |
| `npm run marioclash:status`                 | État courant                                  |

Options du script : `--no-ping`, `--require-active`, `--force`. Production : présentation lancée à la main (`workflow_dispatch` de `.github/workflows/marioclash.yml` ou `npm run marioclash:public`), puis cron `12 7 * * *` (7h12 UTC, `--require-active`). Heure affichée (« La partie commence demain à … », « Actions avant … demain ») : `heureCron("marioclash")`. ⚠️ Chaque cron a sa propre minute (voir « Crons GitHub Actions (jeux spéciaux) »). Aucune variable d'environnement dédiée (`DISCORD_CHANNEL_JEUX_TEST`/`PUBLIC`, `KV_REST_API_*`, `DISCORD_TOKEN`, `DISCORD_GUILD_ID`).


## Pont du Troll (jeu de la minorité sur deux ponts)

Jeu spécial de 7 jours (`duree_jours`) : chaque jour, chaque membre traverse le ravin par le **pont de pierre** ou le **pont de cordes**, en secret. Le troll attrape le pont le plus chargé ; les passants de l'autre pont se partagent le butin. Le matin, une question Vrai/Faux rapporte une pièce bonus à emporter au marché. Classement cumulé en pièces, révélé après le Jour 7. Pas de commande slash. Pas d'inscription : tout membre peut jouer à partir de n'importe quel jour.

| Rôle                                             | Fichier                                                                                |
| ------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Règles, Redis                                    | `jeux/services/pont.js`                                                                |
| Image (fond illustré + avatars)                  | `jeux/services/pontImage.js`                                                           |
| Discord (embeds, boutons, `postPont()`)          | `jeux/discord/handlers/pont.js`                                                        |
| Routage des boutons                              | `jeux/discord/routes/jeuxSpeciaux.js`                                                  |
| Publication quotidienne                          | `jeux/scripts/postPont.js`                                                             |
| Config                                           | `jeux/data/pont/pont.json` : `duree_jours` (7), `jours_indice` (2, 4, 6), `calendrier` |
| Questions du matin                               | `jeux/data/pont/vraifaux.json` (voir « Vrai/Faux du matin »)                           |
| Simulation d'équilibrage de la pièce du matin    | `jeux/outils/pont-simulation/simulerBonusMatin.mjs`                                    |
| Avatars des passants (partagé avec Qui est-ce ?) | `jeux/services/avatarsDiscord.js`                                                      |
| Statut, remise à zéro                            | `jeux/scripts/pontStatus.js`, `jeux/scripts/resetPont.js`                              |
| Tests                                            | `jeux/services/pont.test.js`                                                           |
| Images (fonds, annonce)                          | `jeux/data/pont/images/` (Vercel Blob, voir « Image »)                                 |

### Déroulement (Pont du Troll)

- Jour d'annonce, puis Jours 1 à 7 (voir « Lancement : jour d'annonce obligatoire »). Un seul message actif. Chaque jour a **deux phases**, un message chacune (`state.phase`). Horaires calés sur les crons, à heure UTC fixe (`horaires()`) : matin à 8h et ponts à 14h en hiver, 9h et 15h en été, fin des ponts à minuit toute l'année. ⚠️ Tout texte joueur qui donne une heure (Règles, pied du matin, Jour 1, ponts fermés, Indice) la calcule avec `horaires()`, jamais en dur. Ci-dessous, horaires d'hiver :
  - **Matin** (`MATIN`, publié vers 8h) : résultat de la veille, question Vrai/Faux (boutons `[✅ Vrai]` `[❌ Faux]` `[📖 Règles]`), multiplicateurs et événement de l'après-midi en texte ;
  - **Après-midi** (`APRES_MIDI`, valeur `jour`, publié vers 14h, 15h en été) : image du troll endormi (image du matin) et ponts du jour, sans le résultat de la veille (déjà montré le matin). Les ponts ferment à **minuit** (heure de Paris) : de minuit au passage de 8h, plus aucun clic (`jourOuvert()`, « le troll compte les joueurs »).
- `postPont()` fait la transition prête : annonce -> matin du Jour 1 ; matin -> après-midi ; après-midi -> résolution du jour (`resoudreJour()`), puis matin suivant ou, après le Jour 7, la révélation finale (`termine: true`, les runs suivants sont des no-op). Pièces, rumeurs, Indices, réponses du matin, choix et historique remis à zéro au passage au Jour 1 (`resetPartie()`).
- Garde-fou anti-double-avancée `transitionPrete()` : annonce -> Jour 1 au moins 8 h après l'annonce (`isTooSoonSinceLastClosure()`) ; matin -> après-midi à partir de l'heure des ponts (14h, 15h en été), ou dès le jour de jeu suivant si ce passage a manqué (l'après-midi dure alors jusqu'à minuit) ; après-midi -> résolution au jour de jeu suivant (après 8h). Sinon le script ne fait rien (le passage des ponts sur un après-midi déjà publié est normal). Contourné par `--force` et automatiquement hors `--public`.
- ⚠️ **Jamais de ping hors salon public** : `postPont()` ne pingue que si `isPublic` et sans `noPing`, quel que soit l'appelant (en plus de `NO_PING` dans `postPont.js`). Testé dans `pont.test.js`.
- **PNJ du salon de test** : 5 joueurs fictifs (`PNJ` : Josette, Gérard, Ginette, Jean-Mi, Bernadette ; ids `pnj-1` à `pnj-5`, avatars clay `clay-01` à `clay-05`) répondent au Vrai/Faux dès la publication du matin (juste 6 fois sur 10, `jouerPnjMatin()`), traversent au hasard (50/50) dès la publication de l'après-midi (`jouerPnj()`), et, les jours de rumeurs, lancent une rumeur au hasard (vérité, mensonge ou rien). Jamais sur le salon public, même demandés (`pnj && !isPublic`). Pas de passeport ni d'appel Discord pour leur pseudo (`estPnj()`). `--sans-pnj` les désactive.

### Vrai/Faux du matin (Pont du Troll)

- Règle joueur, à garder aussi simple : « Bonne réponse = 🪙 1 pièce bonus à emporter au marché. Si le troll attrape ton pont, elle tombe dans la bourse des joueurs d'en face. » Phase bonus, aucune autre mécanique.
- Une affirmation par jour (`questionDuJour()`), une réponse par joueur, **définitive** (`HSETNX`) et **corrigée tout de suite** en éphémère, comme Trivia : « ✅ Bonne réponse ! Tu gagnes 🪙 1 pièce bonus à emporter au marché. » ou « ❌ Raté, c'était vrai. », suivi de l'explication. Un second clic rappelle la réponse donnée.
- Après le passage à l'après-midi, un clic sur un ancien bouton répond « Le Vrai/Faux du matin est terminé ».
- Porteurs de la pièce (`porteursBonus()`) : bonnes réponses du jour. La pièce est secrète : seul le porteur la voit, dans la confirmation de traversée (« Tu traverses par la pierre avec ta pièce du matin 🪙 »).
- **Pièce gardée** : un porteur qui passe gagne +1 pièce, sans multiplicateur ni Fête du village. **Attrapé** : sa pièce rejoint le butin de l'autre pont (`bonusPerdus`, voir « Butin »). **Pas de traversée** : la pièce est perdue.
- `jeux/data/pont/vraifaux.json` : `{ parties: [[7 × { affirmation, reponse (booléen), explication }]], reserve: [...] }`. Chaque partie compte 7 questions (une par jour), 3 ou 4 VRAI (sinon répondre toujours « Vrai » paie), questions proches réparties dans des parties différentes, FAUX variés (pas seulement des noms inventés). Partie tirée au passage au Jour 1 dans l'ordre du fichier (`choisirPartieVraiFaux()`, curseur `pont:vf_cursor`, jamais remis à zéro), mémorisée dans `state.vfPartie`. `reserve` : questions de remplacement, jamais tirées. Questions vérifiées par sources web (voir Trivia), testé dans `pont.test.js`.
- Simulation (5 000 parties, 15 à 20 joueurs, ponts au hasard, `simulerBonusMatin.mjs`) : vainqueur différent de la règle sans pièce dans 16 % des parties, 1re place ex aequo après départage 5,4 % (9,8 % sans), un expert du Vrai/Faux (95 % de bonnes réponses) gagne 7,2 % des parties (5,9 % sans) ; environ 11,5 pièces par joueur et par partie (7,7 sans). Variante « pièce simplement perdue si attrapé » écartée (plus d'ex aequo, butin inchangé).

### Règles

- **Choix du pont** : un clic sur 🪨 Pont de pierre ou 🪢 Pont de cordes, **définitif**, confirmé en éphémère (« Tu traverses par la pierre »), avec la position du joueur au classement des jours déjà résolus (`maPosition()` : « 📊 Tu es 12e : 6,4 pièces, 3 passages. », absente tant qu'il n'est pas classé). Un second clic rappelle le choix fait et la position, sans rien modifier. Le message public ne montre que le top 5.
- ⚠️ **Vote secret** : aucune répartition n'est visible avant le résultat (ni dans l'embed, ni dans l'URL de l'image, ni dans `/mini-jeux`). Seul le nombre total de passants du jour est public. Sinon chaque joueur choisit le pont le moins chargé et le jour finit à X contre X-1.
- **Le troll attrape le pont qui compte le plus de passants.** Pont vide en face du pont attrapé : personne ne gagne (pas de partage possible).
- **Personne d'attrapé** (égalité, ou Troll repu qui vise un pont vide) : tout le monde passe et gagne le **multiplicateur de son pont** (la formule du butin avec attrapés / passés = 1), doublé par la Fête du village ; compte comme un jour passé pour le départage.
- **Butin** : chaque passant attrapé lâche 1 pièce, plus sa pièce du matin s'il la porte, partagées entre les passants de l'autre pont, multipliées par le multiplicateur de leur pont : `gain = multiplicateur × (attrapés + pièces du matin des attrapés) / passés`. Les attrapés ne perdent rien d'autre (0 pièce ce jour-là). Les porteurs qui passent ajoutent +1 à ce gain.
- La pierre est toujours à gauche et les cordes à droite (décor fixe) : le multiplicateur des cordes est toujours supérieur ou égal à celui de la pierre.

| Jour | Pierre | Cordes | Événement                                               |
| ---- | ------ | ------ | ------------------------------------------------------- |
| 1    | ×1     | ×1     |                                                         |
| 2    | ×1     | ×2     |                                                         |
| 3    | ×1     | ×3     | **Troll repu** : il attrape le pont le **moins** chargé |
| 4    | ×1     | ×1     |                                                         |
| 5    | ×1     | ×2     | **Jour de vérité** : toutes les rumeurs sont vraies     |
| 6    | ×2     | ×3     |                                                         |
| 7    | ×1     | ×3     | **Fête du village** : primes doublées                       |

- **Jour de vérité** (`JOUR_DE_VERITE`, jour 5) : un « Mensonge » annonce le vrai pont (`rumeursAnnoncees(…, { verite: true })`), personne n'est menteur ce jour-là (`menteurs()` renvoie `[]`, le détecteur du Jour 7 affiche « Personne n'a menti »). Le menu n'est pas modifié : qui n'a pas lu l'événement peut encore choisir Mensonge, et l'éphémère lui répond ensuite « mensonge… mais c'est le Jour de vérité, tu annonces ton vrai pont ! ». Les rumeurs deviennent un super-indice imprécis (non-lecteurs, joueurs qui n'annoncent rien). Simulation (20 000 jours, 15 à 20 joueurs) : annonces fiables à 67 % (44 % un jour de rumeurs normal), écart moyen resserré (2,4 joueurs au lieu de 3,2), annoncer son pont devient payant (il fait fuir les joueurs qui consultent).
- Les trois événements sont annoncés dans le message du jour (texte et bandeau de l'image), jamais cachés. Troll repu : la règle du butin est inchangée, les gagnants sont simplement ceux du pont le plus chargé (`gain = multiplicateur × attrapés / passés`, souvent inférieur à 1).
- **🗣️ Rumeurs** : jours impairs seulement (1, 3, 5, 7 ; `jours_rumeurs`, en alternance avec l'Indice), bouton `[🗣️ Rumeurs]` (`pont_rumeurs:<jour>`) cliquable à tout moment de la journée, avant ou après le choix du pont, autant de fois qu'on veut. Éphémère (`vueRumeurs()`) :
  - « 🗣️ Selon les rumeurs du jour » : par pont, les joueurs qui l'annoncent (« 4 joueurs ont pris le pont de pierre : A, B, C et D »). Le pont annoncé se déduit du pont **réellement choisi** (`rumeursAnnoncees()`) : vérité = son pont, mensonge = l'autre ; un joueur sans pont choisi (ou qui n'annonce rien) n'apparaît pas. Une rumeur peut donc être lancée avant de traverser, sans risque d'erreur.
  - « 🤥 Détecteur de fake-news (Jour N) » : menteurs du **jour de rumeurs précédent** (`rumeursPrecedentes()` : J-2, puisque la veille n'a pas de rumeurs ; absent au Jour 1). Menteur = « mensonge » et pont choisi (`menteurs()`).
  - « 📣 Lance une rumeur si tu le souhaites ! » et un menu (`pont_rumeur:<jour>`, édition en place) : Vérité (« J'annonce le pont que je choisis aujourd'hui »), Mensonge (« J'annonce l'autre pont »), Rien (« Je n'annonce rien du tout »). Une rumeur par jour, **définitive** (`HSETNX`) ; ensuite la vue rappelle « Ta rumeur du jour » (et qu'elle apparaîtra dès que le pont sera choisi).
- **🔎 Indice** : jours pairs seulement (2, 4, 6 ; bouton absent les jours impairs), une consultation par jour et par joueur (un nouveau clic réaffiche le même texte, mémorisé), réponse éphémère calculée sur la répartition au moment du clic (`texteIndice()`), de moins en moins précise au fil de l'après-midi (heure de Paris) :
  - les 3 premières heures des ponts, jusqu'à 17 h (18 h en été) : chiffres exacts (« Pierre 9, Cordes 6 ») ;
  - les 3 heures suivantes, jusqu'à 20 h (21 h en été) : fourchette de 5 valeurs contenant l'écart réel, placée au hasard (« La pierre mène de 3 à 7 joueurs », borne basse au moins 1) ;
  - puis jusqu'à minuit : tendance seule (« La pierre semble plus chargée ») ;
  - écart de 2 passants ou moins (sauf pendant les chiffres exacts) : « Coude à coude ». Aucun passant : « Personne n'a encore traversé ».
  - Consulté après avoir choisi son pont, il ne sert à rien : aucune protection, c'est au joueur de s'organiser.

### Barème et classement (Pont du Troll)

- Pièces stockées en **centièmes entiers** (`HINCRBY`, jamais de flottant). Le gain par joueur est en **pièces entières, arrondi à l'entier supérieur** dès `resoudreJour()` (`Math.ceil`, multiple de 100 centièmes) : « 3 × 12 ÷ 16 = 2,25 » rapporte 3 pièces ; un passage réussi rapporte toujours au moins 1 pièce. Choix validé par simulation (5 000 parties, 15 à 20 joueurs) : même vainqueur qu'au dixième dans 98 % des parties, mais 1re place encore ex aequo après départage dans 14 % des parties (7 % au dixième) ; un barème ×10 sans décimale a été écarté (moins lisible).
- Tout passant entre au classement, même à 0 pièce.
- `buildRanking()` : pièces décroissantes, puis **nombre de jours passés** (sans être attrapé) décroissant ; ex aequo au-delà (`rangExAequo()`). Le classement affiché donne les deux critères pour chaque joueur : « 3. Gérard (9 pièces, 3 passages) ».
- Score de manche cumulé dans l'historique de saison des mini-jeux (`miniJeuxHistory.js`, champ `points` de l'archive, en pièces arrondies à l'unité) et compté dans les stats de `/mini-jeux` (`miniJeuxStats.js`).
- `/mini-jeux` : participation du jour (le matin : a répondu au Vrai/Faux ; l'après-midi : a traversé, jamais le pont choisi), nombre de participants de la phase et score de la partie.

### Interface (Pont du Troll)

- **Messages en Components V2** (`versV2()`, flag `IS_COMPONENTS_V2`, conversion partagée avec Robinson dans `jeux/discord/composantsV2.js`) : Discord limite la hauteur d'une image d'embed (~300 px sur ordinateur, une image portrait 600 × 840 y tombe à ~215 px de large) ; une galerie (type 12) l'affiche plus grande, et le format paysage de l'image fait le reste (voir « Image »). Vues écrites comme des embeds, converties à l'envoi : un conteneur à liseré par embed (titre `###`, texte, galerie, pied en `-#`), boutons dans le dernier conteneur. ⚠️ Ni `content` ni `embeds` en V2 : le ping (salon public) est un bloc texte `<@&rôle>` en tête, avec `allowed_mentions`. `state.embeds` et `state.components` servent à republier le message (compteur). 4 000 caractères de texte au plus sur l'ensemble du message.
- **Jour d'annonce** (jour 0) : illustration d'annonce et le seul bouton `[📖 Règles]`.
- Titre `🧌 Pont du Troll (Jour X/7)`. Boutons du matin (`pont_vf:<jour>:vrai`, `pont_vf:<jour>:faux`, `pont_regles`) : `[✅ Vrai]`, `[❌ Faux]`, `[📖 Règles]`, tous gris (style secondaire : l'émoji ❌ disparaît sur un bouton rouge). Boutons de l'après-midi (`pont_pierre:<jour>`, `pont_cordes:<jour>`, `pont_rumeurs:<jour>`, `pont_indice:<jour>`, `pont_regles`) : `[🪨 Pont de pierre]`, `[🪢 Pont de cordes]`, `[🗣️ Rumeurs]` (jours impairs) ou `[🔎 Indice]` (jours pairs), `[📖 Règles]` (5 boutons au maximum par rangée).
- **Matin** : sous l'image, « ### ☀️ Ce matin : vrai ou faux ? », l'affirmation en citation et en titre `###` (comme le Synopsis éclaté), « Bonne réponse = 🪙 1 pièce bonus à emporter au marché. », puis « 🌉 Cet après-midi : 🪨 Pierre ×1 · 🪢 Cordes ×2 » et l'événement éventuel ; pied « Une seule réponse, corrigée tout de suite · Ponts ouverts de 14h à minuit » (15h en été, pas de compteur). Jour 1 : image du matin, « Les ponts ouvrent à 14h » (15h en été). Résultat du jour : « Le troll attrape 3 joueurs sur la pierre (et 1 pièce bonus). » quand des pièces du matin tombent dans le butin ; le gain affiché par joueur est celui du butin, sans la pièce gardée.
- **Un seul bloc et une seule image par message**. Matin, à partir du Jour 2 : titre `🧌 Pont du Troll (Jour N/7)`, **Résultat du Jour N-1** (répartition, gain par passant, classement provisoire des 5 premiers), image du résultat, puis le Vrai/Faux sous l'image (voir « Matin »). Après-midi : titre, image du matin (troll endormi), multiplicateurs en titres `###` (plus grands que le texte) et l'événement éventuel (Indice et Rumeurs ne sont pas annoncés en texte : leur bouton suffit) (la règle du troll n'est pas répétée : elle est dans les Règles) ; Jour 1 : image du matin. Le pied affiche le nombre total de passants, mis à jour à chaque nouveau passant (`majCompteur()` : PATCH du message à partir de `state.embeds`).
- Fin de partie : même bloc unique, résultat du Jour 7 et son image, puis classement complet (20 premiers), vainqueurs et vainqueurs des parties précédentes sous l'image.
- Vocabulaire joueur : « joueur(s) », jamais « passant(s) » (textes et images ; le code garde `passants` pour les listes par pont).
- Pied du message des ponts : « 🚶 N joueurs aujourd'hui · … », compté par `HLEN pont:choix:<jour>` (`compterPassants()`) et mis à jour par `majCompteur()` au plus une fois toutes les 30 s par jour (`reserverMajCompteur()`, comme le Coffre) : un joueur sauté apparaît à la mise à jour suivante ou disparaît avec le message au passage du cron ; les PNJ du salon de test passent outre (`force`).
- Rangs du classement écrits avec le point échappé (voir « Classements »).
- Accords : « 1 pièce », « 2 pièces ».

### Image (Pont du Troll)

- `jeux/services/pontImage.js` : SVG **900 × 600 (paysage 3:2)** rastérisé par `@resvg/resvg-js` (police `readGameFontPaths()`), encodé en JPEG (qualité 85). Routes (`jeux/server/imageRoutes.js`) :
  - `/api/pont/matin?jour=<n>&v=<horodatage>` : multiplicateurs et événement tirés de la config, rien de secret ;
  - `/api/pont/resultat?partie=<partieId>&jour=<n>&v=<horodatage>` : lit l'entrée `pont:historique` du jour, refusée (404) si elle n'existe pas encore ou appartient à une autre partie. Le jour en cours n'a pas d'entrée : aucune répartition ne fuit avant le décompte ;
  - `/api/pont/illustration?v=<version>` : illustration d'annonce servie telle quelle (`ILLUSTRATION_VERSION` à incrémenter après remplacement).
- ⚠️ **Format paysage obligatoire** : Discord plafonne la hauteur d'affichage d'une image (~300 px en embed, ~350 px en galerie V2 sur ordinateur) ; un portrait 600 × 840 n'y dépassait pas ~250 px de large, un 3:2 s'affiche ~520 × 350.
- **Fond** : JPG 900 × 600 lu par `readBlobAsset()` (chemins complets, jamais de constante de dossier), embarqué en base64 :
  - `pont/images/pont-fond.jpg` : troll endormi (image du matin, annonce) ;
  - `pont/images/pont-troll-gauche.jpg` / `pont-troll-droite.jpg` : troll qui attrape la pierre / les cordes (résultat ; fond endormi sur une égalité ou si le pont attrapé est vide) ;
  - `pont/images/pont-start.webp` (800 × 450) : illustration d'annonce et du classement final.
  - Après remplacement : `npm run assets:upload-blob -- pont/images` (dossier déclaré dans `TARGETS` de `scripts/uploadImageAssetsToBlob.js` : un nouveau fichier ou dossier d'un jeu doit y être ajouté, sinon le script n'envoie rien).
- **Matin** : bandeau haut « PONT DU TROLL » et « Jour N/7 », étiquette `Pierre ×1` / `Cordes ×3` à l'entrée de chaque pont, règle ou événement du jour sur les rochers du bas, sur toute la largeur.
- **Résultat** : avatars des passants en deux files décalées sur chaque tablier (trois au-delà de 16 passants), tous affichés, plus petits au loin (perspective), regroupés à l'entrée quand ils sont peu nombreux ; anneau rouge pour les attrapés, or pour les gagnants ; nombre de passants dans l'étiquette ; nombre d'attrapés et gain par passant sur la corniche du bas.
- **Avatars** : `id/hash` de l'avatar Discord mémorisé au clic sur un pont, téléchargé au rendu par `avatarDataUrl()` (`jeux/services/avatarsDiscord.js` : CDN Discord 128 px, délai 4 s, cache mémoire), créature clay (`avatars/clay-XX.png`) si l'avatar manque ou échoue.
- Lisibilité mobile : aucun texte de moins de 36 px sur 900 px de large (l'équivalent de 24 px sur 600 px).
- Axes des tabliers (`AXES`, points (y, x) du proche au lointain) calés sur le décor : à recaler si les fonds changent de cadrage.

### Manches (Pont du Troll)

`archiveManche({ ranking, winners, maxPoints, resolvedAt })` archive chaque partie terminée dans `pont:manches` (numéro via `INCR pont:manche_seq`), **uniquement en publication publique**.

### Stockage Redis (`pont:*`)

| Clé                   | Type   | Contenu                                                                                                                                                                             |
| --------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pont:state`          | STRING | `{ phase: "annonce" \| "matin" \| "jour", jour, partieId, vfPartie, channelId, messageId, publishedAt, termine, embeds }` (`partieId` créé à l'annonce ; `vfPartie` : partie de questions ; `embeds` publiés, pour le compteur de passants) |
| `pont:vf:<jour>`      | HASH   | `discordId → { reponse (booléen), correct, at }` (Vrai/Faux du matin) |
| `pont:vf_cursor`      | STRING | compteur des parties de questions (jamais remis à zéro) |
| `pont:choix:<jour>`   | HASH   | `discordId → { cote: "pierre" \| "cordes", at }`                                                                                                                                    |
| `pont:maj_compteur:<jour>` | STRING | limiteur du PATCH du compteur public (`SET NX EX 30`) |
| `pont:rumeurs:<jour>` | HASH | `discordId → { mode: "verite" \| "mensonge" \| "rien", at }` (jours impairs) |
| `pont:indices:<jour>` | HASH   | `discordId → { at, texte }` de la consultation                                                                                                                                      |
| `pont:points`         | HASH   | `discordId → centièmes de pièce` de la manche                                                                                                                                       |
| `pont:passes`         | HASH   | `discordId → jours passés` (départage)                                                                                                                                              |
| `pont:usernames`      | HASH   | `discordId → pseudo`                                                                                                                                                                |
| `pont:avatars`        | HASH   | `discordId → "id/hash"` (vide sans avatar)                                                                                                                                          |
| `pont:historique`     | HASH   | `jour → { jour, partieId, multiplicateurs, evenement, pierre, cordes, attrape, gagnant, gainBase, gainParCote, bonusPerdus, bonus: [ids des porteurs qui ont traversé], passants: { pierre: [ids], cordes: [ids] }, rumeurs: { verite: [ids], mensonge: [ids] }, resolvedAt }` |
| `pont:manches`        | HASH   | `manche → { manche, ranking: [{ discordId, username, points, centiemes, passes }], winners, maxPoints, resolvedAt }`, jamais nettoyé sauf `--manches`                               |
| `pont:manche_seq`     | STRING | compteur de manches                                                                                                                                                                 |

### Scripts et cron (Pont du Troll)

| Commande                              | Effet                                                                                                                                                           |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run pont:test` / `:test:dry`     | Salon de test (jamais de ping, 5 PNJ) / aperçu console                                                                                                          |
| `npm run pont:public` / `:public:dry` | Salon public (cron)                                                                                                                                             |
| `npm run pont:reset`                  | **Destructif** : partie en cours effacée, `pont:manches` préservé                                                                                               |
| `npm run pont:reset:manches`          | **Destructif** : efface aussi l'archive des manches                                                                                                             |
| `npm run pont:status`                 | État courant : jour et phase, participants du Vrai/Faux (bonnes et mauvaises réponses), multiplicateurs, événement, répartition **secrète** du jour, rumeurs (vérité, mensonge) et Indices consultés, projection du résultat, classement. Sans Discord |

Options du script : `--no-ping`, `--require-active`, `--force`, `--sans-pnj` (salon de test). Cron `.github/workflows/pont.yml` : `14 7 * * *` (8h14 à Paris en hiver : résultat de la veille et Vrai/Faux) et `4 13 * * *` (14h04 : ponts), même commande, le script fait la transition prête (`transitionPrete()`). En été, les deux passages ont lieu une heure plus tard (9h14 et 15h04), et les textes suivent (`horaires()`, « résultat vers … » : `heureCron("pont")`). Ping `@MINI-JEUX` à l'annonce, au message du matin de chaque jour et à la fin de partie (jamais à l'ouverture des ponts). Aucune variable d'environnement dédiée (`DISCORD_CHANNEL_JEUX_TEST`/`PUBLIC`, `KV_REST_API_*`, `DISCORD_TOKEN`).


## Le Coffre (Mastermind quotidien)

Jeu spécial de 7 jours (`duree_jours`) : chaque jour, un nouveau coffre fermé par un code secret de 4 symboles tous différents parmi 6. Chaque joueur a 5 essais et un indice secret, différent pour chacun ; chaque essai répond par le nombre de symboles bien placés et mal placés. Classement cumulé, révélé après le Jour 7. Pas de commande slash. Pas d'inscription : tout membre peut jouer à partir de n'importe quel jour.

| Rôle                                          | Fichier                                                                          |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| Règles, Redis, PNJ                            | `jeux/services/coffre.js`                                                        |
| Images (plateau privé, jour, code révélé)     | `jeux/services/coffreImage.js`                                                   |
| Discord (`postCoffre()`, plateau, Règles)     | `jeux/discord/handlers/coffre.js`                                                |
| Routage des boutons et menus                  | `jeux/discord/routes/jeuxSpeciaux.js`                                            |
| Publication quotidienne, statut, remise à zéro | `jeux/scripts/postCoffre.js`, `jeux/scripts/coffreStatus.js`, `jeux/scripts/resetCoffre.js` |
| Config                                        | `jeux/data/coffre/coffre.json` : `duree_jours` (7), `longueur_code` (4), `essais_par_jour` (5) |
| Simulation d'équilibrage                      | `jeux/outils/coffre-simulation/simuler.mjs`                                      |
| Tests                                         | `jeux/services/coffre.test.js`                                                   |
| Images (fonds, annonce)                       | `jeux/data/coffre/images/` (Vercel Blob, voir « Images »)                        |

### Déroulement (Le Coffre)

- Jour d'annonce, puis Jours 1 à 7 (voir « Lancement : jour d'annonce obligatoire »). Un seul message par jour, publié par le cron vers 8h16 (9h16 en été, `heureOuverture()` = `heureCron("coffre")` : cron à heure UTC fixe, ⚠️ jamais d'heure en dur dans un texte joueur).
- `postCoffre()` : annonce -> Jour 1 (remise à zéro de la partie, `resetPartie()`, code du Jour 1) ; jour N -> résultat du jour N (code révélé, bilan, historique) puis nouveau coffre (code du jour N+1) ou, après le Jour 7, classement final (`termine: true`).
- Garde-fou `transitionPrete()` : annonce -> Jour 1 au moins 8 h après l'annonce (`isTooSoonSinceLastClosure()`) ; jour N -> suite au jour de jeu suivant (`jourDeJeu()`, après 8h). Contourné par `--force` et automatiquement hors `--public`.
- Coffre ouvert aux essais de la publication à **minuit** (heure de Paris, `jourOuvert()`) ; de minuit au passage du cron, plus aucun essai (« Le coffre est fermé depuis minuit »).
- ⚠️ **Jamais de ping hors salon public** : `if (!isPublic) noPing = true` en tête de `postCoffre()` (en plus de `NO_PING` dans `postCoffre.js`), testé dans `coffre.test.js`. Ping à l'annonce, à chaque jour et à la fin de partie.
- **PNJ du salon de test** : 5 joueurs fictifs (`PNJ`, ids `pnj-1` à `pnj-5`) jouent chaque coffre dès sa publication (`jouerPnj()`) : codes au hasard compatibles avec leur indice et leurs réponses précédentes. Jamais sur le salon public, même demandés (`pnj && !isPublic`), jamais de passeport. `--sans-pnj` les désactive.

### Règles (Le Coffre)

- **Symboles** (`SYMBOLES`) : forme ET couleur distinctes (daltoniens), émoji Discord de la même forme et de la même couleur que le dessin du plateau : 🟣 Rond, 🟦 Carré, 🔶 Losange, ⭐ Étoile, 💚 Cœur, 🔺 Triangle.
- **Code du jour** (`tirerCode()`) : 4 symboles tous différents (360 codes possibles). Doubles écartés : 1 296 codes, réponse plus difficile à lire (décompte des mal placés), 60 % d'ouvertures au lieu de 76 % en simulation.
- **Réponse** (`reponse()`) : nombre de bien placés 🟢 et de mal placés 🟡, jamais lesquels (ce n'est pas un Wordle).
- **Essais** (`jouerEssai()`) : 5 par jour et par joueur, 4 symboles différents obligatoires (`essaiValide()`), verrou par joueur (`SET NX`, 10 s) contre le double clic. Coffre ouvert ou 5 essais joués : plus d'essai.
- **Indice secret** (`indiceDuJoueur()`) : tiré de façon reproductible à partir de `partieId:jour:discordId` (même indice à chaque ouverture du plateau, aucun stockage), toujours vrai. Types et poids : absent (« 🟣 n'est pas dans le code », 3), position (« 🔺 est en 3e place », 2), ailleurs (« ⭐ est dans le code, mais pas en 1re place », 3), pas en (« 💚 n'est pas en 2e place », 2, symbole présent ailleurs ou absent). Les joueurs peuvent le partager (ou bluffer) dans le salon, rien n'est publié par le bot.
- **Publication certifiée des indices écartée** (simulation) : publiés au fil de la journée, ils donnaient environ 90 % des victoires aux joueurs tardifs ; publiés le matin avec un bonus fixe, tout le monde publiait et le coffre devenait trivial (99 % d'ouvertures).

### Barème et classement (Le Coffre)

- Coffre ouvert au N-ième essai : `6 - N` points (`pointsOuverture()` : 5, 4, 3, 2, 1), ajoutés dès l'ouverture. Pas de bonus de rapidité : l'heure de jeu ne change rien.
- Tout joueur entre au classement dès son premier essai, même à 0 point. `buildRanking()` : points décroissants, puis **le moins d'essais utilisés** sur la partie (`coffre:essais_total`) ; ex aequo au-delà (`rangExAequo()`).
- Simulation (300 parties, 12 à 20 joueurs, bots de trois niveaux) : 76 % de coffres ouverts, 3,8 essais en moyenne, environ 25 % de 1re place ex aequo aux points seuls (d'où le départage aux essais).
- Score de manche cumulé dans l'historique de saison des mini-jeux (`miniJeuxHistory.js`, champ `points`) et compté dans les stats de `/mini-jeux` (`miniJeuxStats.js`). `/mini-jeux` : « a joué » = au moins un essai du jour, nombre de joueurs du jour, score de la partie.

### Interface (Le Coffre)

- **Message public en Components V2** (`versV2()`, `jeux/discord/composantsV2.js`), un seul bloc et une seule image. Boutons `[🔐 Jouer]` (`coffre_jouer:<jour>`) et `[📖 Règles]` (`coffre_regles`).
  - Annonce : illustration et le seul bouton Règles.
  - Jour 1 : image du jour (les 6 symboles).
  - À partir du Jour 2 : **Résultat du Jour N-1** (code en émojis, coffres ouverts, le plus rapide, top 5 du classement), image du code révélé, puis « Nouveau coffre ! » sous l'image.
  - Fin de partie : résultat du Jour 7, classement complet (20 premiers), vainqueurs et vainqueurs des parties précédentes.
  - Pied : « 🔐 N joueurs · M coffres ouverts · Fermeture à minuit », mis à jour au premier essai d'un joueur et à chaque ouverture (`majCompteur()`) : compteurs lus par `HLEN coffre:parties:<jour>` et `SCARD coffre:ouverts:<jour>` (`compteursJour()`), jamais en relisant les parties ; un PATCH au plus toutes les 30 s par jour (`SET coffre:maj_compteur:<jour> NX EX 30`, `reserverMajCompteur()`). Un événement sauté apparaît à la mise à jour suivante (compteurs relus) ; le cron remplace de toute façon le message. Les PNJ du salon de test (`force`) ignorent le limiteur.
- **Plateau privé** (éphémère, embed) : image du plateau, indice en texte, légende 🟢/🟡, 4 menus (`coffre_place:<jour>:<place>`, un par place, 6 options) et `[🔑 Essayer]` (`coffre_essai:<jour>:<brouillon>`).
  - Le **brouillon** (4 caractères, index du symbole ou `x`) est porté par le `custom_id` du bouton Essayer : un choix dans un menu répond tout de suite (type 7, `majBrouillon()`, pur, sans Redis) ; un symbole choisi quitte son ancienne place. Essayer est désactivé tant que les 4 places n'ont pas 4 symboles différents.
  - Après un essai : ligne de résultat (« ⭐ 💚 🔺 🟣 : 🟢 3 bien placés · 🟡 0 mal placé »), plateau à jour, menus pré-remplis avec le dernier essai. Coffre ouvert : points gagnés et position au classement (`maPosition()` : `HGETALL` de `coffre:points` et `coffre:essais_total`, hashes numériques d'un champ par joueur, lus à l'ouverture et à la réouverture du plateau ; un ZSET coûterait un `ZINCRBY` de plus à chaque essai).
- Vocabulaire joueur : « essai », « coffre ouvert », « bien placés », « mal placés ».

### Images (Le Coffre)

- `jeux/services/coffreImage.js` : SVG **900 × 600 (paysage 3:2)** rastérisé par `@resvg/resvg-js` (police `readGameFontPaths()`), encodé en JPEG (qualité 85). Plateau à gauche, coffre du décor à droite. Lisibilité mobile : aucun texte de moins de 36 px sur 900 px de large. Routes (`jeux/server/imageRoutes.js`) :
  - `/api/coffre/plateau?d=<plateau>` : plateau privé rendu sans état depuis `d` (`encodePlateau()` / `decodePlateau()` : jour, essais **avec leurs réponses déjà calculées par le serveur**, coffre ouvert, points, indice). L'URL ne connaît pas le code : elle ne permet pas de tester un essai. Fond ouvert si le coffre l'est ;
  - `/api/coffre/jour?jour=<n>&v=<horodatage>` : les 6 symboles et la règle, rien de secret ;
  - `/api/coffre/code?partie=<partieId>&jour=<n>&v=<horodatage>` : code d'un jour déjà résolu (`coffre:historique`), 404 avant le résultat ou pour une autre partie ;
  - `/api/coffre/illustration?v=<version>` : illustration d'annonce telle quelle (`ILLUSTRATION_VERSION` à incrémenter après remplacement).
- **Fonds** lus par `readBlobAsset()` : `coffre/images/coffre-fond.jpg` (coffre fermé : plateau en cours, image du jour), `coffre/images/coffre-ouvert.jpg` (même cadrage, coffre ouvert : plateau ouvert, code révélé), `coffre/images/coffre-start.webp` (900 × 507, annonce). Après remplacement : `npm run assets:upload-blob -- coffre/images` (dossier déclaré dans `TARGETS` de `scripts/uploadImageAssetsToBlob.js`).

### Manches (Le Coffre)

`archiveManche({ ranking, winners, maxPoints, resolvedAt })` archive chaque partie terminée dans `coffre:manches` (numéro via `INCR coffre:manche_seq`), **uniquement en publication publique**.

### Stockage Redis (`coffre:*`)

| Clé                             | Type   | Contenu                                                                                                                      |
| ------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `coffre:state`                  | STRING | `{ phase: "annonce" \| "jour", jour, partieId, channelId, messageId, publishedAt, termine, embeds, components }`              |
| `coffre:codes`                  | HASH   | `jour → [4 symboles]` (secret jusqu'au résultat)                                                                             |
| `coffre:parties:<jour>`         | HASH   | `discordId → { essais: [{ symboles, bien, mal, at }], ouvert, points }`                                                       |
| `coffre:verrou:<jour>:<id>`     | STRING | verrou d'essai (10 s)                                                                                                        |
| `coffre:ouverts:<jour>`         | SET    | `discordId` des joueurs ayant ouvert le coffre du jour (`SADD` à l'ouverture, compteur du pied par `SCARD`)                   |
| `coffre:maj_compteur:<jour>`    | STRING | limiteur du PATCH du compteur public (`SET NX EX 30`)                                                                         |
| `coffre:points`                 | HASH   | `discordId → points` de la partie                                                                                            |
| `coffre:essais_total`           | HASH   | `discordId → essais utilisés` (départage)                                                                                    |
| `coffre:usernames`              | HASH   | `discordId → pseudo`                                                                                                         |
| `coffre:historique`             | HASH   | `jour → { jour, partieId, code, joueurs, ouverts, parEssais, meilleur, resolvedAt }`                                          |
| `coffre:manches`                | HASH   | `manche → { manche, ranking: [{ discordId, username, points, essais }], winners, maxPoints, resolvedAt }`, jamais nettoyé sauf `--manches` |
| `coffre:manche_seq`             | STRING | compteur de manches                                                                                                          |

`coffre:parties:*`, `coffre:verrou:*`, `coffre:ouverts:<1…duree_jours>` et les autres clés de partie sont effacés au passage au Jour 1 (`resetPartie()`).

### Scripts et cron (Le Coffre)

| Commande                                  | Effet                                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run coffre:test` / `:test:dry`       | Salon de test (jamais de ping, 5 PNJ) / aperçu console                                         |
| `npm run coffre:public` / `:public:dry`   | Salon public (cron)                                                                            |
| `npm run coffre:reset`                    | **Destructif** : partie en cours effacée, `coffre:manches` préservé                             |
| `npm run coffre:reset:manches`            | **Destructif** : efface aussi l'archive des manches                                            |
| `npm run coffre:status`                   | Jour, code **secret** du jour, joueurs (essais, ouverture, indice), classement. Sans Discord   |

Options du script : `--dry-run`, `--no-ping`, `--require-active`, `--force`, `--sans-pnj` (salon de test). Cron `.github/workflows/coffre.yml` : `16 7 * * *` (8h16 à Paris en hiver, 9h16 en été). Aucune variable d'environnement dédiée (`DISCORD_CHANNEL_JEUX_TEST`/`PUBLIC`, `KV_REST_API_*`, `DISCORD_TOKEN`).


## Pile Poil (calcul du jour, quotidien en continu)

Jeu quotidien **sans fin** : chaque jour, une égalité secrète, la même pour tous, à retrouver en 6 essais, chiffre par chiffre. Ce n'est ni un mini-jeu hebdomadaire ni un jeu spécial : pas de partie de 7 jours ni de classement final de partie, mais un classement du jour et un classement du mois. Pas de commande slash ni d'inscription : tout membre peut jouer chaque jour.

| Rôle                                              | Fichier                                                                                         |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Règles pures (tirage, retour, pavé, points)       | `jeux/services/pilepoilRules.js`                                                                |
| Redis, classements, série, PNJ                    | `jeux/services/pilepoil.js`                                                                     |
| Images (plateau privé, récap du jour)             | `jeux/services/pilepoilImage.js`                                                                |
| Discord (`postPilePoil()`, plateau, modale, Règles) | `jeux/discord/handlers/pilepoil.js`                                                           |
| Routage des boutons et de la modale               | `jeux/discord/routes/jeuxSpeciaux.js`                                                           |
| Publication quotidienne, statut, remise à zéro    | `jeux/scripts/postPilePoil.js`, `jeux/scripts/pilepoilStatus.js`, `jeux/scripts/resetPilePoil.js` |
| Config                                            | `jeux/data/pilepoil/pilepoil.json` : `essais` (6), `top_mois_recap` (5)                         |
| Simulation de difficulté                          | `jeux/outils/pilepoil/simuler.mjs`                                                              |
| Tests                                             | `jeux/services/pilepoilRules.test.js`, `jeux/services/pilepoil.test.js`                         |

### Déroulement (Pile Poil)

- **Un message public par jour**, publié par le cron à 8h18 à Paris en hiver (9h18 en été : cron à heure UTC fixe, ⚠️ jamais d'heure en dur dans un texte joueur, `heurePublication()` = `heureCron("pilepoil")`). Il contient le **récap de la veille** puis ouvre l'**égalité du jour**.
- **Jour de jeu** : d'une publication à la suivante. Les essais restent possibles jusqu'au passage du cron du lendemain, qui clôt le jour (aucune coupure à minuit). Un clic sur un ancien message répond « Cette égalité est terminée » avec un lien vers le message du jour.
- **Lancement** : le premier passage se fait à la main (`workflow_dispatch`) et publie une présentation du jeu avec la première égalité. Le cron passe `--require-active` : sans état en Redis, il ne fait rien (aucun démarrage automatique au déploiement). Une fois lancé, le jeu tourne sans fin ; `npm run pilepoil:pause` arrête les publications sans rien effacer.
- Garde-fou anti-double-publication : un jour publié depuis moins de 8 h n'est pas clos (`isTooSoonSinceLastClosure()`), sauf `--force` (automatique hors `--public`).
- **Salon de test séparé** : contrairement aux jeux spéciaux, le jeu tourne en permanence sur le salon public ; hors `--public`, toutes les clés passent sous le préfixe `pilepoil:test:*`, pour tester sans toucher à la partie publique ni la remettre à zéro.
- **PNJ du salon de test** : 5 joueurs fictifs (`pnj-1` à `pnj-5`) jouent chaque égalité dès sa publication (essais compatibles avec leurs retours précédents). Jamais sur le salon public, jamais de passeport. `--sans-pnj` les désactive.
- **Ping** : aucun ping quotidien (jeu permanent) ; seule la présentation du lancement pingue le rôle `MINI-JEUX`. ⚠️ Verrou habituel : `if (!isPublic) noPing = true` en tête de `postPilePoil()`, en plus de `NO_PING` dans le script, et test qui le vérifie (modèle `pont.test.js`).

### Règles (Pile Poil)

- **Égalité du jour** : 8 caractères, une seule opération, gabarit `__+__=__` ou `__-__=__` (deux nombres de 10 à 99, résultat de 10 à 99). 6 480 égalités possibles (3 240 par signe), tirées au hasard à la publication parmi celles jamais sorties (`pilepoil:sorties`), signe tiré à pile ou face. Jamais de `×` ni de `÷`.
- **Gabarit affiché d'avance** : le signe et le `=` sont visibles dès le départ ; le joueur ne cherche que les **6 chiffres**.
- **Essais** : 6 par jour et par joueur. Un essai = 6 chiffres quelconques, **le total n'a pas besoin d'être juste** (pour ne pas décourager). Saisie tolérante : `47+38=85`, `47 38 85` ou `473885` donnent le même essai ; tout ce qui n'est pas un chiffre est ignoré, il faut exactement 6 chiffres, sinon l'essai est refusé sans être compté. Verrou par joueur (`SET NX`, 10 s) contre le double envoi.
- **Retour chiffre par chiffre** (`retour()`, règle du Wordle, doublons compris) : 🟩 bien placé, 🟨 présent ailleurs, ⬛ absent. Un chiffre présent une seule fois dans la solution ne colore qu'une case de l'essai (les bien placés d'abord).
- **Pavé 0-9** : chaque chiffre prend son meilleur état connu (bien placé > présent > absent > pas encore joué).
- **Victoire** : les 6 chiffres bien placés, dans l'ordre exact. `38+47=85` ne gagne pas si la solution est `47+38=85`.
- Simulation (joueur parfait, 2 000 parties) : 3,2 à 3,4 essais en moyenne, moins de 1 % d'échecs ; deux essais « sondes » couvrant les 10 chiffres garantissent de trouver en 5 essais au plus.

### Barème et classements (Pile Poil)

- **Points du jour** : trouvé au N-ième essai = `7 - N` points (6, 5, 4, 3, 2, 1) ; échec = 0. Jamais de bonus de rapidité ni de départage à l'heure : on peut jouer n'importe quand dans la journée sans être avantagé.
- **Classement du jour** (dans le récap) : regroupé par nombre d'essais (« 3 essais : A, B »), puis les échecs ; ex aequo assumés.
- **Classement du mois** (mois calendaire, heure de Paris, `seasonIdForDate()`) : cumul des points. Départage : le moins de jours joués à points égaux (meilleure moyenne), puis ex aequo (`rangExAequo()`). Le mois retenu est celui du **jour de jeu** (date de publication de l'égalité). Top `top_mois_recap` (5) dans chaque récap.
- **Fin de mois** : le récap publié le 1er du mois ajoute le classement final du mois écoulé (20 premiers, félicitations au(x) vainqueur(s)), une seule fois (marqueur `pilepoil:mois:<seasonId>:final`). Rien de plus à remettre à zéro : le nouveau mois a sa propre clé.
- **Série** : nombre de jours consécutifs où le joueur a trouvé l'égalité, affiché sur son plateau ; elle ne rapporte aucun point. Un jour sans essai ou raté remet la série à 0.
- Tout joueur entre au classement du mois dès son premier essai, même à 0 point. Rangs avec le point échappé (voir « Classements »).

### Interface (Pile Poil)

- **Message public en Components V2** (`versV2()`), un seul bloc et une seule image. Boutons `[🧮 Jouer]` et `[📖 Règles]` (`pilepoil_regles`).
  - Récap de la veille : solution en clair, nombre de joueurs, classement du jour (pseudos en texte, jamais de mention), image des grilles sans chiffres, top 5 du mois.
  - Égalité du jour : « Pile Poil n°N » et gabarit (`__+__=__`).
  - Pied : « 🧮 N joueurs · M ont trouvé », mis à jour au premier essai d'un joueur et à chaque réussite (`majCompteur()`) : compteurs lus par `HLEN pilepoil:parties:<jour>` et `SCARD pilepoil:trouves:<jour>` (`compteursJour()`), jamais en relisant les parties ; un PATCH au plus toutes les 30 s par jour et par espace (`SET pilepoil:maj_compteur:<jour> NX EX 30`). Un événement sauté apparaît à la mise à jour suivante ; la publication du lendemain remplace de toute façon le message. Les PNJ du salon de test (`force`) ignorent le limiteur.
- **Plateau privé** (éphémère) : image du plateau, bouton `[✏️ Proposer]` qui ouvre une **modale** à un champ texte (6 chiffres). L'envoi de la modale répond `type: 6` et édite en place le plateau éphémère. Égalité trouvée : points, série et rang du mois.
- Vocabulaire joueur : « essai », « égalité », « bien placé », « présent ailleurs », « absent ».

### Images (Pile Poil)

- `jeux/services/pilepoilImage.js` : SVG **600 px de large (portrait)**, style sombre à tuiles plates (validé sur maquette), rastérisé par `@resvg/resvg-js` (police `readGameFontPaths()`, Inter embarquée), en PNG. Lisibilité mobile : aucun texte de moins de 24 px sur 600 px de large, vérifié à 360 px.
- **Plateau** : titre « Pile Poil », « Jour N · essai k/6 » ; 6 lignes de 8 cases (signe et `=` sur des cases fixes plus sombres) ; couleurs : vert bien placé, jaune présent ailleurs, gris absent ; pavé 0-9 en dessous.
- Routes (`jeux/server/imageRoutes.js`) :
  - `/api/pilepoil/plateau?d=<plateau>` : rendu sans état depuis `d` (essais **avec leurs retours déjà calculés par le serveur**). L'URL ne contient pas la solution : elle ne permet pas de tester un essai ;
  - `/api/pilepoil/recap?e=<p|t>&jour=<n>&v=<horodatage>` : grilles colorées d'un jour clos **sans chiffres**, lues dans `pilepoil:historique` (12 joueurs au plus, trouvés au moins d'essais d'abord, pseudos tronqués avec `tronquer()`) ; 6 cases par ligne groupées par 2, sans les cases du signe et du `=` ; 404 tant que le jour n'est pas clos.
- `e` (`p` public, `t` test) choisit l'espace de clés ; il figure aussi dans les `custom_id` (`pilepoil_jouer:<e>:<jour>`, `pilepoil_proposer:<e>:<jour>`, `pilepoil_modal:<e>:<jour>`).

### Stockage Redis (`pilepoil:*`)

Hors `--public`, mêmes clés sous `pilepoil:test:*`.

| Clé                                  | Type   | Contenu                                                                                     |
| ------------------------------------ | ------ | ------------------------------------------------------------------------------------------- |
| `pilepoil:state`                     | STRING | `{ jour, seasonId, channelId, messageId, publishedAt, pause, embeds, components }`          |
| `pilepoil:solutions`                 | HASH   | `jour → égalité` (secret jusqu'au récap)                                                    |
| `pilepoil:sorties`                   | SET    | égalités déjà tirées (jamais deux fois la même)                                             |
| `pilepoil:parties:<jour>`            | HASH   | `discordId → { essais: [{ chiffres, retour, at }], trouve, points }`                        |
| `pilepoil:verrou:<jour>:<id>`        | STRING | verrou d'essai (10 s)                                                                       |
| `pilepoil:trouves:<jour>`            | SET    | `discordId` des joueurs ayant trouvé (`SADD` à la réussite, compteur du pied par `SCARD`)   |
| `pilepoil:maj_compteur:<jour>`       | STRING | limiteur du PATCH du compteur public (`SET NX EX 30`)                                       |
| `pilepoil:usernames`                 | HASH   | `discordId → pseudo`                                                                        |
| `pilepoil:series`                    | HASH   | `discordId → { serie, dernierJourTrouve }`                                                  |
| `pilepoil:mois:<seasonId>`           | HASH   | `discordId → points du mois` (`HINCRBY`, 0 dès le premier essai)                           |
| `pilepoil:mois:<seasonId>:jours`     | HASH   | `discordId → jours joués` (départage)                                                       |
| `pilepoil:mois:<seasonId>:final`     | STRING | marqueur du classement final publié                                                         |
| `pilepoil:historique`                | HASH   | `jour → { jour, seasonId, solution, joueurs, trouves, parEssais, rates, grilles, resolvedAt }` (`grilles` : 12 premières grilles sans chiffres, pour l'image du récap) |

Les `pilepoil:parties:<jour>` et `pilepoil:trouves:<jour>` expirent après 40 jours, les verrous après 10 s, le limiteur après 30 s ; le reste est permanent.

### Scripts et cron (Pile Poil)

| Commande                                    | Effet                                                                                     |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run pilepoil:test` / `:test:dry`       | Salon de test, clés `pilepoil:test:*` (jamais de ping, 5 PNJ) / aperçu console            |
| `npm run pilepoil:public` / `:public:dry`   | Salon public (cron)                                                                       |
| `npm run pilepoil:status` (`-- --test`)     | Jour, solution **secrète** du jour, joueurs (essais, retours), classement du mois. Sans Discord |
| `npm run pilepoil:pause`                    | Arrête les publications publiques (`pause: true`, le cron passe son tour), sans rien effacer ; la partie du jour reste jouable ; relance par `workflow_dispatch` |
| `npm run pilepoil:reset`                    | **Destructif** : efface les clés de test `pilepoil:test:*` ; `-- --public` efface aussi le jeu public |

Options du script : `--dry-run`, `--no-ping`, `--require-active`, `--force`, `--sans-pnj` (salon de test). Cron `.github/workflows/pilepoil.yml` : `18 7 * * *` (8h18 à Paris en hiver, 9h18 en été). Aucune variable d'environnement dédiée (`DISCORD_CHANNEL_JEUX_TEST`/`PUBLIC`, `KV_REST_API_*`, `DISCORD_TOKEN`).
