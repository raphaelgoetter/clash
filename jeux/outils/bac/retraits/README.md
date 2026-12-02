# Retraits des mots de Kévina au Petit Bac

Un fichier par thème (`<thème>.txt`, même identifiant que `jeux/data/bac/<thème>.json`), un mot par ligne, lignes commençant par `#` ignorées. Chaque mot est recopié **exactement** depuis la liste `kevina` (accents, majuscules, nom complet pour les personnes) : « Jerome » ne retire pas « Jérôme ». Un retrait introuvable est signalé à la génération complète. Chaque mot est retiré de la liste `kevina` du thème : Kévina ne le répond plus, mais il reste **accepté** pour les joueurs (liste `mots` inchangée).

Kévina ne doit répondre que des mots qu'un joueur néophyte reconnaît aussitôt comme appartenant au thème. On retire, pour les noms communs :

- l'argot et le familier (« clébard », « caoua ») ;
- les faux amis, dont le sens courant n'est pas dans le thème (« bouquin » parmi les animaux, « cafetière » parmi les métiers) ;
- les mots vulgaires ou injurieux ;
- les catégories génériques (« insecte », « légume ») ;
- les mots trop rares pour le public (« felouque », « silambam »).

Pour les noms propres :

- les noms hors du thème (Donald Trump parmi les acteurs, Mao Zedong parmi les écrivains, un groupe industriel parmi les marques automobiles) ;
- les libellés mal formés ou génériques (« Adam in Islam », « harpies ») ;
- les noms inconnus du public français, quand c'est net (fromages étrangers confidentiels, vedettes locales) ; pas de tri à l'œil des longues listes de personnes (écrivains, scientifiques).

Après modification : `node jeux/outils/bac/genererListes.mjs --retraits` applique les retraits aux listes existantes, sans rien télécharger. `jeux/outils/bac/retraits.test.js` vérifie qu'aucun mot retiré ne reste chez Kévina.
