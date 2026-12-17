// ============================================================
// quotasCommandes.js : nombre d'utilisations par jour des commandes slash
// de TrustRoyale et de Kévina, pour maîtriser le CPU Vercel (quota Hobby
// partagé par les deux projets) et le bruit dans les salons.
//
// Compteur Redis par jour (heure de Paris) : `quota:<cle>:<AAAA-MM-JJ>`
// pour une limite commune à tout le serveur, suivi de `:<discordId>` pour une
// limite par joueur. Le staff suit les mêmes limites. Pour une limite de
// serveur, `…:message` garde le lien du message du jour, donné dans le refus. Une commande absente
// de la table n'est pas limitée. Règles : CONTRIBUTING.md, « Quotas des
// commandes ».
// ============================================================

import { fetchDiscord } from "./discordFetch.js";

const PAR_JOUEUR = (max) => ({ portee: "joueur", max });
const SERVEUR_1 = { portee: "serveur", max: 1 };

// Nom de commande (ou « commande sous-commande ») → limite. `cle` : compteur
// partagé entre plusieurs noms (alias d'une même commande).
export const QUOTAS = {
  // Images à la demande : 1 par joueur et par jour
  "matchup-gdc": PAR_JOUEUR(1),
  "pokemon vitrine": PAR_JOUEUR(1),
  "pendu-generator": PAR_JOUEUR(1),
  // Un seul affichage par jour pour tout le serveur
  "pokemon classement": SERVEUR_1,
  "pokemon skins": SERVEUR_1,
  "mini-jeux": SERVEUR_1,
  "mini-jeux-champions": SERVEUR_1,
  // Duels : 10 parties lancées par joueur et par jour, par duel (commande ou
  // bouton 🔁 Rejouer)
  blackjack: PAR_JOUEUR(10),
  gobelet: PAR_JOUEUR(10),
  bang: PAR_JOUEUR(10),
  grille: { ...PAR_JOUEUR(10), cle: "bang" },
  quatre: PAR_JOUEUR(10),
  punto: PAR_JOUEUR(10),
  frise: PAR_JOUEUR(10),
  potato: PAR_JOUEUR(10),
  bac: PAR_JOUEUR(10),
  pendu: PAR_JOUEUR(10),
  // TrustRoyale : analyses de clan et fiches joueur, 10 par joueur et par jour
  "stats-clan": PAR_JOUEUR(10),
  "combats-clan": PAR_JOUEUR(10),
  "trust-clan": PAR_JOUEUR(10),
  promote: PAR_JOUEUR(10),
  demote: PAR_JOUEUR(10),
  fail: PAR_JOUEUR(10),
  chelem: PAR_JOUEUR(10),
  "discord-check": PAR_JOUEUR(10),
  compare: PAR_JOUEUR(10),
  "top-clans": PAR_JOUEUR(10),
  "top-players": PAR_JOUEUR(10),
  recap: PAR_JOUEUR(10),
  family: PAR_JOUEUR(10),
  clan: PAR_JOUEUR(10),
  "champion-history": PAR_JOUEUR(10),
  multi: PAR_JOUEUR(10),
  stats: PAR_JOUEUR(10),
  matchup: PAR_JOUEUR(10),
  combats: PAR_JOUEUR(10),
  collection: PAR_JOUEUR(10),
};

// Compteurs gardés deux jours (le jour suivant reste couvert quel que soit
// le décalage horaire)
const TTL_SECONDES = 2 * 24 * 60 * 60;
// Au-delà, la commande passe sans contrôle : la réponse à Discord doit
// partir dans les 3 s
const DELAI_MAX_MS = 800;

// Jour calendaire à Paris, « AAAA-MM-JJ »
export function jourParis(now = Date.now()) {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date(now));
}

// Nom de la commande slash d'une interaction, avec sa sous-commande s'il y en
// a une (« pokemon skins ») ; `/pokemon` sans sous-commande = vitrine.
export function nomCommande(body) {
  if (body?.type !== 2) return null;
  const nom = body.data?.name;
  if (!nom) return null;
  const [sous] = body.data?.options ?? [];
  if (sous?.type === 1) return `${nom} ${sous.name}`;
  if (nom === "pokemon") return "pokemon vitrine";
  return nom;
}

// Limite et clé Redis du jour d'une interaction, ou null si elle n'est pas
// limitée
export function quotaDe(body, now = Date.now()) {
  const nom = nomCommande(body);
  const regle = nom ? QUOTAS[nom] : null;
  if (!regle) return null;
  const jour = jourParis(now);
  const base = `quota:${regle.cle ?? nom.replace(" ", ":")}:${jour}`;
  if (regle.portee === "serveur") return { nom, ...regle, cle: base };
  const discordId = body.member?.user?.id ?? body.user?.id;
  if (!discordId) return null;
  return { nom, ...regle, cle: `${base}:${discordId}` };
}

