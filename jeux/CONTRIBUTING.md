# 🎲 Jeux Discord : documentation développeurs

Point d'entrée de la documentation des jeux de Kévina : périmètre, routes Discord, conventions transverses, sondage, exceptions Clash Royale, jeux archivés. Les règles, barèmes, données, clés Redis, scripts et crons de chaque jeu sont dans `jeux/docs/` (un fichier par type, voir « Documentation par type de jeu »). **Avant de modifier une règle de jeu, consulter le document de son type** et le mettre à jour dans le même changement. Consignes de travail : [`jeux/AGENTS.md`](AGENTS.md).

Pour l'architecture commune (organisation du monorepo, endpoint Discord, `runBackground()`, règles critiques du bot, variables d'environnement), voir le [`CONTRIBUTING.md` racine](../CONTRIBUTING.md). Rappel : `jeux/` n'importe jamais `backend/`, `api/` ni `scripts/` ; uniquement ses fichiers et `@clash/commun` / `@clash/clash-royale` (ce dernier pour les seules exceptions listées dans « Exceptions Clash Royale »).

Sommaire : périmètre stabilisé · routes Discord · documentation par type de jeu · sondage public · noms des cartes · exceptions Clash Royale · jeux archivés et supprimés.

---

## Périmètre stabilisé

Kévina garde cette forme ; la liste ci-dessous est fermée.

| Type | Nombre | Jeux |
| ---- | ------ | ---- |
| Mini-jeux hebdomadaires | 10 (5 paires, un jeu par paire et par mois) | Synopsis éclaté / Trouve le film (Frame), Concept / Pêle-mêle, Zoom logo / Plat Pays, Trivia Geek / Intrus de l'inventaire, Sékoidon / Zoom truc |
| Duels à la demande | 9 | Blackjack Duel, Gobelet Duel, Bang!, Quatre à la suite, Punto, Frise, Potato, Petit Bac, Pendu |
| Jeux spéciaux sur 7 jours | 8 | Robinson, Blackjack, Jeu du Gobelet, Meow, Goblin Hunters, Mario Clash, Pont du Troll, Le Coffre |
| Jeu quotidien | 1 | Pile Poil |
| Passeport mensuel | 1 | 5 tampons, Boss de fin de saison |

- **Un nouveau jeu en remplace un existant du même type** (sauf exception décidée explicitement) : le remplacé passe dans « Jeux archivés et supprimés », ses résultats restent dans l'historique. Pour un mini-jeu hebdomadaire : `REMPLACEMENTS` de `jeux/services/refonte.js` (modèle : Sékoidon remplace le Trivia en janvier 2027).
- Tout jeu d'un type suit le fonctionnement commun de ce type (sections « fonctionnement commun » ci-dessous) : mêmes verrous de ping, même structure de messages, même convention de scripts et de crons ; une section de jeu ne décrit que ses écarts justifiés.

---

## Bot Discord : routes des jeux

Les jeux ont leur propre application Discord (« bot des jeux », Kévina), servie par `jeux/api/discord.js` sur le projet Vercel `kevina` (architecture commune, `runBackground()` et règles critiques : voir `CONTRIBUTING.md` racine). La logique propre à chaque jeu est dans `jeux/discord/handlers/`.

