// Fonction Vercel des interactions Discord de Kévina (projet Vercel « kevina »,
// dossier racine jeux/). Architecture et règles identiques à
// api/discord/interactions.js de TrustRoyale (réponse type 5 avant tout
// await, runBackground).

import { BOT_JEUX_CONFIGURE } from "../env.js";
import {
  isAuthorizedGuild,
  readRawBody,
  verifyDiscordSignature,
  runBackground,
} from "@clash/commun/discordInteractions.js";
import { memoriserMessage, reponseRefus, verifierQuota } from "@clash/commun/quotasCommandes.js";
import { Redis } from "@upstash/redis";
// Routes chargées à la demande (table d'aiguillage) : une instance froide
// n'importe que la route de l'interaction reçue, pas toutes et leurs handlers.
import { blocPour, chargerRoute, estBoutonBoss, refusAvantPremiere, routesAEssayer } from "../discord/routes/aiguillage.js";
import { SERVEUR_AVANT_PREMIERE_ID } from "../serveur.js";
import { blocOuvert } from "../phase.js";
import { commandeRejouer } from "../discord/rejouerDuel.js";
import { avecSalon } from "../salonInteraction.js";

let _redis = null;
function getRedis() {
  if (!_redis) {
    _redis = new Redis({
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
      automaticDeserialization: false,
    });
  }
  return _redis;
}

export default async function handler(req, res) {
  // Tant que le bot des jeux n'est pas configuré, l'endpoint n'existe pas.
  if (!BOT_JEUX_CONFIGURE) return res.status(404).end();
  if (req.method !== "POST") return res.status(405).end();

  const rawBody = await readRawBody(req);

  // Signature vérifiée avant tout, y compris pour les PINGs (testé par Discord).
  if (
    !verifyDiscordSignature(
      req.headers["x-signature-ed25519"],
      req.headers["x-signature-timestamp"],
      rawBody,
      process.env.DISCORD_PUBLIC_KEY,
    )
  ) {
    return res.status(401).end("invalid request signature");
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return res.status(400).end("invalid json");
  }

  if (body.type === 1) return res.status(200).json({ type: 1 });

  // Seule exception hors serveur : les boutons du Boss, joués en MP (accès
  // vérifié par la qualification, voir jeux/services/boss.js)
  const mpBoss = !body.guild_id && estBoutonBoss(body);
  if (!mpBoss && !isAuthorizedGuild(body.guild_id)) {
    return res.status(200).json({
      type: 4,
      data: { content: "🚫 Ce serveur n'est pas autorisé à utiliser ce bot.", flags: 64 },
    });
  }

  // Avant-première de Fortune Bredele (jeux/serveur.js) : seul /bredele sur
  // son serveur, /bredele refusée ailleurs (sauf salon de test).
  const refus = refusAvantPremiere(body, SERVEUR_AVANT_PREMIERE_ID, process.env.DISCORD_CHANNEL_JEUX_TEST);
  if (refus) {
    if (body.type === 4) return res.status(200).json({ type: 8, data: { choices: [] } });
    return res.status(200).json({ type: 4, data: { content: refus, flags: 64 } });
  }

  // Phase d'ouverture (jeux/phase.js) : bloc fermé refusé, sauf dans le
  // salon de test (les maîtres du jeu préparent les phases suivantes).
  const bloc = blocPour(body);
  if (bloc && !blocOuvert(bloc) && body.channel_id !== process.env.DISCORD_CHANNEL_JEUX_TEST) {
    if (body.type === 4) return res.status(200).json({ type: 8, data: { choices: [] } });
    return res.status(200).json({ type: 4, data: { content: "🔒 Ce jeu n'est pas encore ouvert.", flags: 64 } });
  }

  // Quotas d'utilisation par jour (@clash/commun/quotasCommandes.js), seul
  // `await` admis avant la réponse : une requête Redis bornée à 800 ms. Le
  // bouton 🔁 Rejouer compte comme la commande du duel ; le salon de test
  // n'est pas limité. Premier lancement du jour d'une commande limitée à
  // tout le serveur : lien de son message mémorisé pour les refus suivants.
  let cleMessage = null;
  if (body.channel_id !== process.env.DISCORD_CHANNEL_JEUX_TEST) {
    const quota = await verifierQuota(commandeRejouer(body) ?? body, { redis: getRedis() });
    if (quota.refus) return res.status(200).json(reponseRefus(quota.refus));
    cleMessage = quota.cleMessage;
  }

  // Signature et serveur vérifiés avant tout import : la route visée par la
  // table d'abord, puis les autres dans l'ordre historique (repli). Salon
  // de l'interaction noté pour tout le traitement : rien de ce qui se joue
  // dans le salon de test ne compte au passeport (salonInteraction.js).
  return avecSalon(body.channel_id, async () => {
    for (const nom of routesAEssayer(body)) {
      const route = await chargerRoute(nom);
      await route(body, res);
      if (res.headersSent) {
        if (cleMessage) runBackground(() => memoriserMessage(body, cleMessage, { redis: getRedis() }));
        return;
      }
    }

    return res.status(400).json({ error: "Unsupported interaction type" });
  });
}
