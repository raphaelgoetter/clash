// ============================================================
// bredele.js (route) — Fortune Bredele : commande /bredele et boutons
// bredele_choix et bredele_regles. Route légère (l'image du Ticket d'Or
// n'est chargée qu'à sa découverte) : chargée seule par une instance
// froide. Règles : jeux/docs/bredele.md.
// ============================================================

import {
  buildDiscordWebhookUrl,
  runBackground,
} from "@clash/commun/discordInteractions.js";
import { SALON_BREDELE_ID } from "../../serveur.js";
import {
  handleBredeleChoix,
  handleBredeleCommande,
  handleBredeleRegles,
} from "../handlers/bredele.js";

const prive = (content) => ({
  type: 4,
  data: { content, flags: 64, allowed_mentions: { parse: [] } },
});

// Salon permis : celui de SALON_BREDELE_ID (partout si null) et le salon de test
export const salonBredelePermis = (channelId) =>
  !SALON_BREDELE_ID ||
  channelId === SALON_BREDELE_ID ||
  channelId === process.env.DISCORD_CHANNEL_JEUX_TEST;

export async function routeBredele(body, res) {
  if (body.type === 2 && body.data?.name === "bredele") {
    if (!salonBredelePermis(body.channel_id)) {
      return res
        .status(200)
        .json(
          prive(`🍪 Les bredele se dégustent dans <#${SALON_BREDELE_ID}>.`),
        );
    }
    // Réponse publique différée : la boîte remplace « Kévina réfléchit… »
    res.status(200).json({ type: 5 });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleBredeleCommande(webhookUrl, body));
    return;
  }

  // Règles : ouvertes à tous, réponse éphémère
  if (body.type === 3 && body.data?.custom_id === "bredele_regles") {
    res.status(200).json({ type: 5, data: { flags: 64 } });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleBredeleRegles(webhookUrl));
    return;
  }

  if (
    body.type === 3 &&
    typeof body.data?.custom_id === "string" &&
    body.data.custom_id.startsWith("bredele_choix:")
  ) {
    const proprietaire = body.data.custom_id.split(":")[1];
    const joueur = body.member?.user?.id ?? body.user?.id;
    if (joueur !== proprietaire) {
      return res
        .status(200)
        .json(
          prive(
            `🍪 Cette boîte est à <@${proprietaire}>. Ouvre la tienne avec /bredele.`,
          ),
        );
    }
    res.status(200).json({ type: 6 });
    const webhookUrl = buildDiscordWebhookUrl(body);
    runBackground(() => handleBredeleChoix(webhookUrl, body));
  }
}
