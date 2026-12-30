// ============================================================
// manchePrecedente.js — Bouton « ⏮️ Manche précédente » des mini-jeux
// hebdomadaires : réponse éphémère avec la solution de la manche d'avant et
// le résultat du joueur, sans rien ajouter au post public.
//
// custom_id `<jeu>_precedente` sans gameId : le bouton lit toujours l'état
// COURANT (le post d'une manche est supprimé à la manche suivante).
// Recherche de la manche : jeux/services/manchePrecedente.js.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import { nomSaison } from "../../services/saison.js";
import { trouverManchePrecedente, lireResultatArchive, lireTrouveurs } from "../../services/manchePrecedente.js";

export const SUFFIXE_MANCHE_PRECEDENTE = "_precedente";

// Pseudos cités avant « et X autres ».
export const MAX_TROUVEURS_CITES = 20;

/** Bouton à ajouter aux composants du post de la manche. */
export function boutonManchePrecedente(jeu) {
  return { type: 2, style: 2, label: "⏮️ Manche précédente", custom_id: `${jeu}${SUFFIXE_MANCHE_PRECEDENTE}` };
}

/** Ligne du résultat du joueur d'après son résultat archivé (ou null). Pure. */
export function ligneResultat(resultat) {
  const score = Number(resultat?.score) || 0;
  return score > 0 ? `✅ Tu avais trouvé (${score} pt${score > 1 ? "s" : ""}).` : "Tu n'avais pas trouvé.";
}

/**
 * Ligne des joueurs ayant trouvé (déjà triés), `trouve` = verbe à
 * l'imparfait sans le sujet (« avait trouvé »). Pure.
 */
export function ligneTrouveurs(trouveurs, trouve = "avait trouvé") {
  const n = trouveurs.length;
  if (n === 0) return `👥 Personne n'${trouve}.`;
  const cites = trouveurs.slice(0, MAX_TROUVEURS_CITES).map((t) => t.pseudo);
  const reste = n - cites.length;
  const liste = reste > 0 ? `${cites.join(", ")} et ${reste} autre${reste > 1 ? "s" : ""}` : cites.join(", ");
  const verbe = n > 1 ? trouve.replace(/^avait/, "avaient") : trouve;
  return `👥 ${n} joueur${n > 1 ? "s" : ""} ${verbe} : ${liste}.`;
}

/** Embed éphémère. Pure. */
export function construireEmbedManchePrecedente({ nom, couleur, seasonId, seasonManche, lignes, image = null }) {
  const embed = {
    title: `⏮️ ${nom} : manche précédente`,
    description: [`**${nomSaison(seasonId)} · Manche ${seasonManche}**`, "", ...lignes].join("\n"),
    color: couleur,
  };
  if (image) embed.image = { url: image };
  return embed;
}

/**
 * Description par défaut : la réponse et le résultat du joueur.
 * `reponse(gameId)` → texte ou null ; `image(gameId)` → URL ou null.
 */
export function decrireParReponse({ prefixe, reponse, image = null }) {
  return async ({ seasonId, gameId }, discordId) => {
    const [texte, resultat] = await Promise.all([
      reponse(gameId),
      lireResultatArchive(prefixe, seasonId, gameId, discordId),
    ]);
    if (!texte) return null;
    return { lignes: [`Réponse : **${texte}**`, ligneResultat(resultat)], image: image?.(gameId) ?? null };
  };
}

/**
 * Crée le handler du bouton d'un jeu.
 * `decrire({ seasonId, gameId, seasonManche }, discordId)` → `{ lignes, image? }`
 * ou null si la manche est introuvable dans le catalogue. Les joueurs ayant
 * trouvé sont ajoutés en dernière ligne (`trouve` : voir ligneTrouveurs ;
 * `parScore` : par score décroissant plutôt que du plus rapide au plus lent).
 */
export function creerHandlerManchePrecedente({ prefixe, nom, couleur, readState, decrire, trouve, parScore = false }) {
  return async function handleManchePrecedente(webhookUrl, discordId) {
    let payload;
    try {
      const precedente = await trouverManchePrecedente(prefixe, await readState());
      const [detail, trouveurs] = precedente
        ? await Promise.all([
            decrire(precedente, discordId),
            lireTrouveurs(prefixe, precedente.seasonId, precedente.gameId, { parScore }),
          ])
        : [null, []];
      payload = detail
        ? {
            embeds: [
              construireEmbedManchePrecedente({
                nom,
                couleur,
                ...precedente,
                ...detail,
                lignes: [...detail.lignes, ligneTrouveurs(trouveurs, trouve)],
              }),
            ],
          }
        : { content: "Pas encore de manche précédente." };
    } catch (err) {
      console.error(`[${nom}] Échec manche précédente:`, err.message);
      payload = { content: `⚠️ ${err.message}` };
    }
    if (!webhookUrl) return;
    try {
      await fetchDiscord(`${webhookUrl}/messages/@original`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.error(`[${nom}] Échec PATCH manche précédente:`, err.message);
    }
  };
}
