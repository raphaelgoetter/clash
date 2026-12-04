// ============================================================
// miniJeuxChampions.js — Handler Discord pour /mini-jeux-champions :
// palmarès des Boss de fin de saison (champions et finalistes de chaque
// mois), précédé du Boss en cours s'il y en a un.
// ============================================================

import { fetchDiscord } from "@clash/commun/discordFetch.js";
import { resolveDisplayName } from "@clash/commun/discordUsers.js";
import { BOSS_JEUX, bossEnCours, lirePalmares } from "../../services/boss.js";
import { getSeasonBoundsById, libelleMoisAnnee } from "../../services/saison.js";

const BOSS_COLOR = 0x8e44ad; // même couleur que les annonces du Boss

const nomJeu = (jeu) => BOSS_JEUX[jeu]?.nom ?? jeu;
const mois = (seasonId) => libelleMoisAnnee(getSeasonBoundsById(seasonId).start);
const noms = (joueurs) => Promise.all(joueurs.map((j) => resolveDisplayName(j.discordId, j.pseudo)));

/** Pure : description de l'embed, blocs du plus récent au plus ancien,
 * coupée avant la limite d'une description (4096). */
export function construireDescription(blocs) {
  let description = "";
  for (const bloc of blocs) {
    const suite = description ? `${description}\n\n${bloc}` : bloc;
    if (suite.length > 4096) break;
    description = suite;
  }
  return description;
}

/** Pure : bloc d'un Boss clos (noms déjà résolus). */
export function blocPalmares({ seasonId, jeu }, champions, finalistes) {
  return [
    `### ${mois(seasonId)} (${nomJeu(jeu)})`,
    champions.length ? `👑 ${champions.map((n) => `**${n}**`).join(" / ")}` : "🐉 Kévina invaincue",
    ...(finalistes.length ? [`Finalistes : ${finalistes.join(", ")}`] : []),
  ].join("\n");
}

/** Pure : bloc du Boss en cours (qualifiés déjà résolus). */
export function blocEnCours(boss, qualifies) {
  const fin = Math.floor(new Date(boss.clotureAt).getTime() / 1000);
  return [
    `### ${mois(boss.seasonId)} (${nomJeu(boss.jeu)})`,
    `⏳ En cours jusqu'au <t:${fin}:f>`,
    `Finalistes : ${qualifies.join(", ")}`,
  ].join("\n");
}

export async function handleMiniJeuxChampions(webhookUrl, now = new Date()) {
  try {
    const [enCours, palmares] = await Promise.all([bossEnCours(now), lirePalmares()]);
    const blocs = [];
    if (enCours?.qualifies?.length) {
      blocs.push(blocEnCours(enCours, await noms(enCours.qualifies.map((discordId) => ({ discordId })))));
    }
    for (const entree of palmares) {
      blocs.push(blocPalmares(entree, await noms(entree.champions), await noms(entree.finalistes)));
    }
    const embed = {
      title: "👑 Champions des mini-jeux",
      color: BOSS_COLOR,
      description: construireDescription(blocs) || "Aucun champion pour l'instant.",
    };
    await fetchDiscord(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ embeds: [embed], allowed_mentions: { parse: [] } }),
    });
  } catch (err) {
    await fetchDiscord(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: `⚠️ Erreur : ${err.message}`, flags: 64 }),
    }).catch(() => {});
  }
}
