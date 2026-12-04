// ============================================================
// warDecksImage.js — Image PNG des decks d'un joueur (une ligne de 8 cartes
// par deck), partagée par /matchup-gdc, /matchup (api/discord/interactions.js)
// et l'Exploit du jour (scripts/notifyWarExploit.js).
// ============================================================

import { createHash } from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import { Redis } from "@upstash/redis";
import { fetchCards } from "@clash/clash-royale/clashApi.js";
import { getOrSet } from "@clash/commun/cache.js";
import { CARD_ART_OVERRIDES, cardArtUrl, readCardArt } from "@clash/clash-royale/cardArt.js";
import { readGameFontPaths } from "@clash/commun/blobAssets.js";

const CARD_DEF_CACHE_TTL = 24 * 60 * 60 * 1000;
const CARD_ICON_CACHE = new Map();

// Cache Redis du PNG (option `cache`, /matchup-gdc) : le rendu resvg est
// le poste de CPU Vercel le plus lourd de TrustRoyale. Clé = empreinte de
// tout ce que l'image affiche (illustrations, pastilles, lignes de combat),
// donc un nouveau deck ou un nouveau résultat produit une autre clé. À
// incrémenter si le dessin change (dimensions, couleurs, police). TTL
// court : ~400 Ko de PNG par deck, et les pastilles changent chaque jour de GDC.
const IMAGE_CACHE_VERSION = 1;
const IMAGE_CACHE_TTL_SECONDS = 24 * 60 * 60;

let _redis = null;
function getRedis() {
  if (!Redis.isFake && !process.env.KV_REST_API_URL) return null;
  if (!_redis) {
    _redis = new Redis({
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
      automaticDeserialization: false,
    });
  }
  return _redis;
}

export function warDecksImageCacheKey(payload) {
  const hash = createHash("sha1").update(JSON.stringify(payload)).digest("hex");
  return `warDecksImage:${hash}`;
}

async function readCachedImage(key) {
  try {
    const b64 = await getRedis()?.get(key);
    return typeof b64 === "string" && b64 ? Buffer.from(b64, "base64") : null;
  } catch (err) {
    console.error("Lecture du cache d'image de deck impossible :", err?.message || err);
    return null;
  }
}

async function writeCachedImage(key, buffer) {
  try {
    await getRedis()?.set(key, buffer.toString("base64"), { ex: IMAGE_CACHE_TTL_SECONDS });
  } catch (err) {
    console.error("Écriture du cache d'image de deck impossible :", err?.message || err);
  }
}

async function loadCardDefinitions() {
  const { value } = await getOrSet(
    "clashCardDefinitions",
    () => fetchCards(),
    CARD_DEF_CACHE_TTL,
  );
  return Array.isArray(value) ? value : [];
}

// Illustrations de base à l'ancien design côté API : lues directement sur
// Blob (voir packages/clash-royale/cardArt.js), y compris pour les icônes de
// battle log mémorisées avant la correction (URL d'origine de l'API).
const BLOB_ICON_PREFIX = "blob:";

async function fetchImageDataUrl(url, signal) {
  if (!url) return null;
  if (CARD_ICON_CACHE.has(url)) return CARD_ICON_CACHE.get(url);

  let fetchUrl = url;
  if (url.startsWith(BLOB_ICON_PREFIX)) {
    const name = url.slice(BLOB_ICON_PREFIX.length);
    try {
      const buffer = await readCardArt(name);
      const dataUrl = `data:image/png;base64,${buffer.toString("base64")}`;
      CARD_ICON_CACHE.set(url, dataUrl);
      return dataUrl;
    } catch (err) {
      // Sans BLOB_READ_WRITE_TOKEN (scripts GitHub Actions) : repli sur la
      // route publique /api/card-art, même illustration.
      fetchUrl = cardArtUrl(name);
      if (!fetchUrl) {
        console.error("Illustration à jour indisponible :", err?.message || err);
        return null;
      }
    }
  }

  const res = await fetch(fetchUrl, { signal });
  if (!res.ok) return null;

  const buffer = Buffer.from(await res.arrayBuffer());
  const type = res.headers.get("content-type") || "image/png";
  const dataUrl = `data:${type};base64,${buffer.toString("base64")}`;
  CARD_ICON_CACHE.set(url, dataUrl);
  return dataUrl;
}

