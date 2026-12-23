# AGENTS.md : Kévina (bot des jeux)

Complète le `AGENTS.md` racine pour tout travail dans `jeux/`. Source de vérité : `jeux/CONTRIBUTING.md` (périmètre, routes, conventions transverses) et un fichier par type de jeu dans `jeux/docs/` (`mini-jeux.md`, `jeux-speciaux.md`, `duels.md`, `passeport-boss.md`) : règles, barèmes, clés Redis, scripts et crons. À lire avant de modifier un jeu, à mettre à jour dans le même changement ; état actuel seulement, pas d'historique daté.

## Périmètre fermé

11 mini-jeux hebdomadaires (5 paires en alternance mensuelle, plus Cache-cache le jeudi, hors paires), 9 duels, 5 jeux spéciaux sur 7 jours, 1 jeu quotidien (Pokédex), passeport mensuel avec Boss. Liste : `jeux/CONTRIBUTING.md`, « Périmètre stabilisé ».

- Ne jamais proposer un jeu en plus : une idée de jeu en **remplace** un du même type (sauf exception décidée par l'utilisateur).
- Tout jeu suit le fonctionnement commun de son type (mêmes verrous, mêmes textes, mêmes scripts) ; un écart se justifie dans la section du jeu.
- Proposer une idée ou un thème d'abord, simuler l'équilibrage seulement après choix.

## Indépendance

- `jeux/` n'importe jamais `backend/`, `api/`, `scripts/` : seulement ses fichiers, `@clash/commun` et `@clash/clash-royale` (exceptions listées dans « Exceptions Clash Royale »).
- Aucun thème Clash Royale imposé dans un nouveau contenu (simple bonus) : Kévina doit pouvoir tourner sur un autre serveur.
- Déploiement : projet Vercel `kevina` (racine `jeux/`), automatique au push sur `main`. Jamais de constante pointant sur un dossier de `jeux/data/` (bundle gonflé) ; assets lourds dans Vercel Blob.

## Publication et ping : règles absolues

- **Jamais de post Discord réel sans ordre explicite** (« publie ») ; lever un obstacle n'est pas un feu vert. Tests : `npm test` (faux Redis), `:test:dry`, `--dry-run`.
- **Jamais de ping en test** : `NO_PING = --no-ping || !PUBLIC` dans chaque script et `if (!isPublic) noPing = true;` en tête de chaque fonction de publication, plus un test qui le vérifie. Jamais d'import d'un script de publication dans un test, jamais `node --test` nu.
- Salons : `DISCORD_CHANNEL_JEUX_TEST` / `DISCORD_CHANNEL_JEUX_PUBLIC` pour tous les jeux, aucune variable de salon dédiée.
- Jeu spécial : toujours un jour d'annonce (ou d'inscription) avant le Jour 1.

## Crons