- **Projet Vercel `kevina`** : même dépôt, dossier racine `jeux/` (option « fichiers hors du dossier racine » activée pour `packages/`), configuration `jeux/vercel.json`, adresse `https://kevina-jeux.vercel.app`. Deux fonctions : `jeux/api/discord.js` (Interactions Endpoint URL `https://kevina-jeux.vercel.app/api/discord`, `maxDuration` 180 s) et `jeux/api/images.js` (routes `/api/<jeu>/…` de `jeux/server/imageRoutes.js`, `/api/health`). Région des fonctions : `fra1` (`regions` de `jeux/vercel.json`), au plus près de la base Upstash (Francfort, AWS `eu-central-1`) : chaque commande Redis est un aller-retour, ne jamais déplacer l'une sans l'autre. Images fixes servies depuis `jeux/public/images/`. Page d'accueil publique : `jeux/public/index.html` (+ `accueil.css`, `accueil.js`, avatar `kevina.png`), statique, à tenir à jour quand un jeu est ajouté, archivé ou change de jour ; l'heure des mini-jeux y est calculée en heure de Paris depuis l'heure UTC des crons (18h). Build ignoré si le commit ne touche ni `jeux/`, ni `packages/`, ni les `package*.json` racine.
- **Variables Vercel `kevina`** : `DISCORD_JEUX_TOKEN`, `DISCORD_JEUX_APP_ID`, `DISCORD_JEUX_PUBLIC_KEY`, `DISCORD_GUILD_ID`, `AUTHORIZED_GUILD_IDS`, `DISCORD_CHANNEL_JEUX_TEST`, `DISCORD_CHANNEL_JEUX_PUBLIC`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `BLOB_READ_WRITE_TOKEN` (même base Upstash et même stockage Blob que TrustRoyale). Toute nouvelle variable lue par le runtime des jeux s'y ajoute.
- **Séparé de TrustRoyale** : le projet `trustroyale` ne charge aucun fichier de `jeux/` ; ses anciennes URL d'images (`/images/<jeu>/…`, `/api/<jeu>/…`) redirigent vers `kevina-jeux.vercel.app` (`vercel.json` racine). Voir « Déploiements Vercel séparés » dans le `CONTRIBUTING.md` racine.

- **Identifiants** : `jeux/env.js`, importé en premier par `jeux/api/discord.js`, `jeux/api/images.js` et par chaque `jeux/scripts/*.js`, charge `./.env` puis substitue `DISCORD_JEUX_TOKEN` / `DISCORD_JEUX_APP_ID` / `DISCORD_JEUX_PUBLIC_KEY` à `DISCORD_TOKEN` / `DISCORD_APP_ID` / `DISCORD_PUBLIC_KEY`. Le code des jeux ne lit que les noms standards et agit donc au nom du bot des jeux. Sans `DISCORD_JEUX_*`, `jeux/api/discord.js` répond 404.
- **Workflows** : chaque workflow de jeu passe `DISCORD_JEUX_TOKEN` et `DISCORD_JEUX_APP_ID` (secrets GitHub) en plus de `DISCORD_TOKEN`.
- **Commandes** : `JEUX_COMMANDS` dans `scripts/registerCommands.js`, enregistrées sur le bot des jeux.
- **Appels Discord** : tout appel REST ou webhook d'interaction des handlers et scripts passe par `fetchDiscord()` (`@clash/commun/discordFetch.js`, même signature que `fetch`) : sur 429, attente de `retry_after` (corps JSON, sinon en-tête `Retry-After`, en secondes ; `global` met en pause les appels suivants de l'instance), au plus 2 réessais et 5 s d'attente cumulée ; les autres erreurs ne sont jamais réessayées. Exceptions : images téléchargées (Meow, Qui est-ce ?), `discordUsers.js` (réessai propre, concurrence limitée), scripts d'upload d'émojis et outils.
- ⚠️ Un bot ne peut ni modifier ni supprimer le message d'un autre bot : les boutons des anciens messages postés par TrustRoyale ne répondent plus.
- ⚠️ Émojis d'application (`<:nom:id>`) : propres à chaque application ; un émoji du bot TrustRoyale ne s'affiche pas dans un message du bot des jeux.

