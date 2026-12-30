# 🍪 Kévina : Fortune Bredele

Partie de la documentation des jeux ; architecture, périmètre, routes et conventions communes : [`jeux/CONTRIBUTING.md`](../CONTRIBUTING.md). Source de vérité : à consulter avant de modifier ce jeu, et à mettre à jour dans le même changement.

Activité sans score : une prédiction du jour au ton alsacien, à la demande. Une boîte commune de 400 bredele cache un Ticket d'Or, seul gain du jeu.

## Déroulé

1. `/bredele` : Kévina répond en public « ## 🍪 Fortune bredele » avec 3 boutons 🍪 identiques, sans nom. Aucune mention notifiée (`allowed_mentions: { parse: [] }`).
2. Le joueur clique sur un bredele (`custom_id: bredele_choix:<discordId>:<0|1|2>`) : le message devient « ## 🍪 Le bredele de <@joueur> » suivi de la prédiction en citation et de « -# Il reste N bredele dans la boîte. » (voir « Boîte et Ticket d'Or »).
3. Un clic d'un autre membre reçoit un refus éphémère ; la boîte reste.

Un bouton « 📖 Règles » (`bredele_regles`, ouvert à tous) est sous la boîte et sous la prédiction : réponse éphémère avec les règles (sans dire à quoi correspond chaque bredele), les bredele restants et les 15 derniers gagnants du Ticket d'Or, du plus récent au plus ancien, avec leur numéro et leur date. Pas de commande d'historique.

**Une fois par jour** (jour de Paris, `jourParis()`) : relancer `/bredele` après ouverture supprime la réponse publique et envoie un rappel éphémère (`TEXTE_DEJA_OUVERT`). Un double clic n'ouvre qu'un bredele (réservation `SET NX`). Le bredele choisi détermine l'ambiance (voir « Tirage ») ; rien ne l'annonce aux joueurs, qui le découvrent en jouant.

**Passeport** : chaque bredele ouvert (hors salon de test) compte pour le 6e tampon du passeport mensuel, « Ouvrir 10 Fortune Bredele » (6 en janvier 2027), à partir de janvier 2027 (`noterBredele()`, voir `jeux/docs/passeport-boss.md`).

Aucun rôle requis (pas même le rôle des jeux). Bloc `duels` de la phase d'ouverture : ouvert dès la phase 1.

