# 🎲 Kévina : Passeport mensuel et Boss de fin de saison

Partie de la documentation des jeux ; architecture, périmètre, routes et conventions communes : [`jeux/CONTRIBUTING.md`](../CONTRIBUTING.md). Source de vérité : à consulter avant de modifier un jeu de ce type, et à mettre à jour dans le même changement.

## Passeport mensuel (« 🛂 Mon passeport »)

Bouton « 🛂 Mon passeport » de `/kevina` (`custom_id: minijeux_participation`, `buildParticipationEmbed()` de `jeux/discord/handlers/minijeux.js`), éphémère :

- **Cette semaine** : une ligne par mini-jeu hebdomadaire actif : ✅ (interaction avec la manche en cours : tentative, indice ou réponse, trouvée ou non) / ❌, puis score et rang de saison (« 0 pt » sans rang tant qu'aucune manche n'est trouvée) ; ➖ sans manche. Pas de jeu spécial.
- **Tampons de la saison** (saison = mois calendaire, heure de Paris) :
  1. jouer à `OBJECTIFS.jeux` (5) mini-jeux hebdomadaires différents (Cache-cache compris) ;
  2. jouer `OBJECTIFS.manches` (12) manches hebdomadaires (une manche de Cache-cache compte une fois, quel que soit le nombre d'essais) ;
  3. battre Kévina `OBJECTIFS.kevina` (2) fois en duel (mode contre Kévina seulement) ;
  4. participer à un jeu spécial ; validé d'office si aucun jeu spécial n'a eu de participant dans le mois, **une fois le mois fini** seulement (un jeu peut encore commencer).
  5. **quête du mois** : gagner un duel du jeu du mois, contre Kévina ou en 1v1 (une entente en 1v1 est acceptée, l'enjeu n'est qu'un tampon). `queteDuMois(seasonId)` fait tourner `QUETES_DU_MOIS` dans l'ordre (novembre 2026 = Frise, puis Punto, Quatre à la suite, Bang!, Potato, Petit Bac, Pendu en 1v1) ; seulement des duels où la victoire est nette (pas Blackjack ni Gobelet). Lit les champs `bot:<jeu>` et `pvp:<jeu>` du registre des duels.

Objectifs allégés d'une saison (`OBJECTIFS_ALLEGES`, lus par `objectifsDe(seasonId)`, libellés compris ; jeu spécial et quête du mois inchangés) :

- novembre 2026, entamé à l'arrivée du passeport : 3 mini-jeux, 5 manches, 1 victoire contre Kévina ;
- janvier 2027, entamé à la bascule de Kévina vers Alsace Commu (vers le 6), avec de nouveaux joueurs : 4 mini-jeux, 8 manches, 1 victoire contre Kévina.

Registre : `jeux/services/passeport.js` (tests `passeport.test.js`). Le mois retenu est celui de l'action (`seasonIdForDate(now)`), pas celui de la manche : une manche de fin novembre jouée le 2 décembre compte pour décembre. Les écritures ne lèvent jamais (erreur journalisée) : un incident Redis ne casse pas le jeu appelant. **Rien de ce qui se joue dans le salon de test n'est compté** (passeport et récap hebdomadaire) : le point d'entrée `jeux/api/discord.js` note le salon de l'interaction pour tout son traitement, tâches de fond comprises (`jeux/salonInteraction.js`, `AsyncLocalStorage`), et toute écriture du registre est ignorée quand c'est `DISCORD_CHANNEL_JEUX_TEST`. Les jeux n'ont rien à vérifier eux-mêmes ; un nouveau jeu passe par les fonctions `noter*()` de `passeport.js`.

- `noterManche(discordId, jeu, gameId)` : première interaction avec une manche, idempotente. Appelée dans le service de chaque jeu hebdomadaire : `touchUsername()` (tentative, indice) et `markSolved()` (bonne réponse du premier coup sans indice, qui n'écrit pas de tentative) ; Pêle-mêle par `touchUsername()` (appelé par `submitWord()`) ; moteur Trivia (Trivia, Trivia Geek, Intrus) par `recordAnswer()`. Clés de jeu : celles de `WEEKLY_GAMES` (`miniJeuxStats.js`), préfixe pour le moteur Trivia.
- `noterVictoireDuel(discordId, jeu, mode, now)`, `mode` = `bot` | `pvp`, `now` (date de l'action, mois du passeport) passé par chaque appelant : dans `finSerieSolo()` / `finSeriesPvp()` (Quatre, Punto, Frise, Potato, Bac), `finSeries()` en 1v1 seulement (Pendu : le solo n'oppose personne), `agirDuel()` / `agirPvp()` (Bang!, option `now`), `resolveManche()` (via `checkAndResolveManche(gid, { now })`) en 1v1 avec un premier seul en tête (Blackjack, Gobelet ; pas de victoire définie en solo). Un match nul ne compte pas.
- `noterDuelJoue(discordIds, now, jeu)` : registre de la semaine seulement (`hebdo:<semaine>:duels`, et `hebdo:<semaine>:duels:jeux` par `jeu`, même clé que `noterVictoireDuel`), une fois par partie terminée quel que soit le résultat (victoire, défaite, nul, abandon), avec tous ses participants : aux mêmes endroits que `noterVictoireDuel`, contre Kévina comme en 1v1, et en solo pour Blackjack et Gobelet (contre le Croupier ou Kévina) ; pas pour le Pendu en solo (aucun adversaire). Une partie abandonnée en relançant la commande n'est pas terminée et ne compte pas.
- `noterJeuSpecial(discordId, jeu)` : action (Mario Flams), pont choisi (Pont du Troll), premier essai du jour (Le Coffre), toute action sous `agir()` (Meow). Les archives des jeux spéciaux ne permettent pas de reconstituer après coup qui a joué dans un mois (pas de date de début, pas de participants pour Mario Flams).

Rattrapage (registre en retard sur les jeux : déploiement en cours de mois, incident) : `node jeux/outils/passeport/rattrapage.mjs [--saison <id>] [--ecrire]` (aperçu sans `--ecrire`, idempotent). Il reprend les manches archivées datées de la saison, tous ceux qui ont interagi avec la manche en cours, les classements des jeux spéciaux terminés dans la saison et les inscrits de Meow en cours. Les victoires en duel ne sont pas récupérables.

Écritures (un seul aller-retour quand rien de neuf) : `noterManche` s'arrête si le `SADD` n'a rien ajouté (une commande), sinon un pipeline (`EXPIRE`, registre du mois, registre de la semaine) ; `noterJeuSpecial` : un pipeline (`SADD` du mois et de la semaine : un jeu spécial joué tout le mois doit compter chaque semaine), `EXPIRE` de la semaine si elle vient d'être notée, s'arrête ensuite si le jeu était déjà noté pour le mois ; `noterVictoireDuel` et `noterDuelJoue` (compteurs, pas idempotents) : un pipeline chacun. Après une écriture effective, le joueur entre dans l'index des passeports complets si le sien vient de l'être (`HGET` de l'index, puis passeport relu s'il n'y est pas), et dans les passeports complétés de la semaine.

**Registre de la semaine** (récap hebdomadaire du salon général, voir « Récap hebdomadaire » dans `jeux/docs/mini-jeux.md`) : semaine du lundi au dimanche, heure de Paris (`semaineDe(now)` de `saison.js`, identifiant = date du lundi « 2026-11-30 »), écrit par les mêmes fonctions, lu par `lireHebdo(semaine)` (joueurs distincts, manches, duels joués, passeports complétés). Une manche compte pour la semaine de la première interaction du joueur avec elle dans le mois. Les passeports complétés par l'amorçage de l'index ou validés d'office une fois le mois fini n'y figurent pas.

Clés Redis (expiration `TTL_SECONDES`, 120 jours, posée à la création et à chaque écriture effective) :

| Clé                                         | Type | Contenu                                                                                      |
| ------------------------------------------- | ---- | -------------------------------------------------------------------------------------------- |
| `passeport:<seasonId>:<discordId>:manches`  | SET  | `<jeu>:<gameId>` des manches jouées                                                          |
| `passeport:<seasonId>:<discordId>:duels`    | HASH | victoires : `bot`, `pvp` (totaux), `bot:<jeu>`, `pvp:<jeu>`                                  |
| `passeport:<seasonId>:<discordId>:speciaux` | SET  | jeux spéciaux joués                                                                          |
| `passeport:<seasonId>:speciaux`             | SET  | jeux spéciaux ayant eu au moins un participant dans le mois                                  |
| `passeport:<seasonId>:joueurs`              | SET  | joueurs ayant au moins une entrée dans le mois (qualifiés du Boss)                           |
| `passeport:<seasonId>:complets`             | HASH | index des passeports complets : `discordId` → pseudo (`""` tant que non résolu), `_amorce`   |
| `passeport:compteurs`                       | HASH | `discordId` → `{ passeports, boss }`, compteurs permanents (jamais effacés, sans expiration) |
| `hebdo:<semaine>:manches`                   | SET  | `<discordId>\|<jeu>:<gameId>` des manches jouées dans la semaine (21 jours)                 |
| `hebdo:<semaine>:joueurs`                   | SET  | joueurs d'un jeu spécial ou d'un duel terminé dans la semaine (21 jours)                     |
| `hebdo:<semaine>:duels`                     | STRING | parties de duel terminées dans la semaine, tous résultats (21 jours)                       |
| `hebdo:<semaine>:passeports`                | SET  | joueurs dont le passeport est devenu complet dans la semaine (21 jours)                      |

Sous les tampons, la liste des passeports complets de la saison à ce jour (`lirePasseportsComplets()` : un `HGETALL` de l'index par clic, 40 pseudos au plus). Les tampons ne font que progresser dans le mois, donc un joueur indexé le reste ; le tampon « jeu spécial » validé d'office ne joue qu'une fois le mois fini, où le calcul est exact (`listerPasseportsComplets()`, un passeport lu par joueur, hors clic). Index absent (registre antérieur, expiration) : amorcé au premier clic par ce calcul exact. Pseudo demandé à Discord une fois par joueur et par mois, puis mémorisé dans l'index (`memoriserPseudosComplets()`, seulement s'il a été résolu). ⚠️ Changer les objectifs d'une saison en cours : supprimer `passeport:<seasonId>:complets` pour qu'il soit réamorcé. Le passeport affiche aussi, une fois non nuls, les compteurs permanents (« 🛂 Passeports complétés · 🐉 Boss vaincus », incrémentés à la clôture du Boss) et, pendant la semaine du Boss, le rappel et le bouton « 🐉 Affronter Kévina » pour les qualifiés (`buildPasseportMessage()`).


## Boss de fin de saison

Les passeports complets d'une saison (5/5 tampons, calculés à l'ouverture, une fois le mois fini) affrontent Kévina (réglages du mode normal, renforcée à Punto) sur un duel, **une seule tentative**, du 1er à minuit au 8 à minuit (heure de Paris) du mois suivant. Classement individuel publié le 8. Premier Boss : saison de novembre 2026 (`PREMIERE_SAISON_BOSS` = 138, ouvert le 1er décembre).

- Code : `jeux/services/boss.js` (Redis, déroulé, classement, clôture ; tests `boss.test.js`), `jeux/services/boss<Jeu>.js` (règles d'un duel en Boss, tests `boss<Jeu>.test.js` ; interface en tête de `bossQuatre.js`), `jeux/services/bossRng.js` (hasard commun), `jeux/discord/handlers/boss.js` (déroulé commun, MP), `jeux/discord/handlers/boss/<jeu>.js` (vue d'un duel ; interface en tête de `boss/quatre.js`, rendu réutilisé du handler du duel ; affichage sans coup : `boss_curseur:<seasonId>:<arg…>`, passé à la vue en `curseur`, utilisé par Quatre à la suite pour déplacer le pion à jouer, images et boutons comme le duel), route `jeux/discord/routes/boss.js`, script `jeux/scripts/postBoss.js`.
- **Duels du Boss** (`BOSS_JEUX`) : Quatre à la suite, Frise, Punto, Bang!, Potato. En roulement mensuel dans cet ordre (`jeuDeSaison()`), à partir de la saison 138 (novembre 2026 : Quatre à la suite), annoncé le 1er. Écartés définitivement : Blackjack, Gobelet, Petit Bac, Pendu.
- **Même donne pour tous** : graine tirée à l'ouverture ; tout hasard de la partie passe par `rngBossDe(graine, étape)` (`bossRng.js`), jamais par `Math.random` (les tests `boss<Jeu>.test.js` le vérifient). Deux joueurs qui jouent les mêmes coups obtiennent les mêmes états. Le plateau n'est donc **jamais public** : partie en MP, ou en éphémère depuis le passeport. Étapes : Quatre `coups` (choix de Kévina) ; Frise `creation` (paquet, mains, pioche), `kevina:<vue>` ; Punto `creation` (pioches), `kevina:<coups>` ; Bang! `de:<n>` (n-ième dé, indépendant du déroulé : dés pairs au joueur, impairs à Kévina) ; Potato `manche:<m>` (température d'explosion, ne dépend que de la manche, via `rng.manche` lu par `nouvelleManche()` de `potatoRules.js`), `evenement:<m>:<vue>`, `kevina:<m>:<vue>`.
- **Tentative** : consommée au clic sur « Prêt » (`HSETNX`). Sans coup pendant `INACTIVITE_MS` (1 h), ou après la clôture, la partie est perdue avec le score atteint (`inactif`), constaté au clic suivant ou à la clôture. Pas d'abandon volontaire. Partie bloquée par un incident (plateau figé) : tentative annulée sans score par `node jeux/outils/boss/effacerTentative.mjs --saison <id> --joueur <pseudo|discordId> [--effacer]` (aperçu sans `--effacer`, refusé après la clôture, `effacerTentative()`) ; le joueur relance depuis son invitation ou son passeport, sur la même donne. Chaque édition du message de partie est retentée (délai de 8 s, 3 essais sur erreur réseau ou 5xx).
- **Règles par duel** : le joueur commence ; Kévina garde les réglages du mode normal (`duel.json`, chargé par `chargerConfig`), seul son hasard devient commun, sauf à **Punto** où elle est renforcée (clé `boss` de `duel.json`, voir « Punto ») pour qu'environ un joueur sur trois la batte (de 26 à 35 % en simulation, les nuls en plus). Score : victoire ≥ 100, nul de 50 à 99, défaite ou inactivité de 0 à 49 (une inactivité reste sous une défaite jouée jusqu'au bout).
  - Quatre à la suite (`bossQuatre.js`) : victoire `100 + 43 - coups` (la plus rapide), nul 50, défaite = coups joués (plafond 49).
  - Frise (`bossFrise.js`, tour en deux actions : carte puis créneau) : victoire `100 + 10 × (9 - erreurs) + cartes restées à Kévina` ; nul `99 - erreurs` ; défaite `45 - 5 × (cartes en main - 1) + cartes bien placées` (au plus près d'avoir vidé sa main).
  - Punto (`bossPunto.js`, action `{ case, coup }`) : victoire `100 + 36 - tuiles posées` ; nul `50 + cases de la grille finale au joueur` ; défaite `tuiles posées / 2 + 3 × meilleure ligne encore ouverte` (plafond 49).
  - Bang! (`bossGrille.js`) : victoire `100 + écart` ; nul `50 + total commun / 4` (plafond 99) ; défaite `49 - (écart - 1) / 3` (plancher 25) ; inactivité = coups joués (plafond 24).
  - Potato (`bossPotato.js`, pas de nul) : victoire 2-0 de 120 à 139, 2-1 de 100 à 119 (bonus `19 - chauffes du joueur`) ; défaite 1-2 de 25 à 49, 0-2 de 0 à 24 (+ chauffes du joueur).
- ⚠️ Punto et Potato recopient dans `bossPunto.js` / `bossPotato.js` les récits du duel (`recit()`, `phraseAction`, `ligneManche`) pour qu'un service n'importe pas un handler Discord : toute phrase modifiée dans le duel est à reporter. Frise, Punto et Potato refusent une action faite sur une vue dépassée (numéro de vue dans le `custom_id`, double clic).
- **Classement** (`classer()`) : score décroissant, puis partie la plus courte ; rang partagé à score égal. Le joueur voit son score en fin de partie, jamais le classement avant le 8.
- **Clôture** (`cloturerBoss()`, idempotente par marqueur) : parties en cours perdues, puis compteurs permanents : +1 passeport complété pour chaque qualifié, +1 Boss vaincu pour chaque victoire.

Déroulé (`postBoss.js`, cron `boss.yml`, chaque jour 7h12 UTC, idempotent) :

1. Du 1er au 7 : ouverture (`ouvrirBoss()`, duel, graine, qualifiés), puis, une seule fois (marqueur `boss:<seasonId>:annonce`), annonce dans le salon public (duel, qualifiés sans ping, clôture) et MP d'invitation à chaque qualifié (bouton « 🐉 Affronter Kévina »). MP fermés : le bouton du passeport sert de secours.
2. À partir du 8 : clôture et classement public (champion = premier s'il a vaincu Kévina ; ex aequo tous champions). Rangs au point échappé (« 1\. », voir `jeux-speciaux.md`) et pseudos actuels sur le serveur (`resolveDisplayName`, repli sur celui de la tentative, pris au clic et donc souvent le nom global Discord en MP).

- Hors `--public`, rien n'est ouvert ni clos : annonce ou classement provisoire postés sur le salon de test, MP seulement aux identifiants passés par `--mp <discordId>` (Boss déjà ouvert). `npm run boss:test[:dry]`, `npm run boss:public[:dry]`.
- Boutons : `boss_lancer:<seasonId>` (nouveau message : éphémère sur le serveur, normal en MP), `boss_pret:<seasonId>`, `boss_jouer:<seasonId>:<arg>` (édités en place). ⚠️ Seules interactions acceptées **hors serveur** par `jeux/api/discord.js` (clics en MP, sans `guild_id`) : l'accès repose sur la qualification, vérifiée à chaque clic.

| Clé                                                  | Type          | Contenu                                                                       |
| ---------------------------------------------------- | ------------- | ----------------------------------------------------------------------------- |
| `boss:<seasonId>`                                    | STRING (JSON) | `{ seasonId, jeu, graine, ouvertAt, clotureAt, qualifies, cloture }`          |
| `boss:<seasonId>:tentatives`                         | HASH          | `discordId` → `{ pseudo, statut, debutAt, finAt, resultat, score, inactif? }` |
| `boss:<seasonId>:partie:<discordId>`                 | STRING (JSON) | `{ etat, dernierCoupAt }`                                                     |
| `boss:<seasonId>:annonce`, `boss:<seasonId>:cloture` | HASH          | marqueurs d'idempotence                                                       |
| `boss:palmares`                                      | HASH          | `seasonId` → `{ seasonId, jeu, champions, finalistes }` (listes de `{ discordId, pseudo }`) |

Toutes ces clés expirent après 120 jours, sauf `boss:palmares` (permanent).

**Palmarès** : à chaque passage de `cloturerBoss()` (hors du marqueur, pour compléter une clôture interrompue), le Boss clos avec au moins un qualifié est inscrit dans `boss:palmares` (`entreePalmares()`) : champions = premiers du classement s'ils ont vaincu Kévina (ex aequo tous champions), finalistes = les autres qualifiés, dans l'ordre du classement puis ceux sans tentative.

`/kevina-champions` (`jeux/discord/handlers/miniJeuxChampions.js`, réponse publique) liste, du plus récent au plus ancien, un bloc par mois : `### Novembre 2026 (Quatre à la suite)`, `👑 **Pseudo**` (ex aequo séparés par « / ») ou « 🐉 Kévina invaincue », puis `Finalistes : …`. Le Boss en cours (`bossEnCours()`) vient en tête : « ⏳ En cours jusqu'au <date> » et ses qualifiés en finalistes. Pseudos actuels (`resolveDisplayName`, repli sur le pseudo stocké) ; les mois les plus anciens sont coupés au-delà de 4096 caractères.