// Numéro du deck (et non de la ligne) : deux combats joués avec les mêmes
// 8 cartes portent le même numéro, attribué par ordre d'apparition (le plus
// récent d'abord). L'API ne donne pas l'emplacement du deck en jeu. Le label
// « Deck N » du menu Détails suit ce numéro.
export function numberDecks(decks) {
  if (!Array.isArray(decks)) return decks;
  const numbers = new Map();
  return decks.map((deck) => {
    const signature = (Array.isArray(deck.cardIds) ? deck.cardIds : [])
      .map(String)
      .sort()
      .join("-");
    if (!numbers.has(signature)) numbers.set(signature, numbers.size + 1);
    const deckNumber = numbers.get(signature);
    return { ...deck, deckNumber, label: `Deck ${deckNumber}` };
  });
}

// Une ligne par deck distinct (sa première apparition, donc son combat le
// plus récent) : image de /matchup-gdc, où un même deck revient chaque jour.
export function uniqueDecks(decks) {
  const seen = new Set();
  return (Array.isArray(decks) ? decks : []).filter((deck) => {
    if (seen.has(deck.deckNumber)) return false;
    seen.add(deck.deckNumber);
    return true;
  });
}

// Decks de l'image de /matchup-gdc : un par deck distinct joué sur les jours
// affichés dans le texte (les 4 jours de GDC les plus récents, cf.
// formatWarDecksField), pour que chaque numéro du texte ait sa pastille et
// inversement. Numéros contigus : numberDecks part du combat le plus récent.
export function gdcImageDecks(warDecks, maxDays = 4) {
  const dayOf = (deck) => deck.matches?.[0]?.dayKey || "";
  const shownDays = new Set(
    [...new Set((warDecks ?? []).map(dayOf))].sort().reverse().slice(0, maxDays),
  );
  return uniqueDecks((warDecks ?? []).filter((deck) => shownDays.has(dayOf(deck))));
}

// Numéro de deck en emoji (1️⃣…🔟) pour les lignes de l'embed.
export function deckNumberEmoji(deckNumber) {
  if (!Number.isInteger(deckNumber)) return "";
  if (deckNumber >= 1 && deckNumber <= 9) return `${deckNumber}\uFE0F\u20E3`;
  if (deckNumber === 10) return "🔟";
  return `#${deckNumber}`;
}

