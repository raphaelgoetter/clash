# 🎲 Kévina : Jeux spéciaux sur 7 jours et jeu quotidien

Partie de la documentation des jeux ; architecture, périmètre, routes et conventions communes : [`jeux/CONTRIBUTING.md`](../CONTRIBUTING.md). Source de vérité : à consulter avant de modifier un jeu de ce type, et à mettre à jour dans le même changement.

## Jeux spéciaux : fonctionnement commun

Jeux à avancée quotidienne (un message actif à la fois, publié par `jeux/scripts/post<Jeu>.js`, boutons routés par `jeux/discord/routes/jeuxSpeciaux.js`) : Robinson, Mario Clash, Gobelet, Blackjack, Meow, Goblin Hunters, Pont du Troll, Le Coffre. Un seul jeu spécial actif à la fois sur le salon public, affiché dans `/mini-jeux` (`SPECIAL_GAMES`, `jeux/discord/handlers/minijeux.js`, premier état non terminé sur le salon public).

### Lancement : jour d'annonce obligatoire

- ⚠️ Tout jeu spécial publie d'abord un **jour d'annonce** (ou d'inscription) au lancement manuel ; le Jour 1 n'arrive qu'au passage suivant du cron. Jamais de lancement direct au Jour 1.
- État : `phase: "annonce"` (`"inscription"` pour Goblin Hunters), `jour: null`. `/mini-jeux` affiche alors « Phase de présentation du jeu ». Un état sans `phase` est traité comme un jour normal.
- Modèle : `postMarioClash()` (`jeux/discord/handlers/marioclash.js`).

### Textes communs : annonce, fin de partie, Journal

- Pied de l'annonce : « La partie commence demain à <heure>. », heure de Paris calculée (été/hiver) : `heureCron(<jeu>)` (Robinson, Mario Clash, Pont du Troll, Le Coffre), `debutJournee(<jeu>)` pour Blackjack et Gobelet (début de la première main). Jeux à inscriptions (Meow, Goblin Hunters) : pied « Clôture des inscriptions : … ».
- Titre de fin : « 🏁 <Nom du jeu> : fin de partie » (Robinson, Blackjack, Jeu du Gobelet, Meow, Goblin Hunters, Mario Clash, Pont du Troll, Le Coffre) ; l'issue propre au jeu (Radeau parti, naufrage, bande gagnante…) va dans la description.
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
  - Fonction de publication : `if (!isPublic) noPing = true;` en tête de chaque `post<Jeu>()`, quel que soit l'appelant, et en tête de `publishAndWriteState()` quand une fin de partie (annulation comprise) peut partir d'un clic avec l'état stocké (Meow, Goblin Hunters).
  - Tout nouveau jeu reprend ce verrou et un test qui publie hors public en demandant le ping (`noPing: false`) puis vérifie qu'aucun message n'a de `content` ni d'`allowed_mentions` (modèle : `jeux/services/pont.test.js` ; Blackjack, Gobelet, Meow, Goblin Hunters et Mario Clash : `jeux/discord/handlers/jeuxSpeciauxPing.test.js`, qui vérifie aussi l'annulation au clic de Meow et Goblin Hunters : ping en public, une seule annonce, aucun ping hors public).
  - Les mentions dans un embed ne notifient jamais : seul le `content` du message pingue.
- Ping à l'annonce, à chaque jour de jeu et à la fin de partie (y compris annulation). Au Jour 1 des jeux à inscriptions (Meow, Goblin Hunters), seuls les inscrits sont mentionnés (`buildUserPingFields()`, PNJ exclus), pas le rôle. Rappels de la fenêtre d'inscription : sans ping. Un jeu à deux messages par jour ne pingue qu'au premier (Pont du Troll : le matin).

### Inscriptions (Meow, Goblin Hunters)

