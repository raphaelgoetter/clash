// ============================================================
// discordImagesJointes.js — images des messages envoyées en pièces jointes
// (`attachment://`) au lieu d'URL que Discord irait chercher lui-même.
//
// Discord récupère les images d'embed par URL avec retard, parfois jamais :
// le message reste alors sans image (largeur 0 dans l'embed). Une pièce
// jointe est stockée par Discord avec le message et s'affiche aussitôt.
//
// Branché dans fetchDiscord : tout POST ou PATCH de message (salon ou
// webhook d'interaction) dont le corps JSON référence une image servie par
// un préfixe activé (`activerImagesJointes`, appelé par jeux/env.js) est
// réécrit. Ailleurs (tests, TrustRoyale), rien ne change.
//
// Une image n'est envoyée que quand elle change : le nom du fichier porte
// l'empreinte de l'URL (`img-<empreinte>.<ext>`) et, sur un PATCH, une pièce
// jointe déjà présente sous ce nom (listée dans `attachments` ou affichée
// par une image du message) est gardée par son id au lieu d'être
// renvoyée (embeds seulement : en composants V2, l'image est toujours
// renvoyée). Image introuvable ou trop lente : l'URL reste telle quelle.
// ============================================================

import { createHash } from "node:crypto";

const DELAI_IMAGE_MS = 15_000;
const PREFIXE_FICHIER = "img-";
const EXTENSIONS = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" };
// Messages d'un salon ou d'un webhook (réponse différée, suivi, @original)
const URL_MESSAGE = /\/(channels\/\d+\/messages(\/\d+)?|webhooks\/\d+\/[^/?]+(\/messages\/(@original|\d+))?)(\?.*)?$/;
// Composants V2 (Container, Section, Text Display, Thumbnail, Media Gallery…)
const TYPES_V2 = new Set([9, 10, 11, 12, 13, 14, 17]);

let prefixes = [];

export function activerImagesJointes(liste) {
  prefixes = (liste ?? []).filter(Boolean).map((p) => `${String(p).replace(/\/+$/, "")}/`);
}

export function imagesJointesActives() {
  return prefixes.length > 0;
}

const empreinte = (url) => createHash("sha1").update(url).digest("hex").slice(0, 12);
const estAJoindre = (url) => typeof url === "string" && prefixes.some((p) => url.startsWith(p));

// Références d'images du message : { lire, ecrire } sur l'objet qui porte l'URL
// (`garder` : filtre des URL, par défaut celles à joindre)
function referencesImages(payload, garder = estAJoindre) {
  const refs = [];
  for (const embed of Array.isArray(payload.embeds) ? payload.embeds : []) {
    for (const champ of ["image", "thumbnail"]) {
      if (embed?.[champ]?.url) refs.push(embed[champ]);
    }
  }
  const parcourir = (noeud) => {
    if (Array.isArray(noeud)) return noeud.forEach(parcourir);
    if (!noeud || typeof noeud !== "object") return;
    if (noeud.media?.url) refs.push(noeud.media);
    for (const [cle, valeur] of Object.entries(noeud)) {
      if (cle !== "media" && valeur && typeof valeur === "object") parcourir(valeur);
    }
  };
  parcourir(payload.components);
  return refs.filter((r) => garder(r.url));
}

const contientV2 = (components) =>
  Array.isArray(components) && components.some((c) => TYPES_V2.has(c?.type));

async function telecharger(url, fetchImpl) {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(DELAI_IMAGE_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length) throw new Error("image vide");
    return { buffer, type: type || "image/png", ext: EXTENSIONS[type] || "png" };
  } catch (err) {
    console.warn(`[Discord] Image non jointe (${url}) :`, err.message);
    return null;
  }
}