export async function buildWarDecksImage(
  warDecks,
  { maxRows = 4, kind = "gdc", cache = false } = {},
) {
  if (!Array.isArray(warDecks) || warDecks.length === 0) return null;
  let cardDefinitions = [];
  try {
    cardDefinitions = await loadCardDefinitions();
  } catch (err) {
    console.error(
      "Impossible de charger les définitions de cartes pour l'image :",
      err?.message || err,
    );
    cardDefinitions = [];
  }
  const cardById = new Map(
    cardDefinitions
      .filter((card) => card && card.id !== undefined)
      .map((card) => [String(card.id), card]),
  );

  const rows = warDecks.slice(0, maxRows);
  const cardWidth = 152;
  const cardHeight = 204;
  const cardGap = 8;
  const padding = 20;
  const topLabelHeight = 0;
  const labelSpacing = 0;
  const matchTopSpacing = 6;
  const textLineHeight = 16;
  const deckSpacing = 0;
  // Pastille numérotée devant chaque deck (vert = victoire, rouge = défaite)
  // pour l'associer à sa ligne dans l'embed : seulement si chaque deck
  // affiché a un résultat (pas sur l'Exploit du jour, deck joueur/adverse).
  const showBadges = rows.every((deck) => deck.matches?.[0]?.result);
  // Numéro du deck (numberDecks) s'il a été attribué, sinon calculé ici.
  const deckNumberOf = (deck, index) =>
    deck.deckNumber ?? numberDecks(rows)[index].deckNumber;
  const badgeWidth = showBadges ? 76 : 0;
  const badgeGap = showBadges ? cardGap : 0;
  const cardsX = padding + badgeWidth + badgeGap;
  const width = cardsX + padding + 8 * cardWidth + 7 * cardGap;
  // Sur /matchup (kind="recent"), les lignes "adversaire/score/matchup%"
  // sont déjà affichées dans la description de l'embed (formatRecentBattlesField)
  // — les omettre ici évite la redondance et garde l'image aussi compacte que
  // possible en hauteur (6 decks empilés sur une image height-bound côté
  // Discord font vite rétrécir les cartes si l'image devient trop haute).
  // Même chose sur /matchup-gdc : les pastilles renvoient aux lignes de l'embed.
  const showMatchLines = kind !== "recent" && !showBadges;
  const height =
    padding * 2 +
    topLabelHeight +
    rows.reduce((sum, deck) => {
      const matches = Array.isArray(deck.matches) ? deck.matches : [];
      const matchCount = showMatchLines ? Math.min(matches.length, 4) : 0;
      const matchBlock =
        matchCount > 0 ? matchTopSpacing + matchCount * textLineHeight : 0;
      return sum + cardHeight + matchBlock + deckSpacing;
    }, 0);

  // Icône de la forme jouée (évolution/héros) mémorisée depuis le battle log
  // (cardIcons, cf. battleCardIconUrl), sinon version normale du catalogue.
  // Version de base à l'illustration périmée côté API : cardArt.js.
  const cardIconUrl = (deck, id, index) => {
    const card = cardById.get(String(id));
    const iconUrl = deck.cardIcons?.[index] ?? card?.iconUrls?.medium ?? null;
    const base = [card?.iconUrls?.medium, card?.iconUrls?.apiMedium];
    return CARD_ART_OVERRIDES.has(card?.name) && base.includes(iconUrl)
      ? `${BLOB_ICON_PREFIX}${card.name}`
      : iconUrl;
  };

  // Tout ce que l'image dessine, pour la clé du cache.
  const cacheKey = cache
    ? warDecksImageCacheKey({
        v: IMAGE_CACHE_VERSION,
        kind,
        showBadges,
        showMatchLines,
        rows: rows.map((deck, deckIndex) => ({
          icons: (Array.isArray(deck.cardIds) ? deck.cardIds : [])
            .slice(0, 8)
            .map((id, index) => cardIconUrl(deck, id, index)),
          badge: showBadges
            ? [deckNumberOf(deck, deckIndex), deck.matches?.[0]?.result]
            : null,
          matches: showMatchLines
            ? (deck.matches ?? [])
                .slice(0, 4)
                .map((m) => [m.opponentName, m.score, m.result, m.matchup])
            : null,
        })),
      })
    : null;
  if (cacheKey) {
    const cached = await readCachedImage(cacheKey);
    if (cached) {
      return { buffer: cached, mimeType: "image/png", filename: "matchup-decks.png" };
    }
  }

  const uniqueUrls = new Map();
  for (const deck of rows) {
    const ids = Array.isArray(deck.cardIds) ? deck.cardIds : [];
    ids.slice(0, 8).forEach((id, index) => {
      const iconUrl = cardIconUrl(deck, id, index);
      if (iconUrl) uniqueUrls.set(iconUrl, null);
    });
  }

  const abortController = new AbortController();
  const abortTimeout = setTimeout(() => abortController.abort(), 9000);
  try {
    await Promise.all(
      [...uniqueUrls.keys()].map(async (url) => {
        try {
          uniqueUrls.set(
            url,
            await fetchImageDataUrl(url, abortController.signal),
          );
        } catch (err) {
          console.error(
            "Impossible de charger l'icône de carte :",
            url,
            err?.message || err,
          );
          uniqueUrls.set(url, null);
        }
      }),
    );
  } catch (err) {
    console.error(
      "Erreur lors de la récupération des images de cartes :",
      err?.message || err,
    );
  } finally {
    clearTimeout(abortTimeout);
  }

  function escapeText(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  const deckRows = rows.map((deck, deckIndex) => {
    const yStart = rows.slice(0, deckIndex).reduce((sum, prevDeck) => {
      const matches = Array.isArray(prevDeck.matches) ? prevDeck.matches : [];
      const matchCount = showMatchLines ? Math.min(matches.length, 4) : 0;
      return (
        sum +
        cardHeight +
        labelSpacing +
        matchCount * textLineHeight +
        deckSpacing
      );
    }, padding + topLabelHeight);

    const ids = Array.isArray(deck.cardIds) ? deck.cardIds : [];
    const cardsSvg = ids
      .slice(0, 8)
      .map((id, index) => {
        const iconUrl = cardIconUrl(deck, id, index);
        const url = iconUrl ? uniqueUrls.get(iconUrl) : null;
        const x = cardsX + index * (cardWidth + cardGap);
        return url
          ? `<image x="${x}" y="${yStart}" width="${cardWidth}" height="${cardHeight}" href="${url}" preserveAspectRatio="xMidYMid slice"/>`
          : `<rect x="${x}" y="${yStart}" width="${cardWidth}" height="${cardHeight}" rx="12" ry="12" fill="#1f2937"/>`;
      })
      .join("");

    const labelY = yStart + cardHeight + 6;
    const matchLines = showMatchLines && Array.isArray(deck.matches)
      ? deck.matches
      : [];
    const renderedMatchLines = matchLines.slice(0, 4).map((match, index) => {
      const opponentName = escapeText(match.opponentName || "?");
      const score = escapeText(match.score || "?");
      const resultIcon =
        match.result === "win"
          ? "<:success:1499002702208958577>"
          : "<:error:1499002755841265826>";
      const matchup = Number.isFinite(match.matchup)
        ? `${Math.round(match.matchup * 100)}%`
        : "?";
      const line = `- 👥 ${opponentName} ${resultIcon} ${score} ⚡ ${matchup}`;
      const lineY = labelY + 12 + index * textLineHeight;
      return `<text x="${padding}" y="${lineY}" font-family="Inter, system-ui, sans-serif" font-size="14" fill="#e2e8f0">${escapeText(line)}</text>`;
    });

    const result = deck.matches?.[0]?.result;
    const badgeSvg = showBadges
      ? `<rect x="${padding}" y="${yStart + 6}" width="${badgeWidth}" height="${cardHeight - 12}" rx="14" ry="14" fill="${result === "win" ? "#16a34a" : "#dc2626"}"/>` +
        `<text x="${padding + badgeWidth / 2}" y="${yStart + cardHeight / 2}" text-anchor="middle" dominant-baseline="central" font-family="Inter" font-weight="bold" font-size="64" fill="#ffffff">${deckNumberOf(deck, deckIndex)}</text>`
      : "";

    return `
      ${badgeSvg}
      ${cardsSvg}
      ${renderedMatchLines.join("")}
    `;
  });

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${kind === "recent" ? "Derniers decks" : "Decks GDC"}">
  <rect width="100%" height="100%" rx="24" fill="#0f172a" />
  ${deckRows.join("")}
</svg>`;

  // Police embarquée (aucune police système sur Vercel) : sans elle, les
  // numéros ne s'affichent pas mais les pastilles colorées restent.
  let fontPaths = [];
  if (showBadges) {
    try {
      fontPaths = await readGameFontPaths();
    } catch (err) {
      console.error("Police indisponible pour l'image de deck :", err?.message || err);
    }
  }

  const svgBuffer = Buffer.from(svg, "utf8");
  try {
    const resvg = new Resvg(svgBuffer, {
      fitTo: { mode: "width", value: width },
      background: "#0f172a",
      ...(fontPaths.length
        ? { font: { fontFiles: fontPaths, loadSystemFonts: false, defaultFontFamily: "Inter" } }
        : {}),
    });
    const pngData = resvg.render();
    const buffer = Buffer.from(pngData.asPng());
    // Pas de mise en cache d'un rendu dégradé (illustration ou police
    // manquante) : la commande suivante retentera un rendu complet.
    const complete =
      rows.every((deck, deckIndex) =>
        (Array.isArray(deck.cardIds) ? deck.cardIds : [])
          .slice(0, 8)
          .every((id, index) => uniqueUrls.get(cardIconUrl(deck, id, index))),
      ) && (!showBadges || fontPaths.length > 0);
    if (cacheKey && complete) await writeCachedImage(cacheKey, buffer);
    return { buffer, mimeType: "image/png", filename: "matchup-decks.png" };
  } catch (err) {
    console.error("Resvg a échoué pour l'image de deck :", err?.message || err);
    return null;
  }
}