- Fenêtre de `fenetre_inscription_jours` (2) jours. `closingAt` = J + 2 à l'heure du cron du jeu (`dateCloture()` de `horairesCrons.js` : Meow 7h08, Goblin Hunters 7h10 UTC), affichée en pied d'embed. ⚠️ `closingAt` ne doit jamais tomber après le passage du cron, sinon le Jour 1 attend 24 h de plus : il est stocké à l'ouverture, donc un changement d'heure de cron ne vaut que pour les inscriptions ouvertes ensuite.
- Pendant la fenêtre, chaque passage du cron republie un rappel (sans ping). Effectif `effectif_max` atteint : lancement anticipé au passage suivant du cron.
- **Clôture à l'heure** (`inscriptionsCloses(state)`) : dès `closingAt` passé, S'inscrire et Se désinscrire sont refusés en éphémère, et le premier clic déclenche `cloturerInscriptions()` :
  - moins de `effectif_min` inscrits → « partie annulée » (dates d'ouverture/clôture, effectif minimum), `termine: true`, publiée comme au passage du cron (`publierAnnulation()`) : message d'inscription supprimé, nouveau message avec ping du rôle (une édition sur place ne notifie pas), état `isPublic`/`noPing` relu pour le double verrou. ⚠️ Une seule annonce même si cron et clic se croisent : verrou `<jeu>:annulation` (SET NX, 3 jours, libéré si la publication échoue, effacé par `<jeu>:reset`) ;
  - sinon → « inscriptions closes », message remplacé sur place, `cloture: true` ; le Jour 1 part au passage du cron.
- Au passage du cron après `closingAt` : annulation (sans prolongation) si effectif minimum non atteint, sinon Jour 1. Les inscrits ayant quitté le serveur (404 sur `GET /guilds/{id}/members/{id}`, `membresPartis()` dans `@clash/commun/discordUsers.js`) sont désinscrits à chaque passage et avant le décompte.
- Effectifs (`jeux/data/<jeu>/<jeu>.json`) : Meow 14-22, Goblin Hunters 10-18.
- Tests : `--force-close` ignore `closingAt` (automatique hors `--public` pour Meow) ; sur le salon de test, Meow complète l'effectif avec des PNJ.

### Classements

- Rangs ex aequo : deux joueurs à égalité partagent le même rang (« 1, 2, 2, 4 ») via `rangExAequo()` (`@clash/commun/classement.js`) ; les récaps utilisent `findTiedRank()`.
- ⚠️ Rang écrit avec le point échappé (`` `${rang}\\. ${nom}` ``, rendu « 1. ») : une ligne « 1. … » est une liste markdown que Discord renumérote (1, 2, 3…), ce qui efface les ex aequo. Appliqué aux classements du Pont du Troll, du Coffre, du Pokédex, de Blackjack, Gobelet, Blackjack Duel et Gobelet Duel, de Mario Clash (rang hors podium), de Meow (actions cumulées par bande), des résultats du Boss et des récapitulatifs de fin de saison des mini-jeux. Départages propres à un jeu : voir sa section.


## Crons GitHub Actions (jeux spéciaux)

Chaque jeu à avancée quotidienne a son propre workflow `.github/workflows/<jeu>.yml`. ⚠️ Règle : jeux spéciaux, Pokédex et Boss de **7h02 à 7h20 UTC**, une minute paire **distincte** chacun (après 7h00 UTC, donc après le décompte de 8h à Paris en hiver, condition des jeux dont le jour bascule à 8 h ; Meow avant sa distribution de 8h30 en hiver). Mini-jeux hebdomadaires de 18h02 à 18h12 UTC (voir leurs workflows `jeux-*.yml`). Horaires déclarés dans `jeux/services/horairesCrons.js` (`CRONS`), vérifiés par `horairesCrons.test.js`. Heure de Paris : +1 h en hiver, +2 h en été.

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
| Pokédex               | `pokedex.yml`       | `18 7 * * *` (jeu quotidien jusqu'à la victoire : voir « Pokédex »)            |
| Boss de fin de saison | `boss.yml`          | `20 7 * * *` (tous les jours, sans `--require-active` : voir « Boss de fin de saison ») |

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
- 🃏 **Jouer** (2 cartes, `dealHand()`, `stand` automatique sur 21), 👆 **Piocher** (répétable), 🛑 **Stop**, 💰 **Doubler** (seulement sur les 2 cartes de départ, `canDouble()` : une seule carte de plus, puis la main s'arrête, `double: true`). Actions pures dans `applyHandAction()`. Au-delà de 21 : `bust`, main perdue, même si le Croupier dépasse aussi.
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

### Interface (Blackjack)

- Titre `🃏 Blackjack (Jour X/7)`. Carte visible du Croupier en texte rang+couleur (`K♠️`) : ⚠️ ne pas utiliser les glyphes Unicode de cartes (U+1F0A0-1F0DF), minuscules sur Discord.
- **Vue de main en emojis de cartes** (éphémère, jeu spécial et duel ; emojis, config et upload : [`duels.md`](duels.md#cartes-du-blackjack-duel)) : cartes du joueur seules dans `content` (taille géante), puis l'embed : « 🎩 Croupier : » carte visible et dos (main entière seulement sur son Blackjack, déjà connu du joueur ; ⚠️ rien d'autre ne doit fuiter), « 🃏 Ta main : **N** » (« (mise doublée) »), message de statut (`buildHandMessage()`). Mêmes emojis pour la carte visible du Croupier du message du jour (titre H2), la ligne du Croupier du bilan et les mains du Journal (`formatCartes()`, texte « K♣️ » en repli).
- **Image de la main**, repli tant que les 53 emojis ne sont pas uploadés : `jeux/services/blackjackImage.js`, route `/api/blackjack/main?d=` (`encodeMain()`, rendu sans état, format portrait 600 px pour le mobile). Tapis vert, cartes classiques dessinées en SVG : Croupier en haut (jeu spécial et duel), absent en 1v1, joueur en bas, score en pastille, palette du Gobelet (bleu en cours, vert victoire, gris égalité, rouge défaite ou dépassement ; un Blackjack garde le vert avec un contour doré et une étoile ; Croupier gris, étoile sur un Blackjack, rouge s'il dépasse), puce « ×2 » sur une main doublée, légende « Jour N » / « Manche N/M ». Les cartes se chevauchent dès qu'elles ne tiennent plus côte à côte. ⚠️ Tant que la main du Croupier n'est pas dévoilée, l'URL ne contient que sa carte visible : cette carte, un dos et une pastille « ? ». Le texte de l'embed ne garde que le message de statut.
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

- Titre `🎲 Jeu du Gobelet (Jour X/7)`. Vue de main : les 5 dés ivoire en emojis d'application (`jeux/services/desGobelet.js`, mêmes emojis que le Gobelet Duel, config et upload : [`duels.md`](duels.md#dés-du-gobelet)) seuls dans `content` (taille géante), puis l'embed (statut, combinaisons déjà réalisées) ; mêmes emojis dans le Journal (`formatDice()`). Repli tant que les 6 emojis ne sont pas uploadés : keycaps en titre H1 dans l'embed (`# 3️⃣ 5️⃣ 6️⃣ 2️⃣ 4️⃣`). ⚠️ Jamais les glyphes U+2680-2685, minuscules sur Discord. Boutons de dés inchangés (🔒/🎲 et valeur).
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
- **Plateau** (`GET /api/goblinhunters/image?jour=`) : `board.jpg` en fond SVG rastérisé par `@resvg/resvg-js`. Pastilles neutres pour les vivants (⚠️ ni initiale ni couleur de camp), éliminés en bande grisée avec la couleur de leur camp révélé (jamais le rôle), pastilles numérotées des lieux (`LIEU_ANCHORS`, `buildLieuBadgesSvg`). Reflète l'état courant ; `jour` sert seulement à invalider le cache Discord (et renomme la pièce jointe, voir « Images des messages en pièces jointes » dans `jeux/CONTRIBUTING.md`).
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

- Plateau : `GET /api/marioclash/image?jour=&v=` (JPEG, cache CDN d'un jour : image figée pour la journée et URL propre à chaque publication ; `mario-clash-board.jpg` + pions sur `CASE_ANCHORS`, calibrées par détection de pixels ; pion = avatar Discord dans un anneau de la couleur du joueur, créature Clay à défaut, pions d'une même case qui se chevauchent). Illustration : `GET /api/marioclash/illustration` (`mario-clash.webp`). Routes dans `jeux/server/imageRoutes.js`, assets et police via Vercel Blob. Mêmes pièges resvg que Goblin Hunters (JPEG obligatoire, police embarquée).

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
| Avatars des passants                             | `jeux/services/avatarsDiscord.js`                                                      |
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
- Score de manche (champ `points` de l'archive, en pièces arrondies à l'unité) compté dans les stats de `/mini-jeux` (`miniJeuxStats.js`).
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
- Score de manche (champ `points`) compté dans les stats de `/mini-jeux` (`miniJeuxStats.js`). `/mini-jeux` : « a joué » = au moins un essai du jour, nombre de joueurs du jour, score de la partie.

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

- `jeux/services/coffreImage.js` : SVG **900 × 600 (paysage 3:2)** rastérisé par `@resvg/resvg-js` en **600 px de large** (police `readGameFontPaths()`), encodé en JPEG (qualité 85) : le CPU du rendu et de l'encodage suit le nombre de pixels, ne pas revenir à 900. Plateau à gauche, coffre du décor à droite. Lisibilité mobile : aucun texte de moins de 36 px sur 900 px de large. Routes (`jeux/server/imageRoutes.js`) :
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


## Pokédex (jeu quotidien de collection)

Jeu quotidien de collection : chaque joueur attrape, transforme et échange des Pokémon pour réunir les 150 de la 1re génération. Le premier qui complète son Pokédex reçoit Mew (n°151, unique) et gagne : **la partie s'arrête**. Ce n'est ni un mini-jeu hebdomadaire ni un jeu spécial de 7 jours. Pas d'inscription : tout membre peut jouer. Commande publique `/pokemon` (vitrine du joueur).

| Rôle                                              | Fichier                                                                                             |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Règles pures (captures, série, Transformer, marché, bilan, moments forts, classement, encodages) | `jeux/services/pokedexRules.js` |
| Catalogue, Redis, actions, victoire, PNJ          | `jeux/services/pokedex.js`                                                                          |
| Images (cartes, Poké Balls, collection)                       | `jeux/services/pokedexImage.js`                                                                     |
| Discord (`postPokedex()`, panneau privé, marché, victoire, `/pokemon`, Règles) | `jeux/discord/handlers/pokedex.js`                                     |
| Routage des boutons, du menu et de `/pokemon`     | `jeux/discord/routes/jeuxSpeciaux.js`                                                               |
| Publication quotidienne, statut, remise à zéro    | `jeux/scripts/postPokedex.js`, `jeux/scripts/pokedexStatus.js`, `jeux/scripts/resetPokedex.js`      |
| Catalogue et config                               | `jeux/data/pokedex/pokedex.json` : `config` et `pokemons` (`{ id, nom, rarete }`)                   |
| Génération du catalogue et des images             | `jeux/outils/pokedex/genererCatalogue.mjs` (`npm run pokedex:catalogue`, `-- --images`)             |
| Tests                                             | `jeux/services/pokedexRules.test.js`, `jeux/services/pokedex.test.js`                               |

### Déroulement (Pokédex)

- **Un message public par jour**, publié par le cron à 8h18 à Paris en hiver (9h18 en été : cron à heure UTC fixe, ⚠️ jamais d'heure en dur dans un texte joueur, `heurePublication()` = `heureCron("pokedex")`). Il contient le **récap de la veille**, le **top 5** et le **marché du jour** (image). Le message de la veille est supprimé.
- **Jour de jeu** : d'une publication à la suivante (numéro `jour` de l'état, incrémenté à chaque publication ; une pause ne compte pas comme jour manqué).
- **Lancement** : le premier passage se fait à la main (`workflow_dispatch`) et publie une présentation avec le premier marché. Le cron passe `--require-active` : sans état en Redis, il ne fait rien. `npm run pokedex:pause` arrête les publications sans rien effacer.
- **Fin de partie** : à la victoire, l'état reçoit `termine` (gagnant, jour), les boutons du message du jour sont retirés et une annonce publique (sans ping) donne le gagnant, le classement final (10 premiers) et l'image de sa collection. Le cron ne publie plus rien (`reason: "termine"`) ; une nouvelle partie demande `npm run pokedex:reset -- --public` puis un lancement manuel.
- Garde-fou anti-double-publication : un jour publié depuis moins de 8 h n'est pas clos (`isTooSoonSinceLastClosure()`), sauf `--force` (automatique hors `--public`).
- **Quotas de `/pokemon`** : `vitrine` 1 fois par joueur et par jour, `classement` et `skins` 1 fois par jour pour tout le serveur, sauf dans le salon de test (voir « Quotas des commandes » dans le `CONTRIBUTING.md` racine).
- **Salon de test séparé** : hors `--public`, toutes les clés passent sous `pokedex:test:*`. `/pokemon` lancée dans le salon de test (`DISCORD_CHANNEL_JEUX_TEST`) lit l'espace de test.
- **PNJ du salon de test** : 5 joueurs fictifs (`pnj-1` à `pnj-5`) jouent à chaque publication (capture, Chance, cadeau de Noël les jours du cadeau, cadeaux de skin, Transformer tant qu'ils gardent un double par rareté, échange du Pokémon le plus rare possible, bonus du tirage au sort pour le PNJ élu ; à partir du jour `echanges.premier`, la première offre des Échanges, y compris avec les joueurs du salon de test). Jamais sur le salon public. `--sans-pnj` les désactive.
- **Ping** : seule la présentation du lancement pingue le rôle `MINI-JEUX`. ⚠️ Toute édition du message (compteur, fin de partie) repasse `state.roleId` à `versV2()` : une édition sans la mention l'efface, et la notification avec. ⚠️ Verrou habituel : `if (!isPublic) noPing = true` en tête de `postPokedex()`, en plus de `NO_PING` dans le script, et test qui le vérifie.

### Règles (Pokédex)

- **Catalogue** : 150 Pokémon à collectionner (n°1 à 150) et Mew (n°151, rareté `special`, jamais capturable). Raretés : **65 communs** (formes de base et Pokémon seuls ordinaires), **50 peu communs** (stade 2), **30 rares** (stade 3, Pokémon seuls emblématiques comme Ronflex ou Lokhlass, évolutions d'Évoli, Léviator, fossiles évolués), **5 légendaires** (Artikodin, Électhor, Sulfura, Dracolosse, Mewtwo). Listes fixées dans `genererCatalogue.mjs`.
- **Capturer** : une fois par jour, `captures_base` (3) Pokémon, plus le bonus de série (`bonus_serie_max` 2) : 3 le premier jour, 4 le lendemain, 5 dès le 3e jour d'affilée. Chaque jour de jeu manqué retire 1 au bonus (`bonusDuJour()`). Rareté tirée selon les poids du jour (`poidsDuJour()` : `poids` 70/22/7/1 %, affichés dans les Règles, sauf jour légendaire), puis Pokémon uniforme dans la rareté. Avec 65 communs et 5 légendaires, un légendaire précis tombe moins souvent qu'un commun précis (0,2 % contre 1,1 % par capture).
- **Bonus collectif** (`bonus_collectif`, `bonusCollectif()`) : selon les collectionneurs de la veille (joueurs ayant capturé, `SCARD pokedex:joueurs:<jour>`), tous les joueurs ont des captures en plus : +1 à partir de 20, +2 à partir de 30 (plus haut palier atteint). Calculé à la publication et figé dans `state.collectif` pour toute la journée. Il s'ajoute aux captures sans entrer dans la série (`capturer(…, collectif)` : le bonus de série stocké l'exclut). But : motiver un maximum de joueurs chaque jour. Simulation (assiduité variée) : sans effet sous ~18 joueurs par jour, fin vers J43 au lieu de J48 à ~21 joueurs par jour, J37 au lieu de J47 à ~36 par jour.
- **Début de partie** (`debut_riche`, `bonusDebut()`) : captures en plus pour tous aux premiers jours de la manche, **+20, +15, +10, +10, +5, +5 de J1 à J6** (index = jour - 1). Comme le bonus collectif : hors série, cumulé avec lui (`capturesEnPlus(state)`), compté dans `[🎯 Capturer (N)]`. Calé sur les jours de la manche, pas sur les débuts du joueur : qui commence plus tard n'a aucun rattrapage. **Figé au lancement** : la liste de la config est recopiée dans `state.debut` à la première publication, puis lue dans l'état ; une manche lancée sans (dont celle de décembre 2026) n'en a jamais, même après un changement de la config. Simulation (100 parties, assiduité des 26 vrais joueurs, sans cadeau de Noël) : gagnant vers J28 à J34 au lieu de J38 à J45, meneur à environ 88 Pokémon à J7 (40 sans).
- **Palier de série** (`palier_serie.tous_les` : 10, `estPalierSerie()`, `recompenseSerie()`) : la capture qui porte la série (`sr`) à 10, 20, 30… jours d'affilée donne en plus **un Pokémon qui manque**, tiré comme la Chance (`tirerManquant()` aux poids du jour, donc 5 % de légendaire un Jour légendaire) ; rien si rien ne manque. Tirage de skin comme à la Chance. Une série cassée repart de 1 : un nouveau palier de 10 redonne un Pokémon. Absent des Règles : une surprise le jour où elle tombe. Simulation (200 parties, assiduité des 26 vrais joueurs) : gagnant avancé d'environ 0,6 jour, écart des premiers inchangé, ~19 joueurs sur 26 servis, le gagnant n'en reçoit qu'environ 2 (partie finie vers J29) ; les paliers d'un joueur assidu depuis le jour 1 tombent sur les Jours légendaires (10, 20).
- **Tirage au sort** (`tirerElu()`, `state.tirage`) : à chaque publication à partir du jour 2, un joueur est tiré au hasard parmi ceux qui ont capturé la veille (`pokedex:joueurs:<jour clos>`), **vrai aléatoire** : un joueur peut être tiré plusieurs fois, un autre jamais. Aucun tirage au lancement ni sans joueur la veille. Le message du jour l'annonce (« 🎲 **Tirage au sort** : aujourd'hui **Pseudo** gagne un Pokémon bonus ! », `ligneTirage()`, pseudo en texte, jamais de mention). L'élu reçoit son Pokémon bonus **dès qu'il ouvre son panneau** (`[🎒 Jouer]`, `handleJouer()`, `actionTirage()`), sans bouton : un Pokémon parmi les 150, tiré comme une capture aux poids du jour (`recompenseTirage()`, un double est possible), avec tirage de skin comme à la Chance. Valable **le jour même seulement** (`tb` du joueur = jour du bonus reçu) : non réclamé avant la publication suivante, il est perdu. Indépendant du palier de série (cumulables). Rien de plus au récap du lendemain (un légendaire ou un skin y figure comme toute obtention).
- **Chance** : une fois par jour, le joueur choisit une Poké Ball parmi autant que `chanceSurDuJour()` (3, ou 2 un Jour de Chance). Une chance sur `chanceSurDuJour()` (`chance_sur` 3, ou `jour_chance.chance_sur` 2) d'obtenir un Pokémon qui lui manque, quelle que soit la balle choisie : rareté tirée selon les poids du jour (`poidsDuJour()`) parmi les raretés où il lui manque au moins un Pokémon, puis Pokémon manquant uniforme dans la rareté (`tenterChance()`, `tirerManquant()`). Indépendante de la capture. Essais et gains comptés (`ce`, `cg` du joueur), montrés dans `/pokemon`.
- **Transformer** (sans limite par jour) : `transformer_cout` (3) doubles d'une même rareté donnent 1 Pokémon de la rareté au-dessus, **en priorité un qui manque** (sinon un double). Seulement commun → peu commun et peu commun → rare : les légendaires ne s'obtiennent que par capture, Chance ou marché.
- **Jour légendaire** (`jour_legendaire`, `estJourLegendaire()`) : tous les `tous_les` (10) jours de partie (jours 10, 20, 30…), le poids du légendaire passe de 1 à `legendaire` (5) %, pris sur les communs (66/22/7/5), pour la capture et la Chance. Le marché garde les poids normaux. Simulation (joueurs assidus) : partie raccourcie d'un jour environ (gagnant sur 20 joueurs vers le jour 45 au lieu de 46), un quart des légendaires attrapés ces jours-là (10 % sans la règle), 2,1 légendaires au jour 30 au lieu de 1,5.
- **Jour de Chance** (`jour_chance`, `estJourChance()`) : jour `premier` (5) puis tous les `tous_les` (10) jours (5, 15, 25…), la Chance passe à une sur `chance_sur` (2), avec 2 Poké Balls affichées.
- **Rare garanti** (`rare_garanti`, `estJourRareGaranti()`) : jour `premier` (8) puis tous les `tous_les` (20) jours (8, 28, 48…), la première capture du jour est tirée parmi les rares (uniforme, peut être un double), les autres normalement. Le nombre de captures ne change pas.
- **Chance 100 %** (`chance_garantie.jours`, `estJourChanceGarantie()`) : jours 13, 23 et 33 seulement, la Chance donne à coup sûr un Pokémon qui manque (`chanceSurDuJour()` = 1, une seule Poké Ball affichée).
- **Skins augmentés** (`skins_augmentes`, `estJourSkinsAugmentes()`, `configSkinsDuJour()`) : jours 17, 27 et 37 seulement, les taux de skins sont multipliés par `multiplicateur` (5 : Shiny 1,5 %, Doré 0,25 %) pour la capture et la Chance.
- **Cadeau de Noël** (`cadeau_noel`, `estJourCadeau()`, `ouvrirCadeau()`) : **événement exceptionnel de la manche de décembre 2026, qui ne revient dans aucune autre manche**. Il est défini par des dates du calendrier (`dates` : 25 et 26 décembre 2026), jamais par un numéro de jour : un jour de partie porte la date de sa publication à Paris (`dateDuJour()` de `state.publishedAt`). Ces jours-là, chaque joueur ouvre **une seule fois** (champ `cn` : date d'ouverture) un cadeau de `manquants` (25) Pokémon qui lui manquent, tous différents, tirés au hasard parmi **tous** ses manquants (sans les poids de rareté : rares et légendaires sortent en proportion de ce qui manque). Moins de 25 manquants : tous offerts, d'où une victoire possible. Aucun tirage de skin. Le 25 décembre 2026 est aussi le Jour légendaire du jour 20 : seule exception à la règle d'un événement par jour. Simulation (collections réelles au jour 6, 26 joueurs) : gagnant vers J30 à J34 au lieu de J38 à J45, le meneur passe d'environ 99 à 131 Pokémon ; ouvrable aussi le 26 sans changer la durée. ⚠️ Ne pas reprendre ces dates pour une autre manche.
- Les cinq événements (légendaire, Chance, Rare garanti, Chance 100 %, Skins augmentés) ne tombent jamais le même jour, et les deux derniers ont lieu 3 fois entre les jours 1 et 40 (vérifié par test). Un nouveau jour dans une liste `jours` doit éviter les cycles des trois premiers (5, 8, 10, 15, 20, 25, 28, 30, 35, 40). Absents des Règles : annoncés seulement dans le message du jour (la veille et le jour même) et dans le panneau. Simulation (400 parties, ~20 joueurs par jour) : Jour de Chance et Rare garanti avancent le gagnant d'un demi-jour environ (J44,3 au lieu de J44,9), 14 % des gains de la Chance tombent les Jours de Chance, 6,9 rares au jour 20 au lieu de 6,1.
- **Marché** : `marche_taille` (6) Pokémon par jour (2 lignes de 3 cartes), les mêmes pour tous, au moins un par rareté. **Un échange par jour** : un double de même rareté contre un Pokémon du marché qui manque au joueur.
- **Échanges** (`echanges.premier` : jour 15, `echangesActifs()`) : à partir de ce jour, le Marché devient **Échanges** et propose aussi les doubles des autres joueurs (`offresEchange()`). Le joueur prend un Pokémon qui lui manque, qu'un autre joueur a en double, et lui cède un de ses doubles de même rareté **qui manque à l'autre** (`doublePour()` : celui qu'il a en plus d'exemplaires) : l'échange est toujours gagnant pour les deux, d'où **aucun consentement** demandé à l'autre. Légendaires compris. **Un échange fait et un échange subi par jour** au plus (`m` et `r` du joueur) ; jamais le dernier exemplaire de l'autre. Offres : d'abord les Pokémon des joueurs (du plus rare au plus commun, un seul joueur par Pokémon : celui qui en a le plus d'exemplaires), puis le marché du bot jusqu'à `marche_taille` offres ; au plus 25 (limite d'un menu Discord). Simulation (400 parties, ~19 joueurs par jour) : Échanges sans marché du bot = moins d'échanges possibles que le marché seul en fin de partie (27 % des joueurs du jour ont un échange possible après J35, contre 40 %), car il faut aussi que l'autre manque d'un de tes doubles ; avec le marché en complément, 44 % et gagnant vers J42 au lieu de J43,6. Transformer reste la 2e source de nouveaux Pokémon (20 % contre 22 %). Au jour 15, un joueur assidu n'a qu'environ 1,4 double (13 s'il ne transforme jamais), surtout des communs : l'offre des joueurs grossit ensuite.
- **Skins** (`config.skins`, `tirerSkins()`) : décoratifs, avec un cadeau de Pokémon à l'obtention (voir Cadeau de skin). Chaque Pokémon capturé ou gagné à la Chance tire un skin : **👑 Doré** (`dore`, 0,05 %) ou **🌈 Shiny** (`shiny`, 0,3 %, artwork officiel Shiny et reflet arc-en-ciel), un tirage par carte (taux ×5 un jour Skins augmentés). Rien au marché ni à Transformer. Le skin s'attache au **Pokémon de la collection**, jamais à un exemplaire : Transformer et le marché ne le prennent jamais. Un double peut sortir avec un skin. Un skin par Pokémon : le plus rare l'emporte (Shiny → Doré), jamais de recul. Aucun effet direct sur le classement ni la victoire ; perdus avec la collection. Joueur assidu (~200 tirages par partie) : ~45 % d'avoir au moins un Shiny, ~10 % un Doré. Taux affichés dans les Règles (`lignesReglesSkins()`). Le Doré n'existe pas dans les jeux : c'est une finition de carte (comme les cartes dorées du JCC), dessinée en SVG.
- **Cadeau de skin** (`cadeau_skin` : `{ shiny: 5, dore: 15 }`, `noterCadeauxSkin()`, `ouvrirCadeauSkin()`) : chaque skin gagné (capture, palier de série, Chance, tirage au sort ; un Shiny devenu Doré compte comme un Doré) met de côté un cadeau de **5 Pokémon (Shiny) ou 15 (Doré)**, noté par `agir()` dans le champ `ks` du joueur, sans limite de durée dans la manche. Le joueur l'ouvre au panneau (bouton `[🌈 Cadeau Shiny]` / `[👑 Cadeau Doré]`, un cadeau par clic, le plus ancien d'abord). Cartes tirées parmi les 150 **aux poids du jour comme une capture** (doubles possibles), **sans tirage de skin** (pas d'enchaînement de cadeaux). Affiché comme une capture : « 👑 **Cadeau Doré : 15 Pokémon ! 98/150 (+4)** », nouveaux, doubles, image de `cartesCapture()`. Peut finir la partie. Simulation (400 parties projetées depuis les 25 collections réelles au jour 12, tirage au sort compris) : environ 10 à 15 cadeaux par partie (65 à 95 cartes, un quart de nouveaux), victoire avancée de 0,7 jour avec le cadeau de Noël (J29,3 au lieu de J30,0) et de 1,1 jour sans (J37,5 au lieu de J38,6), favoris inchangés.
- **Galerie des skins** (`pokedex:galerie`, `noterGalerie()`) : **permanente, cumulée d'une manche à l'autre** (jamais effacée par `resetPokedex()`). Le **premier** joueur à obtenir un skin (un Pokémon dans une finition : Pikachu Shiny et Pikachu Doré sont deux skins) y garde son nom pour toujours (`HSETNX`, un seul détenteur même en cas d'actions simultanées) ; les suivants n'y entrent pas. Inscrite par `agir()` après l'écriture du joueur, pour chaque skin gagné (capture, palier de série, Chance). **Aucune annonce** (ni réponse privée ni récap : le récap liste déjà les nouveaux skins, rien de plus pour ne pas l'allonger). Mew n'y entre jamais (aucun skin). Lecture : `/pokemon skins`. Skins obtenus avant la galerie : `npm run pokedex:galerie -- --reprendre` inscrit ceux des collections actives (sans date d'obtention, `at: null` ; un skin détenu par plusieurs joueurs va au premier lu, signalé comme conflit).
- **Double** donné (Transformer, marché) : toujours celui du Pokémon le plus en exemplaires (plus petit numéro à égalité) : les doubles d'une rareté se valent, le joueur ne choisit pas.
- **Série** (`sr`, `sm`, `serieActuelle()`) : jours de capture d'affilée, mis à jour par `capturer()` ; cassée (0) sans capture ni aujourd'hui ni hier, record conservé. Affichée dans le panneau et `/pokemon` : « 🔥 Série : 5 jours », suivie de « (record : 12 jours) » si le record la dépasse ; ligne absente sans aucune série. Distincte du bonus de série (plafonné à 2) : elle ne change pas les captures, seulement le palier de série. Joueur d'avant le suivi (`sr` absent) : reconstituée à la lecture (`readJoueur()`) depuis `pokedex:joueurs:<jour>`, écrite à sa prochaine action.
- **Titre de dresseur** (`TITRES`, `titreDresseur()`, aucun stockage) : selon le nombre de Pokémon, 🌱 Dresseur en herbe (0+), 🧭 Explorateur (50+), 🎓 Expert (100+), 👑 Maître Dresseur (140+) ; 🏆 Champion pour celui qui a reçu Mew. Dans le titre du panneau, dans `/pokemon` et (emoji seul) dans le top 5.
- **Inactivité** : la clé du joueur expire après `inactivite_jours` (10) sans action ; la collection est perdue. À son retour, le joueur repart de zéro (message « Ta collection a été perdue… »).
- **Victoire** : la collection atteint 150/150 ; Mew est ajouté et la victoire réservée par `SET NX` (un seul gagnant même en cas d'actions simultanées).
- Simulation (100 joueurs, 3 à 5 captures selon la série, Chance comprise) : fin de partie vers 44 jours si tous jouent chaque jour, vers 46 jours pour une population d'assiduité variée (sans la Chance : 54 et 60 jours) ; à la fin, il manque surtout des légendaires aux poursuivants.

### Messages (Pokédex)

- **Règles** (`buildReglesEmbed()`) : volontairement courtes. Objectif et victoire, Capturer, poids des raretés, Chance, Transformer, Marché (le passage aux Échanges en une phrase), taux des skins, leur cadeau et galerie (`/pokemon skins`), inactivité, `/pokemon vitrine` (et son option `favori`) et `/pokemon classement`. Bonus collectif, paliers de série, tirage au sort, détail des Échanges et événements du jour n'y figurent pas.
- **Message public en Components V2** (`versV2()`), un bloc et une image. Boutons `[🎒 Jouer]` (`pokedex_jouer:<e>`) et `[📖 Règles]` (`pokedex_regles`).
  - Récap d'hier (pseudos en texte, jamais de mention), lu dans `pokedex:evenements:<jour>` : bonus collectif acquis en tête (« 🤝 23 collectionneurs : +1 capture pour tous aujourd'hui ! », `ligneCollectif()`, absent sans bonus), nouveaux skins, Dorés d'abord (« 🎨 Nouveaux skins : Pseudo (Mewtwo 👑), Pseudo (Pikachu 🌈) »), nouveaux légendaires (« Pseudo (Mewtwo) »), collections rare et légendaire complètes (« 🔵 Collection rare complète : Pseudo », `RARETES_RECAP`), joueurs passés à 50, 100 et 140/150 (🎉, 💯, 🔥), joueurs à qui il ne manque plus qu'un Pokémon, échanges entre joueurs (« 🤝 Échanges : Sacha ⇄ Ondine », événement `echange` de celui qui a choisi). Les moments forts de celui qui subit un échange (légendaire, palier…) entrent aussi au récap.
  - « 🏆 Classement général » : top 5 cumulé des joueurs actifs à la publication (avant les captures du jour) : « 1\. 👑 Pseudo ⭐ Mewtwo : 141/150 (🟡 3) » (emoji du titre de dresseur, favori s'il y en a un), tri par Pokémon possédés puis légendaires, ex aequo sur les deux.
  - Tirage au sort du jour (`ligneTirage()`), après le classement, à partir du jour 2.
  - Événements (`lignesEvenements()`, liste `evenements()`) : le jour même, titre « ### ✨ Événement du jour ! » puis une ligne par événement avant le marché (« 🟡 **Jour légendaire** : 5 % de légendaires au lieu de 1 % ! », « 🍀 **Jour de Chance** : le bouton Chance passe à 1 chance sur 2 au lieu de 1 sur 3 ! », « 🔵 **Rare garanti** : un Pokémon rare garanti dans ta capture ! », « 💯 **Chance 100 %** : le bouton Chance donne à coup sûr un Pokémon qui te manque ! », « 🌈 **Skins augmentés** : skins 5 fois plus fréquents (Shiny 1,5 %, Doré 0,25 %) ! ») ; la veille, « 🍀 Demain : Jour de Chance (…) ! » après le marché.
  - Début de partie (`lignesDebut()`) : « ### 🎉 Début de partie : +20 captures pour tous aujourd'hui ! » avant les événements du jour (« (dernier jour) » à J6), « 🎉 Demain : +15 captures pour tous ! » après le marché.
  - Cadeau de Noël (`lignesCadeau()`) : la veille, « 🎁 Demain : Cadeau de Noël (25 Pokémon qui te manquent, offerts à chaque collectionneur) ! » après le marché ; le 25, « ### 🎁 Joyeux Noël ! » puis « Ton cadeau t'attend : 25 Pokémon qui te manquent ! Ouvre-le dans ton Pokédex (bouton 🎒 Jouer), aujourd'hui ou demain. » ; le 26, « ### 🎁 Dernier jour pour ton cadeau de Noël ! » et un rappel ; en tête, avant les événements du jour.
  - Bascule des Échanges (`lignesBasculeEchanges()`) : la veille, « 🤝 Demain : le Marché s'ouvre aux doubles des autres joueurs ! » après le marché ; le jour même, « ### 🤝 Nouveau : les Échanges ! » et une ligne d'explication avant le marché.
  - Marché du jour : noms avec la pastille de rareté, image des 6 cartes (toujours le marché du bot, même pendant les Échanges).
  - Pied (`footerJour()`) : « 🎒 17/20 collectionneurs aujourd'hui (+1 capture demain à 20). Reset journalier vers 8h20 » (heure du cron arrondie aux 10 minutes, `heureReset()`, 9h20 l'été ; suffixe présent dans toutes les variantes) (`SCARD pokedex:joueurs:<jour>` face au prochain palier collectif), puis « 🎒 23/30 collectionneurs aujourd'hui (+1 capture demain, +2 à 30) » et « 🎒 31 collectionneurs aujourd'hui (+2 captures demain) » au-delà du dernier palier ; « et X légendaires attrapés » après « collectionneurs » si des légendaires nouveaux ont été obtenus ce jour (capture, Chance ou marché : événements `legendaire` de `pokedex:evenements:<jour>`, `legendairesDuJour()`), mis à jour sans attendre après chaque capture, Chance ou échange (`majCompteur(…, { limiter: false })` : une fois par jour et par joueur chacune). Les rattrapages (Jouer/Retour, `/pokemon`) font un PATCH au plus toutes les 30 s par jour (`SET pokedex:maj_compteur:<jour> NX EX 30`). ⚠️ Une capture soumise à ce limiteur serait sautée juste après le rattrapage de l'ouverture du panneau : pied en retard d'un joueur en permanence. Le texte affiché est noté (`pokedex:compteur_affiche:<jour>`) : un compteur déjà juste n'est pas réédité et ne consomme pas le limiteur.
- **Réponses en Components V2** (`enV2()`) : panneau, marché, collection, Règles et `/pokemon`, pour une image affichée en grand (une image d'embed est limitée à ~300 px de haut).
- **Panneau privé** (éphémère, édité en place par chaque action, réponse `type: 6`) : titre « 📕 Mon Pokédex : 88/150 · 🧭 Explorateur » (titre de dresseur), possédés par rareté (« ⚪ 50/65 · 🟢 25/50 · 🔵 10/30 · 🟡 3/5 »), doubles par rareté, à partir de 10 Pokémon manquants leur liste par rareté (« ⏳ Il ne te manque plus que : Ramoloss, Mimitoss (communs), Dracaufeu (rare). », `ligneManquants()`, `MANQUANTS_LISTES`), les événements du jour (« 🟡 Jour légendaire : 5 % de légendaires au lieu de 1 % aujourd'hui ! », « 🍀 Jour de Chance : 1 chance sur 2 aujourd'hui ! » tant que la Chance n'est pas tentée, « 🔵 Rare garanti : un Pokémon rare garanti dans ta capture du jour ! » tant que la capture n'est pas faite, « 💯 Chance 100 % : ta Chance du jour te donne à coup sûr un Pokémon qui te manque ! » tant que la Chance n'est pas tentée, « 🌈 Skins augmentés : skins 5 fois plus fréquents aujourd'hui ! » tant que la capture ou la Chance reste à faire), « 🎁 Cadeau de Noël : 25 Pokémon qui te manquent t'attendent ! » tant que le cadeau n'est pas ouvert, « 👑 Cadeau Doré : 15 Pokémon t'attendent ! » par cadeau de skin pas encore ouvert, « 🎉 Début de partie : +20 captures aujourd'hui ! » tant que la capture n'est pas faite, « 🤝 Bonus collectif : +1 capture aujourd'hui ! » si le bonus est acquis, captures de demain une fois celles du jour faites (série plus le bonus collectif déjà acquis par les collectionneurs du jour et le début de partie de demain). `[🎯 Capturer (N)]` compte le bonus collectif. Boutons sur deux lignes : `[🎁 Cadeau]` en tête les jours du cadeau de Noël tant qu'il n'est pas ouvert (`pokedex_cadeau:<e>`, absent ensuite), `[🎯 Capturer (N)]` (N captures du jour, « Capturé » grisé ensuite), `[❓ Chance]` (grisé une fois tentée), `[🛒 Marché]` (grisé une fois l'échange fait ou sans échange possible ; `[🤝 Échanges]` à partir du jour `echanges.premier`, grisé une fois l'échange fait seulement : les offres des joueurs ne sont lues qu'à l'ouverture), `[🖼️ Collection]`, puis `[🌈 Cadeau Shiny]` ou `[👑 Cadeau Doré]` tant qu'un cadeau de skin attend (`pokedex_skin:<e>`, le plus ancien), `[♻️ 3 ⚪ → 1 🟢]`, `[♻️ 3 🟢 → 1 🔵]` (grisés sans 3 doubles).
- **Échanges subis** en tête du panneau à la visite suivante (« 🤝 Sacha a échangé ton double de Ptitard contre 🟢 Mélofée (nouveau !) », champ `e` du joueur, 5 au plus), effacés par Jouer une fois affichés (`effacerEchangesVus()`, sous verrou, sans toucher à l'expiration).
- **Résultat d'une action** en tête du panneau, avec l'image des cartes obtenues (une carte qui vient de gagner un skin le porte) : capture (« 🎯 5 captures : 88/150 (+3) », nouveaux, doubles, puis au palier de série « 🔥 Série de 10 jours : tu reçois Dracaufeu, qui te manquait ! » (`ligneRecompenseSerie()`, carte ajoutée à l'image) ; au-delà de `MAX_CARTES` (9) cartes, en début de partie, l'image garde les cartes à skin, puis les nouveaux, puis les plus rares, `cartesCapture()`), Transformer, échange, cadeau de Noël (« 🎁 Cadeau de Noël : 25 Pokémon ! 124/150 (+25) », puis une ligne par rareté du plus rare au plus commun ; image des `MAX_CARTES` (9) plus rares).
- **Moments forts** (lignes en plus, `momentsForts()`) : skin gagné (« 👑 **Skin Doré : Pikachu !** »), premier légendaire puis « Légendaire n°k/5 », première rare, une ligne par badge remporté par l'action (« 🏅 Bravo : tu viens de remporter le badge « 50 Pokémon collectés » ! », `nomBadge()` ; les paliers et raretés complètes n'ont pas d'autre message), « Plus qu'un Pokémon : X », victoire.
- **Chance** (vue du panneau, `pokedex_chance:<e>`) : image des Poké Balls numérotées (3, ou 2 un Jour de Chance, précédées de « 🍀 Jour de Chance ! », ou 1 un jour Chance 100 %, avec « 💯 Chance 100 % ! Cette Poké Ball contient un Pokémon qui te manque. Ouvre-la ! »), boutons `[1]` `[2]` (`[3]`) (`pokedex_ball:<e>:<n>`) et `[⬅️ Retour]`. Résultat en tête du panneau : « Pas de chance : aujourd'hui tu n'as rien attrapé. » ou « Félicitations, tu obtiens un nouveau Pokémon ! » avec la carte du Pokémon.
- **Marché** (vue du panneau) : image des 6 Pokémon et menu des échanges possibles (`pokedex_echange:<e>:<jour>` : un menu d'un jour passé répond « Le marché a changé »), bouton `[⬅️ Retour]`.
- **Échanges** (vue du panneau à partir du jour `echanges.premier`, `vueEchanges()`) : « 🤝 Échanges du jour N », **menu sans image** (une image par joueur coûterait trop de CPU) : une option par offre, « Rareté, double de Pseudo, contre un double 🟢 » ou « Rareté, marché, contre un double 🟢 ». Valeur `n°:discordId` (joueur) ou `n°:m` (marché). Si le joueur choisi ne convient plus (échange subi entre-temps, verrou), `actionEchangerJoueur()` prend le même Pokémon chez un autre joueur qui le propose, sinon « Cet échange n'est plus possible : choisis-en un autre. ». Résultat : « 🤝 **Tu donnes X à Pseudo, tu reçois Y (nouveau !)** » avec la carte. L'autre joueur est écrit sous son propre verrou, **sans renouveler son expiration** (`keepTtl` : un échange subi n'est pas une action) ; s'il complète ainsi son Pokédex, c'est lui qui gagne.
- **Collection** (nouvel éphémère) : image de la grille complète.
- **`/pokemon`** : trois sous-commandes (`sousCommandePokemon()`, un clic sans option True/False à choisir ; `/pokemon` seule ne se lance pas), réponses publiques. **`/pokemon vitrine`** (`buildVitrine()`) : vitrine de celui qui lance la commande. Titre « 📕 Pokédex de X : 88/150 » (« + Mew » une fois offert), titre de dresseur (« 🧭 Explorateur »), possédés par rareté, rang parmi les collectionneurs actifs (« 🏆 3e sur 19 collectionneurs (le 1er en a 88) », ex aequo comme au top, total du 1er absent pour le 1er), série (`ligneSerie()`), Chance (« 🍀 Chance : 3 gains sur 4 essais », `ligneChance()`, ligne absente sans essai), skins, Dorés d'abord (« 🎨 Skins : Mewtwo 👑, Pikachu 🌈 », `listeSkins()`, ligne absente sans skin), gagnant si la partie est finie, puis image de la vitrine. Ni doubles (visibles dans la collection) ni renvoi vers le salon des jeux. Joueur sans collection active : « Tu n'as encore aucun Pokémon : rendez-vous dans #salon pour jouer ! ». Bouton `[🖼️ Ma collection]` (`pokedex_collection:<e>`) seul : pas de `[🎒 Jouer]`, la commande est lancée dans le salon des commandes et non dans celui des jeux. Le classement de la partie reste dans le message du jour (top 5).
  - **Favori** (`/pokemon vitrine favori:<Pokémon>`, option facultative, champ `f` du joueur) : le joueur choisit un Pokémon **qu'il possède** (Mew exclu) ; autocomplétion (interaction type 4, réponse directe type 8, `choixFavori()`) : ses Pokémon dont le nom contient la saisie, les plus rares d'abord (ordre de `plusRares()`, favori actuel en tête, à rareté égale par n°), 25 au plus (limite de Discord : la saisie filtre le reste), valeur = n° ; un nom tapé sans l'autocomplétion est reconnu sans accents ni majuscules (`resoudrePokemon()`). Réponse : la vitrine précédée de « ⭐ Mewtwo est ton nouveau favori ! », ou « Tu n'as pas encore X : ton favori doit faire partie de ta collection. ». Le favori passe en tête des plus rares, avec une étoile dorée sur sa carte, et suit le pseudo dans le top 5 du message du jour. Choisir un favori est une action (renouvelle l'expiration). ⚠️ Toute option ajoutée à `/pokemon` dans `scripts/registerCommands.js` demande de réenregistrer les commandes.
  - **Classement** (`/pokemon classement`, `buildClassement()`) : le classement complet figé à la fin du dernier jour complet (`pokedex:classement:<jour − 1>`, voir Stockage), titre « 🏆 Pokédex : classement à la fin du jour 9 », lignes du top public (`lignesTop()`, ex aequo, titre de dresseur, favori, légendaires), sans mention. Coupé à 3 600 caractères (limite d'un message V2) avec « et N autres ». Sans classement enregistré (jour 1, clé expirée) : « Aucun classement pour l'instant : il est établi chaque matin, à la publication du Pokédex. ».
  - **Galerie des skins** (`/pokemon skins`, `buildGalerie()`) : la galerie permanente du serveur (voir Règles). Un seul bloc V2 : titre « 🖼️ Galerie des skins », « Le premier à obtenir un skin y laisse son nom, pour toujours. », compte par finition (« 👑 Doré : 2/150 · 🌈 Shiny : 14/150 »), puis les images l'une sous l'autre, **une galerie d'un seul média par image** (plusieurs médias dans une galerie Discord seraient recadrés en mosaïque). Ordre (`trierGalerie()`) : Dorés puis Shiny, puis carte la plus rare (légendaire → commun), puis n°. `GALERIE_PAR_IMAGE` (9) cartes par image, `GALERIE_IMAGES_MAX` (10) images au plus (limite de pièces jointes) : au-delà de 90 skins, « Les 90 plus rares sont affichés. ». Galerie vide : « Aucun skin pour l'instant. Le premier à en obtenir un y laissera son nom, pour toujours. ».
  - **Les plus rares** (`plusRares()`) : les 6 Pokémon possédés les plus rares (`VITRINE_CARTES`, 2 lignes de 3), le favori d'abord, puis Mew, puis ceux qui ont un skin (Doré, puis Shiny), puis par rareté, puis les moins détenus parmi les collectionneurs actifs (`compterDetenteurs()`), puis par n°.
  - **Badges** (`BADGES`, `badgesObtenus()`), seuls les obtenus, dans cet ordre : premier légendaire, 50, 100 et 140 Pokémon collectés, tous les communs, tous les peu communs, tous les rares, tous les légendaires, premier skin. ⚠️ Nouveau badge : en fin de `BADGES` seulement (la vitrine encode un badge par son rang). Tous se déduisent de la collection actuelle (un Pokémon possédé ne se perd jamais : Transformer et le marché ne prennent que des doubles ; un skin non plus) : aucun stockage, attribution rétroactive. « Premier légendaire » = au moins un légendaire possédé (aucune date conservée).

### Images (Pokédex)

- `jeux/services/pokedexImage.js` : SVG **600 px de large**, style sombre, rastérisé par `@resvg/resvg-js` (police `readGameFontPaths()`). Aucun texte de moins de 24 px, sauf la pastille « Nouveau » des cartes (22 px, exception voulue).
- **Cartes** (`/api/pokedex/cartes?d=<n°+état+skin>`, 600 px de large, 1 à 9 cartes, 3 par ligne) : fond papier quasi blanc comme une vraie carte (`CARTE_FOND`), artwork 150 px, nom en sombre (♀ et ♂ de Nidoran dessinés en SVG : aucune police embarquée ne les contient), liseré de la couleur de la rareté, pastille « Nouveau », double grisé. Skin (`styleSkin()`, dégradés sans filtre SVG) : Shiny = **artwork officiel Shiny** (`lireArtwork()`, repli sur l'artwork normal si le fichier groupé est illisible, nouvel essai 10 min plus tard), voile arc-en-ciel dense (certains Shiny changent à peine de couleur : Spectrum, Ectoplasma, Poissirène…), halo blanc derrière l'artwork, quatre étincelles blanches, filet blanc intérieur, contour arc-en-ciel épais, un reflet blanc ; Doré = carte or, rayons de soleil et halo blanc derrière l'artwork, quatre étincelles blanches et filet clair intérieur par-dessus, contour or épais, deux reflets, nom brun foncé ; une carte à skin n'est jamais grisée. `d` : `25n-16ds-150xo` (`n` nouveau, `d` double, `x` neutre pour le marché ; puis `s` Shiny, `o` Doré, codes de `INFO_SKIN`).
- **Poké Balls** (`/api/pokedex/pokeballs?n=<1|2|3>`, 600 px de large, 3 sans `n`) : les balles de la Chance numérotées (chiffres de 44 px), dessinées en SVG sans aucune image lue.
- **Vitrine** (`/api/pokedex/vitrine?d=<n°+skin>.<badges>`, 600 px de large) : les cartes des plus rares (comme les cartes, 3 par ligne, sans état, avec leur skin), puis s'il y en a, un trait, le titre « Badges » et les médaillons, **3 par ligne** (anneau et fond teinté de la couleur du badge, symbole au centre, libellé sur deux lignes de 24 px) : étoile jaune pour le premier légendaire, nombre sur bronze, argent et or pour les paliers, Poké Ball à moitié haute de la couleur de la rareté pour une rareté complète, éclat sur fond et anneau arc-en-ciel pour le premier skin. `d` : `f151-150o-6s.abi` (`f` si la première carte est le favori : étoile dorée en haut à gauche, `etoile()` des badges ; n° suivis du code de leur skin, séparés par `-`, puis une lettre par badge, rang dans `BADGES`).
- **Galerie des skins** (`/api/pokedex/galerie?d=<base64url>`, 600 px de large, 1 à 9 cartes, 3 par ligne) : cartes à skin comme les cartes (`dessinerCartes()`, sans état), pseudo du premier détenteur sous chaque carte (24 px, 12 caractères au plus, or pour un Doré, blanc pour un Shiny). `d` : base64url de `[[n°, code du skin, pseudo], …]` (`encodeGalerie()`, refus d'un n° hors 1-150 ou d'un skin inconnu).
- **Collection** (`/api/pokedex/collection?d=<base64url>`) : **paysage, 1 000 px de large** (donc aucun texte sous 40 px) ; en-tête (pseudo, total, compte par rareté avec la couleur), Mew en couleur une fois offert, en silhouette sinon ; grille 15 × 10 des n°1 à 150 (cases de 64 px), fond teinté de la rareté pour un Pokémon possédé, **« +N » en bas à droite pour N doubles** (plafonné à 9), sans fond, blanc cerné de noir pour rester lisible sur toute case sans masquer le Pokémon ; skin : contour de la case et éclat en haut à gauche, arc-en-ciel (Shiny) ou or (Doré), sans artwork en plus. `d` encode les possédés (151 bits, `encoderBits()`), les doubles (151 chiffres, `encoderDoubles()`), les skins (`s` : `19o-16s`, `encoderSkins()`, absent sans skin) et le pseudo.
- Rendu en deux images seulement : la planche des silhouettes en fond, puis la planche couleur visible dans les seules cases possédées (`clipPath`). Planches pré-rendues par l'outil (`PLANCHE` de `pokedexRules.js` : 15 colonnes, cases de 64 px ; à régénérer et renvoyer sur Blob si elle change).
- Images dans Vercel Blob : artworks `jeux-visuels/intrus/images/<n°>.png` (220 px, **banque partagée avec L'Intrus du Pokédex**, complétée par l'outil pour les n°1 à 151), `pokedex/planche.png`, `pokedex/planche-silhouettes.png`, et les 150 artworks Shiny **groupés dans un seul fichier** `pokedex/artworks-shiny.bin` (`emballerArtworks()` / `deballerArtworks()` : taille de l'index sur 4 octets, index JSON `{ n°: [début, taille] }`, PNG de 220 px bout à bout ; lu une fois par instance) : un seul envoi Blob au lieu de 150, le quota d'opérations Blob (envois) étant serré. Après régénération : `npm run assets:upload-blob -- jeux-visuels/intrus pokedex/planche` (artworks et planches), `npm run assets:upload-blob -- pokedex/artworks-shiny` (Shiny). Le script renvoie chaque fichier du préfixe donné : toujours le préfixe le plus étroit.
- Couleurs de rareté (`INFO_RARETE`) : commun gris clair, peu commun vert, rare bleu, légendaire jaune, Mew rose.

### Stockage Redis (`pokedex:*`)

Hors `--public`, mêmes clés sous `pokedex:test:*`.

| Clé                              | Type   | Contenu                                                                                     |
| -------------------------------- | ------ | ------------------------------------------------------------------------------------------- |
| `pokedex:state`                  | STRING | `{ jour, channelId, messageId, publishedAt, pause, marche, collectif, debut, tirage, termine, embeds, components, roleId }` (`tirage` : élu du tirage au sort `{ discordId, username }`, null au lancement ou sans joueur la veille) (`collectif` : `{ joueurs, captures }`, collectionneurs de la veille et bonus collectif du jour) (`debut` : copie de `debut_riche` au lancement, null pour une manche lancée sans) (`roleId` : rôle pingé au lancement, repris à chaque édition du message pour ne pas effacer la mention) |
| `pokedex:joueur:<id>`            | STRING | `{ c: [151 compteurs], j: dernier jour de capture, b: bonus de la prochaine capture, m: jour du dernier échange, k: jour de la dernière Chance, ce: essais à la Chance, cg: gains à la Chance, n: pseudo, s: skins { n°: "shiny" \| "dore" }, absent sans skin, r: jour du dernier échange subi, sr: série en cours, sm: meilleure série, f: n° du favori, e: échanges subis pas encore vus [{ n: pseudo, d: n° cédé, r: n° reçu }], cn: date d'ouverture du cadeau de Noël, tb: jour du dernier bonus du tirage au sort reçu, ks: cadeaux de skin pas encore ouverts [{ id, skin }] }`, `EX` = `inactivite_jours` renouvelé à chaque action (pas par un échange subi) |
| `pokedex:inscrits`               | SET    | joueurs ayant une collection (lus par `MGET` pour le top et `/pokemon` ; une clé expirée en sort) |
| `pokedex:perdus`                 | SET    | joueurs dont la collection a expiré (message au retour)                                     |
| `pokedex:joueurs:<jour>`         | SET    | joueurs ayant capturé ce jour (compteur du pied)                                            |
| `pokedex:evenements:<jour>`      | SET    | événements du récap (`{ type, discordId, username, id?, valeur? }`)                         |
| `pokedex:classement:<jour>`      | STRING | classement complet à la clôture du jour `<jour>` (`{ jour, at, classement: [{ discordId, username, total, legendaires, titre: { emoji, nom }, favori }] }`, même tri que le top), écrit par `enregistrerClassement()` à la publication réelle du jour suivant, avant toute capture ; ni au lancement ni en dry-run |
| `pokedex:verrou:<id>`            | STRING | verrou d'action (10 s)                                                                      |
| `pokedex:maj_compteur:<jour>`    | STRING | limiteur du PATCH du compteur public (`SET NX EX 30`)                                       |
| `pokedex:compteur_affiche:<jour>` | STRING | dernier texte affiché dans le pied (rattrapage d'une mise à jour sautée)     |
| `pokedex:gagnant`                | STRING | `discordId` du gagnant (`SET NX`)                                                           |
| `pokedex:galerie`                | HASH   | galerie des skins, **permanente** : `<skin>:<n°>` (`dore:149`) → `{ discordId, username, at }` du premier détenteur (`HSETNX`, `at` null pour un skin repris) ; jamais effacée par `resetPokedex()`, seulement par `pokedex:reset -- --galerie` |

`joueurs:<jour>`, `evenements:<jour>` et `classement:<jour>` expirent après 40 jours.

### Scripts et cron (Pokédex)

| Commande                                  | Effet                                                                                     |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run pokedex:test` / `:test:dry`      | Salon de test, clés `pokedex:test:*` (jamais de ping, 5 PNJ) / aperçu console             |
| `npm run pokedex:public` / `:public:dry`  | Salon public (cron)                                                                       |
| `npm run pokedex:status` (`-- --test`)    | Jour et événements du jour, gagnant, élu du tirage au sort (bonus reçu ou non), joueurs du jour, joueurs d'hier pas encore revenus, retardataires (au moins un jour manqué depuis la première capture, même revenus depuis ; par nombre de jours croissant). Sans Discord |
| `npm run pokedex:classement` (`-- --jour N`, `-- --test`) | Classement complet figé du dernier jour clos (ou du jour N). Sans Discord |
| `npm run pokedex:pause`                   | Arrête les publications publiques sans rien effacer                                       |
| `npm run pokedex:reset`                   | **Destructif** : efface les clés de test ; `-- --public` efface aussi la partie publique ; la galerie des skins est gardée, sauf `-- --galerie` (galerie des espaces remis à zéro) |
| `npm run pokedex:galerie` (`-- --test`)   | Galerie des skins sans Discord ; `-- --reprendre` (`-- --dry-run` pour voir) y inscrit les skins des collections actives qui n'y sont pas encore |
| `npm run pokedex:catalogue` (`-- --images`, `-- --shiny`) | Régénère le catalogue (CSV PokéAPI) ; `--images` : artworks manquants (banque de l'Intrus) et planches ; `--shiny` : fichier groupé des artworks Shiny (n°1 à 150) |

Options du script : `--dry-run`, `--no-ping`, `--require-active`, `--force`, `--sans-pnj` (salon de test). Cron `.github/workflows/pokedex.yml` : `18 7 * * *` (8h18 à Paris en hiver, 9h18 en été). Aucune variable d'environnement dédiée.
