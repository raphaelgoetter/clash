# 🍪 Kévina : Fortune Bredele

Partie de la documentation des jeux ; architecture, périmètre, routes et conventions communes : [`jeux/CONTRIBUTING.md`](../CONTRIBUTING.md). Source de vérité : à consulter avant de modifier ce jeu, et à mettre à jour dans le même changement.

Activité sans gagnant ni score : une prédiction du jour au ton alsacien, à la demande.

## Déroulé

1. `/bredele` : Kévina répond en public « ## 🍪 Fortune bredele » avec 3 boutons, 3 bredele différents tirés parmi `VARIETES` (9 sortes, émoji et nom). Aucune mention notifiée (`allowed_mentions: { parse: [] }`).
2. Le joueur clique sur un bredele (`custom_id: bredele_choix:<discordId>:<indice>`) : le message devient « ## <émoji> Le <bredele> de <@joueur> » suivi de la prédiction en citation.
3. Un clic d'un autre membre reçoit un refus éphémère ; la boîte reste.

**Une fois par jour** (jour de Paris, `jourParis()`) : relancer `/bredele` après ouverture supprime la réponse publique et envoie un rappel éphémère (`TEXTE_DEJA_OUVERT`). Un double clic n'ouvre qu'un bredele (réservation `SET NX`). Le bredele choisi n'a aucun effet sur la prédiction : c'est un habillage.

Aucun rôle requis (pas même le rôle des jeux). Bloc `duels` de la phase d'ouverture : ouvert dès la phase 1.

**Salon** : `SALON_BREDELE_ID` de `jeux/serveur.js` (`null` = tous les salons). Ailleurs, `/bredele` reçoit un refus éphémère qui nomme le salon (`salonBredelePermis()`, avant toute réponse différée). Le salon de test est toujours permis.

## Messages

`jeux/data/bredele/messages.json`, chaque message `{ id, texte, majeur? }`, entier (jamais une phrase générale plus une touche personnelle) :

- `generaux` : 5 ambiances de 90 messages (`chance`, `amour`, `avenir`, `absurde`, `boulot`) ;
- personnels : `signes` (12 signes, 5 chacun), `zones` (rôles « 📍zone … », 3 par zone), `departements` (rôles de département et « Venu d'ailleurs », 3 chacun).

Ton : expressions qui sonnent alsacien (mots ou morceaux d'alsacien glissés dans du français, façon Schnapsum), jamais une phrase entière en dialecte ni une traduction. « Schnoke » est masculin. `majeur: true` réserve un message aux joueurs ayant le rôle Majeur(e) (rôle absent = mineur).

## Tirage

`choisirMessage()` de `jeux/services/bredele.js` (pur, tests `bredele.test.js`) :

1. **Profil** d'après les noms des rôles du joueur (`profilDepuisRoles()`, noms ramenés par `slugRole()` : « 📍zone Strasbourg » → `zone-strasbourg`) : âge, signe, zone, département. Lu via `getGuildRoles()` (`@clash/commun/discordRoles.js`) et les identifiants de rôle de l'interaction.
2. **Lot** : messages personnels du joueur (signe, zone et département réunis) avec la probabilité `PART_PERSONNEL` (1/3) s'il en a, sinon les messages d'une ambiance tirée au sort ; messages `majeur` retirés pour un mineur.
3. **Anti-répétition** : un message déjà reçu par le joueur est exclu tant qu'il lui reste du neuf dans le lot ; quand il a tout vu du lot, ce lot recommence (ses ids sont retirés de ses messages vus). Parmi les candidats, ceux déjà sortis aujourd'hui pour d'autres joueurs sont évités quand c'est possible.

## Redis

- `bredele:jour:<AAAA-MM-JJ>:<discordId>` : bredele ouvert du jour (`{ id, texte, variete }`), `SET NX`, expire après 2 jours.
- `bredele:sortis:<AAAA-MM-JJ>` : SET des messages sortis du jour, expire après 2 jours.
- `bredele:vus:<discordId>` : SET des messages reçus par le joueur, sans expiration.

Salon de test : tirage au hasard, rien n'est lu ni écrit (ouvrable sans limite).

## Fichiers

- `jeux/discord/routes/bredele.js` : route (commande et famille `bredele`, table d'aiguillage) ;
- `jeux/discord/handlers/bredele.js` : messages et appels Discord ;
- `jeux/services/bredele.js` : profil, tirage, Redis ;
- `jeux/data/bredele/messages.json` : textes.