// Clé Redis du lien du message du jour d'une limite de serveur
const cleMessage = (quota) => `${quota.cle}:message`;

// Message éphémère de refus (affiché au joueur seul) ; `lien` : message du
// jour, pour une limite de serveur
export function messageRefus({ nom, portee, max }, lien = null) {
  const commande = `\`/${nom}\``;
  if (portee === "serveur") {
    const message = lien ? ` Le message du jour : ${lien}` : "";
    return `⏳ ${commande} a déjà été lancée aujourd'hui sur le serveur. Réessaie demain.${message}`;
  }
  const limite = max === 1 ? "une fois par jour" : `${max} fois par jour`;
  return `⏳ Tu as atteint la limite de ${commande} pour aujourd'hui (${limite}). Réessaie demain.`;
}

/**
 * Compte une utilisation de la commande et dit si elle est autorisée.
 * Une seule requête Upstash (pipeline INCR + EXPIRE, + GET du lien du message
 * du jour pour une limite de serveur). Redis lent ou en erreur : la commande
 * passe (mieux vaut une image de trop qu'un bot muet).
 *
 * @param {object} body           interaction Discord (commande slash)
 * @param {object} opts
 * @param {object} opts.redis     client @upstash/redis
 * @param {number} [opts.now]     horodatage (tests)
 * @param {number} [opts.delaiMs] délai maximal du contrôle
 * @returns {Promise<{ refus: string|null, cleMessage: string|null }>}
 *   `refus` : message de refus, ou null si autorisée ; `cleMessage` : premier
 *   lancement du jour d'une limite de serveur, lien à mémoriser
 *   (`memoriserMessage()`)
 */
export async function verifierQuota(body, { redis, now = Date.now(), delaiMs = DELAI_MAX_MS } = {}) {
  const autorisee = { refus: null, cleMessage: null };
  const quota = quotaDe(body, now);
  if (!quota) return autorisee;
  const serveur = quota.portee === "serveur";
  let minuteur;
  try {
    let pipeline = redis.pipeline().incr(quota.cle).expire(quota.cle, TTL_SECONDES);
    if (serveur) pipeline = pipeline.get(cleMessage(quota));
    const resultat = await Promise.race([
      pipeline.exec(),
      new Promise((resolve) => {
        minuteur = setTimeout(() => resolve(null), delaiMs);
      }),
    ]);
    if (resultat === null) {
      console.warn(`[quotas] Contrôle de /${quota.nom} trop lent, commande autorisée`);
      return autorisee;
    }
    const [compte, , lien] = resultat;
    if (Number(compte) > quota.max) return { refus: messageRefus(quota, lien ?? null), cleMessage: null };
    return { refus: null, cleMessage: serveur && Number(compte) === 1 ? cleMessage(quota) : null };
  } catch (err) {
    console.warn(`[quotas] Contrôle de /${quota.nom} impossible, commande autorisée :`, err?.message || err);
    return autorisee;
  } finally {
    clearTimeout(minuteur);
  }
}

// Réponse éphémère immédiate de refus (type 4), pour toute interaction
export const reponseRefus = (message) => ({ type: 4, data: { content: message, flags: 64 } });

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Mémorise le lien du message du jour d'une limite de serveur, donné ensuite
 * dans les refus. Le message publié garde l'identifiant de la réponse
 * différée (`@original`, éditée ou remplacée par le premier POST de suivi) :
 * un GET sur le webhook d'interaction, réessayé tant que Discord ne l'a pas
 * encore créée. À lancer en arrière-plan après la réponse `type: 5`.
 *
 * @param {object} body           interaction Discord
 * @param {string} cle            `cleMessage` renvoyée par verifierQuota()
 * @param {object} opts
 * @param {object} opts.redis     client @upstash/redis
 * @param {Function} [opts.fetch] fetch vers Discord (tests)
 */
export async function memoriserMessage(body, cle, { redis, fetch = fetchDiscord, essais = 3, pauseMs = 1000 } = {}) {
  const appId = body.application_id || process.env.DISCORD_APP_ID;
  if (!cle || !appId || !body.token || !body.guild_id) return;
  const url = `https://discord.com/api/v10/webhooks/${appId}/${body.token}/messages/@original`;
  try {
    for (let essai = 1; essai <= essais; essai++) {
      const res = await fetch(url);
      if (res.ok) {
        const message = await res.json();
        const lien = `https://discord.com/channels/${body.guild_id}/${message.channel_id ?? body.channel_id}/${message.id}`;
        await redis.set(cle, lien, { ex: TTL_SECONDES });
        return;
      }
      if (essai < essais) await pause(pauseMs);
    }
  } catch (err) {
    console.warn("[quotas] Lien du message du jour non mémorisé :", err?.message || err);
  }
}