**Salon** : `SALON_BREDELE_ID` de `jeux/serveur.js` (« 🤖・commandes-bot » d'Alsace Commu ; `null` = tous les salons). Ailleurs, `/bredele` reçoit un refus éphémère qui nomme le salon (`salonBredelePermis()`, avant toute réponse différée). Le salon de test est toujours permis.

**Avant-première** (avant la bascule de Kévina vers Alsace Commu) : `SERVEUR_AVANT_PREMIERE_ID` de `jeux/serveur.js` (Alsace Commu, ajouté à `AUTHORIZED_GUILD_IDS`). `jeux/api/discord.js` applique `refusAvantPremiere()` (`aiguillage.js`) après le contrôle de serveur, avant la phase d'ouverture :

- sur ce serveur, seule la route `bredele` répond ; toute autre interaction reçoit « 🔒 Ce jeu n'est pas encore ouvert. » (autocomplétion vide) ;
- sur les autres serveurs, `/bredele` et ses boutons sont refusés (« 🍪 Fortune Bredele n'est pas disponible sur ce serveur. »), sauf dans le salon de test ;
- `/aide` ne liste pas `/bredele`.

Le jour de la bascule : `SERVEUR_AVANT_PREMIERE_ID = null`. Les commandes étant enregistrées pour tous les serveurs, les autres commandes de Kévina restent visibles sur Alsace Commu pendant l'avant-première : les masquer dans Paramètres du serveur → Intégrations → Kévina.

## Boîte et Ticket d'Or

- La boîte commune contient `TAILLE_BOITE` (400) bredele, indépendants des textes (le tirage des messages ne change pas). Chaque ouverture en retire un ; un seul, à un rang secret tiré au sort à chaque remplissage (`rangTicket()`), porte le Ticket d'Or. Seul le nombre restant est affiché, jamais de numéro de bredele.
- Retrait par `INCR` (atomique : un seul joueur tombe sur le rang du ticket), seulement après la réservation du bredele du jour (un double clic ne retire rien). `resultatPioche()` (pur) : rang du ticket, ou dernier bredele de la boîte (rang secret perdu), = Ticket d'Or.
- Ticket d'Or : la prédiction devient « ## 🎫 <@joueur> a trouvé le Ticket d'Or des Fortune Bredele ! », la citation, puis « -# La boîte est de nouveau pleine : 400 bredele. ». La boîte repart à 400 avec un nouveau rang secret, et le gagnant entre dans l'historique (nom affiché : surnom du serveur, sinon nom global).
- Rôle du gagnant : `ROLE_BREDELE_OR_ID` de `jeux/serveur.js` (« Le bredele d'or » d'Alsace Commu ; `null` : nommé en texte, `ROLE_BREDELE_OR`, et rien n'est attribué), cité par l'annonce et les Règles (mention sans notification). Un seul détenteur : au Ticket d'Or, `transfererRoleBredeleOr()` (via `transfererRole()` de `@clash/commun/discordRoles.js`) le retire au gagnant précédent (avant-dernier de l'historique, `precedent` du bredele du jour) et le donne au nouveau, sur le serveur de l'interaction, avant l'annonce. Kévina doit avoir « Gérer les rôles » et un rôle placé au-dessus de celui-ci ; un refus est seulement loggé (attribution à la main en secours), un membre parti (404) est ignoré. Un détenteur ajouté à la main hors historique n'est pas retiré.
- Annonce dans `SALON_ANNONCE_BREDELE_ID` de `jeux/serveur.js` (« 🍻・général » d'Alsace Commu ; `null` : pas d'annonce) : « # 🎫 Ticket d'Or ! », le gagnant (« reçoit le rôle » et la mention du rôle) et le salon de `/bredele`, sans notification, avec l'image du ticket en pièce jointe (`ticket-or.png`, `jeux/services/bredeleImage.js` : nom, numéro dans l'historique, date ; 1 000 × 560, chargé seulement à la découverte). Un échec de l'annonce est seulement loggé.
- Délai attendu : (400 + 1) / 2 ≈ 200 ouvertures en moyenne, 400 au plus (10 jours en moyenne, 20 au plus à 20 joueurs par jour).
- Aperçu local de l'image, sans rien poster : `node --env-file=.env jeux/outils/bredele/apercuTicketOr.mjs [sortie.png] [nom]`.

## Messages

`jeux/data/bredele/messages.json`, chaque message `{ id, texte, majeur? }`, entier (jamais une phrase générale plus une touche personnelle) :

- `generaux` : 6 ambiances d'au moins 90 messages (`chance`, `amour`, `avenir`, `absurde`, `boulot`, `idees` : sorties, plats à cuisiner ou à goûter, gages sur le serveur, choses à faire ; aucun commerce nommé, rien de saisonnier, gages sans ping ni contrainte gênante) ;
- personnels : `signes` (12 signes, 5 chacun), `zones` (rôles « 📍zone … », 3 par zone), `departements` (rôles de département et « Venu d'ailleurs », 3 chacun).

Ton : expressions qui sonnent alsacien (mots ou morceaux d'alsacien glissés dans du français, façon Schnapsum), jamais une phrase entière en dialecte ni une traduction. « Schnoke » est masculin. `majeur: true` réserve un message aux joueurs ayant le rôle Majeur(e) (rôle absent = mineur).

## Tirage

`choisirMessage()` de `jeux/services/bredele.js` (pur, tests `bredele.test.js`) :

1. **Profil** d'après les noms des rôles du joueur (`profilDepuisRoles()`, noms ramenés par `slugRole()` : « 📍zone Strasbourg » → `zone-strasbourg`) : âge, signe, zone, département. Lu via `getGuildRoles(body.guild_id)` (`@clash/commun/discordRoles.js`, rôles du serveur de l'interaction, en cache mémoire par serveur) et les identifiants de rôle de l'interaction.
2. **Lot** selon le bredele choisi (`CHOIX`, ordre des boutons) :
   - 1er : `chance`, ou les messages personnels du joueur (signe, zone et département réunis) avec la probabilité `PART_PERSONNEL` (1/3) s'il en a ;
   - 2e : `amour`, ou ses messages personnels avec la même probabilité ;
   - 3e : une ambiance « joker » (`JOKER` : `avenir`, `absurde`, `boulot`, `idees`) tirée au sort parmi celles où le joueur a du neuf, jamais de message personnel.

   Messages `majeur` retirés pour un mineur.
3. **Anti-répétition** : un message déjà reçu par le joueur est exclu. Lot épuisé (tout vu) : messages personnels → ambiance du bredele → ambiance joker où il a du neuf. Un joueur qui choisit toujours le même bredele passe ainsi au joker une fois son ambiance épuisée. S'il a tout vu, le premier lot essayé recommence (ses ids sont retirés de ses messages vus). Parmi les candidats, ceux déjà sortis aujourd'hui pour d'autres joueurs sont évités quand c'est possible.

## Redis

- `bredele:jour:<AAAA-MM-JJ>:<discordId>` : bredele ouvert du jour (`{ id, texte, choix }`), `SET NX`, expire après 2 jours.
- `bredele:sortis:<AAAA-MM-JJ>` : SET des messages sortis du jour, expire après 2 jours.
- `bredele:vus:<discordId>` : SET des messages reçus par le joueur, sans expiration.
- `bredele:boite:ouverts` : bredele ouverts dans la boîte en cours (remis à 0 au Ticket d'Or).
- `bredele:boite:ticket` : rang secret du Ticket d'Or (1 à 400), créé au premier retrait s'il manque.
- `bredele:or` : LIST des gagnants (JSON `{ discordId, nom, jour }`), du premier au dernier ; le numéro d'un ticket est sa position.

Le bredele du jour garde `reste` et `ticketOr` (plus `numero`, `nom`, `jour`, `precedent` avec le Ticket d'Or).

Ces clés ne dépendent pas du serveur : un membre des deux serveurs n'ouvre qu'un bredele par jour. À garder hors de la purge des clés des jeux à la bascule.

Salon de test : tirage au hasard, rien n'est écrit (ouvrable sans limite) ; la boîte affiche son compte sans bouger, jamais de Ticket d'Or.

## Fichiers

- `jeux/discord/routes/bredele.js` : route (commande et famille `bredele`, table d'aiguillage) ;
- `jeux/discord/handlers/bredele.js` : messages et appels Discord ;
- `jeux/services/bredele.js` : profil, tirage, boîte et Ticket d'Or, Redis ;
- `jeux/services/bredeleImage.js` : image du Ticket d'Or ;
- `jeux/outils/bredele/apercuTicketOr.mjs` : aperçu local de cette image ;
- `jeux/data/bredele/messages.json` : textes.
