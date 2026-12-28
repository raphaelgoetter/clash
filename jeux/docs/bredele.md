# 🍪 Kévina : Fortune Bredele

Partie de la documentation des jeux ; architecture, périmètre, routes et conventions communes : [`jeux/CONTRIBUTING.md`](../CONTRIBUTING.md). Source de vérité : à consulter avant de modifier ce jeu, et à mettre à jour dans le même changement.

Activité sans gagnant ni score : une prédiction du jour au ton alsacien, à la demande.

## Déroulé

1. `/bredele` : Kévina répond en public « ## 🍪 Fortune bredele » avec 3 boutons 🍪 identiques, sans nom. Aucune mention notifiée (`allowed_mentions: { parse: [] }`).
2. Le joueur clique sur un bredele (`custom_id: bredele_choix:<discordId>:<0|1|2>`) : le message devient « ## 🍪 Le bredele de <@joueur> » suivi de la prédiction en citation.
3. Un clic d'un autre membre reçoit un refus éphémère ; la boîte reste.

**Une fois par jour** (jour de Paris, `jourParis()`) : relancer `/bredele` après ouverture supprime la réponse publique et envoie un rappel éphémère (`TEXTE_DEJA_OUVERT`). Un double clic n'ouvre qu'un bredele (réservation `SET NX`). Le bredele choisi détermine l'ambiance (voir « Tirage ») ; rien ne l'annonce aux joueurs, qui le découvrent en jouant.

Aucun rôle requis (pas même le rôle des jeux). Bloc `duels` de la phase d'ouverture : ouvert dès la phase 1.

**Salon** : `SALON_BREDELE_ID` de `jeux/serveur.js` (« 🤖・commandes-bot » d'Alsace Commu ; `null` = tous les salons). Ailleurs, `/bredele` reçoit un refus éphémère qui nomme le salon (`salonBredelePermis()`, avant toute réponse différée). Le salon de test est toujours permis.

**Avant-première** (avant la bascule de Kévina vers Alsace Commu) : `SERVEUR_AVANT_PREMIERE_ID` de `jeux/serveur.js` (Alsace Commu, ajouté à `AUTHORIZED_GUILD_IDS`). `jeux/api/discord.js` applique `refusAvantPremiere()` (`aiguillage.js`) après le contrôle de serveur, avant la phase d'ouverture :

- sur ce serveur, seule la route `bredele` répond ; toute autre interaction reçoit « 🔒 Ce jeu n'est pas encore ouvert. » (autocomplétion vide) ;
- sur les autres serveurs, `/bredele` et ses boutons sont refusés (« 🍪 Fortune Bredele n'est pas disponible sur ce serveur. »), sauf dans le salon de test ;
- `/aide` ne liste pas `/bredele`.

Le jour de la bascule : `SERVEUR_AVANT_PREMIERE_ID = null`. Les commandes étant enregistrées pour tous les serveurs, les autres commandes de Kévina restent visibles sur Alsace Commu pendant l'avant-première : les masquer dans Paramètres du serveur → Intégrations → Kévina.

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

Ces clés ne dépendent pas du serveur : un membre des deux serveurs n'ouvre qu'un bredele par jour. À garder hors de la purge des clés des jeux à la bascule.

Salon de test : tirage au hasard, rien n'est lu ni écrit (ouvrable sans limite).

## Fichiers

- `jeux/discord/routes/bredele.js` : route (commande et famille `bredele`, table d'aiguillage) ;
- `jeux/discord/handlers/bredele.js` : messages et appels Discord ;
- `jeux/services/bredele.js` : profil, tirage, Redis ;
- `jeux/data/bredele/messages.json` : textes.
