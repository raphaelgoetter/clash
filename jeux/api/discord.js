// Fonction Vercel des interactions Discord de Kévina (projet Vercel « kevina »,
// dossier racine jeux/). Architecture et règles identiques à
// api/discord/interactions.js de TrustRoyale (réponse type 5 avant tout
// await, runBackground).

import { BOT_JEUX_CONFIGURE } from "../env.js";
import {
  isAuthorizedGuild,
  readRawBody,
  verifyDiscordSignature,
} from "@clash/commun/discordInteractions.js";
// Routes chargées à la demande (table d'aiguillage) : une instance froide
// n'importe que la route de l'interaction reçue, pas les 4 et leurs handlers.
import { chargerRoute, estBoutonBoss, routesAEssayer } from "../discord/routes/aiguillage.js";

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

  // Signature et serveur vérifiés avant tout import : la route visée par la
  // table d'abord, puis les autres dans l'ordre historique (repli).
  for (const nom of routesAEssayer(body)) {
    const route = await chargerRoute(nom);
    await route(body, res);
    if (res.headersSent) return;
  }

  return res.status(400).json({ error: "Unsupported interaction type" });
}