| Module                                | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jeux/discord/routes/miniJeux.js`     | Mini-jeux hebdomadaires (Frame, Synopsis éclaté, Concept, Pêle-mêle, Zoom truc, Zoom logo, Plat Pays, Trivia, Trivia Geek, Intrus), sondage d'idées, `/mini-jeux` (boutons « 🛂 Mon passeport », voir « Passeport mensuel », et « 📊 Stats », ce dernier calculé par `jeux/services/miniJeuxStats.js` depuis les archives des jeux ; ses assidus portent sur la saison précédente tant qu'une de ses manches court encore, 7 jours après sa publication), `/mini-jeux-history` (vainqueurs par saison, champion du Boss : voir « Boss de fin de saison ») |
| `jeux/discord/routes/jeuxSpeciaux.js` | Jeux spéciaux sur 7 jours (Blackjack, Gobelet, Robinson, Goblin Hunters, Mario Clash, Qui est-ce ? archivé, Meow, Pont du Troll, Le Coffre) et Pile Poil (jeu quotidien) |
| `jeux/discord/routes/duels.js`        | `/blackjack`, `/gobelet`, `/bang`, `/quatre`, `/punto`, `/frise`, `/potato`, `/bac`, `/pendu`, `/pendu-generator` et leurs boutons de duel (plus ceux de Mascarade, archivé, pour les parties en cours) |

| `jeux/discord/routes/boss.js`         | Boutons du Boss (`boss_*`), seule interaction admise hors serveur (MP) |

⚠️ Les `custom_id` et noms de commandes doivent rester disjoints de ceux des modules TrustRoyale : l'ordre des modules n'est pas un mécanisme de priorité.

### Table d'aiguillage (chargement des routes à la demande)

`jeux/api/discord.js` n'importe statiquement aucune route : après la signature et le contrôle de serveur (`AUTHORIZED_GUILD_IDS`, exception `estBoutonBoss()` hors serveur), il lit `jeux/discord/routes/aiguillage.js` (sans dépendance) et ne charge, par `import()` mis en cache dans l'instance, que la route de l'interaction : une instance froide évite ainsi les ~165 modules des 4 routes (dont `@resvg/resvg-js`). Chaque route envoie elle-même sa réponse (`type: 5`, `6`, `7` ou `9`) dès qu'elle reconnaît l'interaction ; l'import d'une seule route reste plus court que l'ancien import statique des 4.

- **Commandes slash** (`ROUTE_PAR_COMMANDE`, sur `data.name`) : `mini-jeux`, `mini-jeux-history` → `miniJeux` ; `blackjack`, `gobelet`, `bang`, `grille`, `quatre`, `punto`, `frise`, `potato`, `bac`, `pendu`, `pendu-generator` → `duels`.
- **Familles de `custom_id`** (`ROUTE_PAR_FAMILLE`, texte avant le premier `_` ou `:`, boutons, selects et modales) : `boss` → `boss` ; `frame`, `synopsis`, `platpays`, `concept`, `zoom`, `zoom2`, `pelemele`, `trivia`, `triviageek`, `intrus`, `sekoidon`, `minijeux`, `poll` → `miniJeux` ; `pilepoil`, `coffre`, `pont`, `blackjack`, `gobelet`, `robinson`, `goblinhunters`, `marioclash`, `quiestce`, `meow` → `jeuxSpeciaux` ; `blackjackduel`, `gobeletduel`, `grilleduel`, `quatreduel`, `puntoduel`, `friseduel`, `mascaradeduel`, `potatoduel`, `bacduel`, `penduduel` → `duels`. Une famille de jeu spécial et celle de son duel restent distinctes (`blackjack_` / `blackjackduel_`).
- **Règle** : tout nouveau nom de commande ou nouvelle famille de `custom_id` s'ajoute à la table dans le même changement. `aiguillage.test.js` le vérifie (commandes de `JEUX_COMMANDS`, familles reconnues par chaque route, familles émises par les handlers).
- **Repli** : une interaction absente de la table charge et essaie les routes dans l'ordre `boss`, `miniJeux`, `jeuxSpeciaux`, `duels` (ancien comportement) ; une interaction connue que sa route ne traite pas (bouton périmé) essaie ensuite les autres, puis reçoit 400. Un oubli dans la table ne coûte donc que le chargement des 4 routes.

---

## Documentation par type de jeu

| Fichier | Contenu |
| ------- | ------- |
| [`docs/mini-jeux.md`](docs/mini-jeux.md) | Mini-jeux hebdomadaires : fonctionnement commun (groupes, alternance, saison, Redis, images, récap), puis une section par jeu |
| [`docs/jeux-speciaux.md`](docs/jeux-speciaux.md) | Jeux spéciaux : fonctionnement commun, crons GitHub Actions, une section par jeu, Pile Poil (jeu quotidien) |
| [`docs/duels.md`](docs/duels.md) | Duels à la demande : fonctionnement commun, faces de dé, cartes de Punto, une section par duel |
| [`docs/passeport-boss.md`](docs/passeport-boss.md) | Passeport mensuel et Boss de fin de saison |

Une section citée ailleurs (« voir « Jeux spéciaux : fonctionnement commun » ») se trouve dans le fichier de son type.

---


## Sondage public (sondages natifs Discord)

Sondage ponctuel : chaque question devient un message séparé avec un **sondage natif Discord** (objet `poll`, API v10), qui gère seul vote et décompte (une seule question par poll).

### Format (`jeux/data/poll/poll.json`)

```json
{
  "questions": [
    {
      "id": "...",
      "type": "choice",
      "question": "...",
      "answers": ["...", "..."],
      "allowMultiselect": false,
      "durationHours": 168
    },
    { "id": "...", "type": "note", "question": "...", "durationHours": 168 }
  ]
}
```

- `choice` : réponses de `answers` (10 max).
- `note` : réponses `"1"` à `"5"` générées automatiquement.
- `freetext` : pas de poll possible ; message avec bouton « 💡 Proposer une idée » qui ouvre une Modal (`poll_idea`/`poll_idea_modal`, `jeux/discord/handlers/poll.js`).
- Défauts : `durationHours` 168, `allowMultiselect` false.

### Redis

- `poll:state` : `{ channelId, startedAt, messages: [{ questionId, question, type, channelId, messageId }] }`, sert uniquement à retrouver les messages pour `poll:reset`.
- `poll:ideas` : liste des idées `freetext` (`{ discordId, username, text, submittedAt }`).

### Scripts npm

| Commande                      | Effet                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `poll:test` / `:test:dry`     | Salon `DISCORD_CHANNEL_JEUX_TEST`, sans ping / aperçu console                    |
| `poll:test:force`             | Supprime les messages d'un sondage actif puis reposte                             |
| `poll:public` / `:public:dry` | Salon « Annonces » `DISCORD_CHANNEL_ANNONCES`, `@everyone` sur le premier message |
| `poll:status`                 | Idées soumises uniquement (les votes sont visibles dans Discord)                  |
| `poll:reset`                  | Supprime les messages postés (best-effort) et l'état. **Destructif**              |

Variables : `DISCORD_CHANNEL_JEUX_TEST`, `DISCORD_CHANNEL_ANNONCES`, `DISCORD_TOKEN`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`.