- Jeux spéciaux, Pokédex et Boss : de 7:02 à 7:14 UTC, une minute paire distincte chacun (second passage quotidien éventuel l'après-midi : Pont du Troll 13:04, Carte au trésor 17:04). Mini-jeux hebdomadaires : de 18:02 à 18:12 UTC, une minute par groupe. Jamais d'heure ronde, jamais deux crons sur la même minute.
- Les heures montrées aux joueurs sont calculées en heure de Paris (été/hiver) depuis l'heure UTC du cron, jamais écrites en dur.

## Textes joueurs

- Français, tutoiement, minimalistes : aucune précision superflue.
- Pas de tiret cadratin « — » comme séparateur : parenthèses, « : » ou virgule. `…` plutôt que `...`.
- En public, toujours le pseudo, jamais un prénom.
- Classements : rang ex aequo (`rangExAequo()`) écrit `${rang}\\.` (sinon Discord renumérote la liste).
- Compte-rendus de partie pour Discord : listes, jamais de tableau markdown ; tendances et faits marquants, pas de déroulé jour par jour.
- Bang! = 💣, jamais 🔫.
- Descriptions de commandes slash ≤ 100 caractères : les compter par script avant de livrer.

## Images

- Lisibles à 360 px de large : aucun texte sous 24 px sur une image de 600 px.
- Rendu resvg : polices embarquées obligatoires (`readGameFontPaths()`), sinon texte invisible sur Vercel.
- Ouvrir chaque image générée avec `open` (Aperçu) pour la montrer : VSCode ne l'affiche pas.

## Performance

- Redis Upstash facturé à la commande : pas d'`await` Redis dans une boucle sur les joueurs (pipeline, `MGET`, `Promise.all`), pas de `HGETALL` d'un gros hash sur un chemin de clic fréquent, pas de `SCAN` sur un clic, TTL sur toute clé par joueur et par manche.
- Interaction Discord : `type: 5` avant tout `await` (sauf le contrôle des quotas, « Quotas des commandes » de `CONTRIBUTING.md`), travail dans `runBackground()`.
- Appels Discord par `fetchDiscord()` (`@clash/commun/discordFetch.js`, réessai sur 429), jamais `fetch` nu.
- Compteur d'un message public mis à jour au clic : compteurs Redis (`HLEN`, `SCARD`), jamais la relecture des parties, et PATCH limité (`SET … NX EX 30`), comme Le Coffre et le Pokédex.

## Commandes de Kévina

| Commande | Description |
| --- | --- |
| `/kevina` | Jeux en cours, « 🛂 Mon passeport », « 📊 Stats » |
| `/kevina-champions` | Champions et finalistes du Boss de chaque mois |
| `/aide` | Liste des commandes de Kévina (éphémère) |
| `/pokemon vitrine [favori:Pokémon]` / `/pokemon classement` / `/pokemon skins` | Pokédex (sous-commandes, réponses publiques) : `vitrine` du joueur (titre, 5 plus rares, badges, rang, série, doubles), `favori` choisit son Pokémon favori (autocomplétion) ; `classement` complet du dernier jour complet ; `skins` : galerie permanente des skins (premier détenteur de chaque skin) |
| `/blackjack adversaire:bot\|1v1` | Blackjack Duel contre le Croupier ou à 2 joueurs, inscrits (à défaut rôle MINI-JEUX) |
| `/gobelet adversaire:bot\|1v1` | Gobelet Duel en solo ou à 2 joueurs, inscrits (à défaut rôle MINI-JEUX) |
| `/bang adversaire:bot\|1v1` | Bang! contre Kévina (plateau suivi dans le salon) ou 1v1, inscrits (à défaut rôle MINI-JEUX) |
| `/quatre adversaire:bot\|1v1` | Quatre à la suite contre Kévina ou 1v1, inscrits (à défaut rôle MINI-JEUX) |
| `/punto adversaire:bot\|1v1` | Punto (aligner 4 tuiles de même couleur) contre Kévina ou 1v1, inscrits (à défaut rôle MINI-JEUX) |
| `/frise adversaire:bot\|1v1` | Frise (classer des événements par année, premier à vider sa main) contre Kévina ou 1v1, inscrits (à défaut rôle MINI-JEUX) |
| `/potato adversaire:bot\|1v1` | Potato (patate chaude à température secrète, premier à 2 manches) contre Kévina ou 1v1, inscrits (à défaut rôle MINI-JEUX) |
| `/bac adversaire:bot\|1v1 [difficulte:normal\|difficile]` | Petit Bac (8 manches, un thème et une lettre, 1 minute) contre Kévina ou 1v1, inscrits (à défaut rôle MINI-JEUX) |
| `/pendu mode:solo\|1v1` | Pendu seul ou en 1v1 sur le même mot, inscrits (à défaut rôle MINI-JEUX) |
| `/pendu-generator mot resultat:gagne\|perdu\|temps` | Image de fin du Pendu avec le mot choisi, inscrits (à défaut rôle MINI-JEUX) |

Définitions : `JEUX_COMMANDS` dans `scripts/registerCommands.js`. Toute commande ajoutée ou retirée se reporte dans `/aide` (`jeux/discord/handlers/aide.js`, test `aide.test.js`).
