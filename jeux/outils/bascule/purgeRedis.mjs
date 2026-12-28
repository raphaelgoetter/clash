// Remise à zéro des clés Redis des jeux de Kévina, le jour de la bascule
// vers un autre serveur. TrustRoyale (même base), les compteurs de quotas,
// Fortune Bredele et les mots validés du Petit Bac sont gardés ; une clé de
// préfixe inconnu n'est jamais effacée, seulement signalée. Classement :
// purgeJeux.js (même dossier).
//
// Usage :
//   node --env-file=.env jeux/outils/bascule/purgeRedis.mjs            — aperçu, n'efface rien
//   node --env-file=.env jeux/outils/bascule/purgeRedis.mjs --ecrire   — efface les clés des jeux

import { Redis } from "@upstash/redis";
import { purgerJeux } from "./purgeJeux.js";

const ecrire = process.argv.includes("--ecrire");
const redis = Redis.isFake
  ? new Redis()
  : new Redis({
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
      automaticDeserialization: false,
    });

const { garder, effacer, inconnue, resume, effacees } = await purgerJeux(
  redis,
  { ecrire },
);

const afficher = (titre, liste, parPrefixe) => {
  console.log(`\n${titre} : ${liste.length} clé(s)`);
  for (const [prefixe, n] of Object.entries(parPrefixe))
    console.log(`  ${prefixe} : ${n}`);
};
afficher("Gardées", garder, resume.garder);
afficher(ecrire ? "Effacées" : "À effacer", effacer, resume.effacer);
afficher("Préfixe inconnu (gardées, à vérifier)", inconnue, resume.inconnue);
for (const cle of inconnue) console.log(`    ${cle}`);

console.log(
  ecrire
    ? `\n${effacees} clé(s) effacée(s).`
    : "\nAperçu seulement : relancer avec --ecrire pour effacer les clés des jeux.",
);