---

## Noms français des cartes (`jeux/data/cardNames.json`)

Source de vérité anglais ↔ français des cartes Clash Royale (exception, voir « Exceptions Clash Royale »), lue par Qui est-ce ? et Mascarade (archivés). Un objet par carte : `cardKey` (nom anglais exact de l'API, `fetchCards()`), `rarity`, `fr`, et selon les jeux `sound`, `elixir`, `hp`, `damage`, `range`, `type`, `family`.

- **Édité à la main**. Les scripts d'enrichissement (usage ponctuel) n'ajoutent que les champs absents et ne réécrivent jamais une entrée existante (sauf `--force` explicite) :
  - `jeux/scripts/generateCardNames.js` : ajoute les cartes manquantes ; `fr` résolu via les liens interlangues du wiki Fandom FR (vérifiés dans les deux sens). `fr: null` = à compléter à la main (liste en fin d'exécution). Toute valeur automatique est à relire.
  - `jeux/scripts/tagCards.js` (`--dry-run`, `--force` pour `type`/`family`) : `type` ∈ `troop|flying|spell|building` (préfixe d'id officiel `26` troupe, `27` bâtiment, `28` sort, puis liste de volants), `family` ∈ `goblin|skeleton|human|minion|null` ; complète `elixir` depuis l'API (sauf Miroir, coût variable).
  - `jeux/scripts/generateCardStats.js` : stats de combat (`elixir`, `hp`, `damage`, `range`) des troupes, lues par Qui est-ce ?.

---

## Exceptions Clash Royale

Kévina est conçue pour tourner sur n'importe quel serveur : aucune référence à Clash Royale (données, API, images de cartes, `@clash/clash-royale`) hors des exceptions ci-dessous, à tenir à jour. Tout nouveau jeu est sans lien avec Clash Royale.

- **Trivia** (`jeux/data/triviaclash/trivia-clash.json`) : thème Clash Royale, joué dans le groupe 🧐 Curiosités jusqu'en décembre 2026, remplacé par Sékoidon ensuite.
- **Mario Clash** : thème et nom seulement (aucune image ni donnée de carte).
- **Jeux archivés** Mascarade et Qui est-ce ? : images de cartes (`@clash/clash-royale/cardImage.js`) et `cardNames.json`.
- **Scripts de catalogue** (usage ponctuel, API Clash Royale via `@clash/clash-royale/clashApi.js`) : `generateCardNames.js`, `tagCards.js`, `generateCardStats.js` (`cardNames.json`).
- **Culture générale** : quelques entrées isolées de catalogues (Frise : sortie de Clash Royale ; Zoom logo : Supercell ; Intrus : un coffre Clash Royale).

Vérification : `rg -i "clash|royale|élixir|supercell" jeux/` ne doit renvoyer que ces exceptions (et le préfixe de paquet `@clash/`).

---

## Jeux archivés et supprimés

### Jeux archivés (code conservé)

- **Qui est-ce ?** (jeu spécial) : `archived: true` dans `SPECIAL_GAMES` (`jeux/discord/handlers/minijeux.js`), ignoré par `/mini-jeux` même si un état traîne ; `schedule` commenté dans `.github/workflows/quiestce.yml` (seul `workflow_dispatch` reste). Ses manches restent dans `/mini-jeux-history` et le bouton « 📊 Stats ». **Pour relancer** : décommenter le `schedule`, retirer `archived: true`, `npm run quiestce:reset`, puis lancement manuel (`workflow_dispatch`).
- **Mascarade** (duel) : absent de `JEUX_COMMANDS` et de la liste de `scripts/registerCommands.js` (la commande disparaît de Discord au prochain enregistrement), de `DUEL_COMMANDS` (`/mini-jeux`), de `QUETES_DU_MOIS` (passeport) et du sondage `poll.json`. Code, route des boutons (parties en cours ; plus de route pour la commande `/mascarade`), tests et outils conservés. **Pour relancer** : rajouter la commande (nom dans `JEUX_COMMANDS` et définition, description de 100 caractères au plus) et son routage dans `jeux/discord/routes/duels.js` (`handleMascaradeCommand` / `handleMascaradePvpCommand` après le contrôle du rôle), la ligne de `AGENTS.md` et de `DUEL_COMMANDS`, puis réenregistrer les commandes.

### Jeux supprimés (code retiré)

Tamagotchi, Boss Raid, l'ancien Bang! (sans rapport avec le duel Bang!) et le Quiz (jeux spéciaux), Anagram, Palette, La Juste Carte et Blind Royale (mini-jeux hebdomadaires), Six et Tourneboule (duels) : code, données, images, workflows et scripts supprimés. Règles, barèmes et clés Redis : historique git (`jeux/CONTRIBUTING.md` avant le 25/11/2026).

- Leurs clés Redis restent en place, rien n'est purgé. Les résultats des 4 mini-jeux hebdomadaires restent dans `/mini-jeux-history` et le bouton « 📊 Stats » : `jeux/services/archivesJeuxSupprimes.js` relit seulement `<jeu>:archived:<seasonId>` (`anagram`, `palette`, `blindroyale`, `lajustecarte`), ainsi que les manches du Quiz (`quiz:manches`, `listQuizManches()`, score de manche `score`). Aucune partie de l'ancien Bang!, de Tamagotchi ni Boss Raid n'avait de classement archivé exploitable.
- Les avatars « clay » (`jeux/data/avatars/`, Blob `avatars/clay-XX.png`) servent au Pont du Troll, à Qui est-ce ? et à `avatarsDiscord.js`.