// URL CDN d'une pièce jointe : …/attachments/<salon>/<id>/<fichier>?…
const URL_PIECE_JOINTE = /\/attachments\/\d+\/(\d+)\/([^/?#]+)/;

// Pièces jointes du message existant (PATCH), [] si illisibles. Discord ne
// liste pas dans `attachments` celles qu'affiche un embed ou un composant :
// elles sont retrouvées par l'URL CDN de l'image ({ id, filename }).
async function piecesJointesActuelles(url, init, fetchImpl) {
  try {
    const res = await fetchImpl(url, { method: "GET", headers: enTetesSansContentType(init.headers) });
    if (!res.ok) return [];
    const message = await res.json();
    const pieces = Array.isArray(message?.attachments) ? [...message.attachments] : [];
    for (const ref of referencesImages(message ?? {}, () => true)) {
      const [, id, filename] = String(ref.url).match(URL_PIECE_JOINTE) ?? [];
      if (id && !pieces.some((p) => p.id === id)) pieces.push({ id, filename: decodeURIComponent(filename) });
    }
    return pieces;
  } catch {
    return [];
  }
}

function enTetesSansContentType(headers) {
  const copie = {};
  const entrees = headers instanceof Headers ? [...headers.entries()] : Object.entries(headers ?? {});
  for (const [cle, valeur] of entrees) {
    if (cle.toLowerCase() !== "content-type") copie[cle] = valeur;
  }
  return copie;
}

// Réécrit `init` (corps JSON) : renvoie le même objet si rien ne change.
// `fetchImpl` sert aussi au téléchargement des images (tests).
export async function joindreImages(url, init, fetchImpl) {
  const methode = String(init?.method || "GET").toUpperCase();
  if (!imagesJointesActives() || typeof init?.body !== "string") return init;
  if (!["POST", "PATCH"].includes(methode) || !URL_MESSAGE.test(String(url))) return init;
  let payload;
  try {
    payload = JSON.parse(init.body);
  } catch {
    return init;
  }
  if (!payload || typeof payload !== "object" || "attachments" in payload) return init;

  const refs = referencesImages(payload);
  if (!refs.length) {
    // Embeds (ou composants V2) remplacés sans image à nous : les anciennes
    // pièces jointes partiraient sinon en fichiers sous le message.
    if (methode === "PATCH" && ("embeds" in payload || contientV2(payload.components))) {
      return { ...init, body: JSON.stringify({ ...payload, attachments: [] }) };
    }
    return init;
  }

  // Composants V2 : Discord ne résout pas `attachment://` vers une pièce
  // jointe gardée par son id (400), l'image est donc toujours renvoyée
  const reutilisable = methode === "PATCH" && !contientV2(payload.components);
  const actuelles = reutilisable ? await piecesJointesActuelles(url, init, fetchImpl) : [];
  const attachments = [];
  const fichiers = [];
  const parUrl = new Map();
  for (const ref of refs) {
    if (!parUrl.has(ref.url)) {
      const nom = `${PREFIXE_FICHIER}${empreinte(ref.url)}.`;
      const existante = actuelles.find((a) => a.filename?.startsWith(nom));
      if (existante) {
        attachments.push({ id: existante.id });
        parUrl.set(ref.url, existante.filename);
      } else {
        const image = await telecharger(ref.url, fetchImpl);
        if (image) {
          const filename = `${nom}${image.ext}`;
          attachments.push({ id: fichiers.length, filename });
          fichiers.push({ ...image, filename });
          parUrl.set(ref.url, filename);
        } else {
          parUrl.set(ref.url, null);
        }
      }
    }
    const filename = parUrl.get(ref.url);
    if (filename) ref.url = `attachment://${filename}`;
  }

  const corps = { ...payload, attachments };
  if (!fichiers.length) return { ...init, body: JSON.stringify(corps) };
  const form = new FormData();
  form.append("payload_json", JSON.stringify(corps));
  fichiers.forEach((f, i) => form.append(`files[${i}]`, new Blob([f.buffer], { type: f.type }), f.filename));
  return { ...init, headers: enTetesSansContentType(init.headers), body: form };
}
