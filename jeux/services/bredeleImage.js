// ============================================================
// bredeleImage.js — Image du Ticket d'Or de Fortune Bredele, jointe à
// l'annonce du salon général : un ticket doré au nom du gagnant, avec son
// numéro dans l'historique et la date.
// Même technique que penduImage.js : SVG rastérisé en PNG via
// @resvg/resvg-js, police Inter embarquée (servie depuis Vercel Blob).
// Format paysage (ratio > 1,57) lisible à 360 px de large : aucun texte
// sous 40 px sur 1 000.
// Règles : jeux/docs/bredele.md.
// ============================================================

import { Resvg } from "@resvg/resvg-js";
import { texteAffichable, tronquer } from "@clash/commun/texteImage.js";
import { readGameFontPaths } from "@clash/commun/blobAssets.js";

const FONT_FAMILY = "Inter";
const LARGEUR = 1000;
const HAUTEUR = 560;

const FOND = "#2b1d12";
const OR_CLAIR = "#fff1b8";
const OR = "#f2c94c";
const OR_SOMBRE = "#b8860b";
const ENCRE = "#4a2c0a";

const escapeXml = (v) =>
  String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const MOIS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

/** « 2027-01-12 » → « 12 janvier 2027 ». */
export function dateLongue(jour) {
  const [a, m, j] = String(jour).split("-").map(Number);
  return MOIS[m - 1] ? `${j} ${MOIS[m - 1]} ${a}` : String(jour);
}

// Largeur estimée (Inter Bold, un peu large) d'un texte de taille `size`
const largeurEstimee = (contenu, size) =>
  [...contenu].reduce(
    (l, c) =>
      l +
      (/[MWmw@]/.test(c)
        ? 0.95
        : /[A-Z0-9]/.test(c)
          ? 0.72
          : /[\s.,'il|!:;-]/.test(c)
            ? 0.32
            : 0.6),
    0,
  ) * size;

// `largeurMax` : texte comprimé à cette largeur s'il risque de la dépasser
const texte = (
  x,
  y,
  contenu,
  { size, weight = 400, fill = ENCRE, spacing = 0, largeurMax = null },
) => {
  const trop = largeurMax && largeurEstimee(contenu, size) > largeurMax;
  const ajuste = trop
    ? ` textLength="${largeurMax}" lengthAdjust="spacingAndGlyphs"`
    : "";
  return `<text x="${x}" y="${y}" font-family="${FONT_FAMILY}" font-size="${size}" font-weight="${weight}" letter-spacing="${spacing}" text-anchor="middle" fill="${fill}"${ajuste}>${escapeXml(contenu)}</text>`;
};

// Étoile de bredele (Zimtstern) à 5 branches, centre (cx, cy), rayon r
function etoile(cx, cy, r, fill) {
  const points = Array.from({ length: 10 }, (_, k) => {
    const rayon = k % 2 ? r * 0.45 : r;
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    return `${(cx + rayon * Math.cos(a)).toFixed(1)},${(cy + rayon * Math.sin(a)).toFixed(1)}`;
  });
  return `<polygon points="${points.join(" ")}" fill="${fill}" stroke="${OR_SOMBRE}" stroke-width="3" stroke-linejoin="round"/>`;
}

/** SVG du ticket : { nom, numero, jour }. */
export function buildTicketSvg({ nom, numero, jour }) {
  const x = 60;
  const y = 70;
  const l = LARGEUR - 2 * x;
  const h = HAUTEUR - 2 * y;
  // Encoches rondes au milieu des petits côtés (forme de ticket)
  const encoches = [x, x + l]
    .map((cx) => `<circle cx="${cx}" cy="${y + h / 2}" r="38" fill="${FOND}"/>`)
    .join("");
  const nomAffiche = tronquer(
    String(nom ?? "?")
      .replace(/\p{Extended_Pictographic}/gu, "")
      .trim() || "?",
    24,
  );
  // Nom long : police réduite (24 graphèmes au plus)
  const tailleNom = [...nomAffiche].length > 16 ? 52 : 64;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGEUR}" height="${HAUTEUR}" viewBox="0 0 ${LARGEUR} ${HAUTEUR}">
<defs>
  <linearGradient id="or" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${OR_CLAIR}"/>
    <stop offset="0.45" stop-color="${OR}"/>
    <stop offset="1" stop-color="${OR_SOMBRE}"/>
  </linearGradient>
</defs>
<rect width="${LARGEUR}" height="${HAUTEUR}" fill="${FOND}"/>
<rect x="${x}" y="${y}" width="${l}" height="${h}" rx="28" fill="url(#or)"/>
${encoches}
<rect x="${x + 50}" y="${y + 22}" width="${l - 100}" height="${h - 44}" rx="18" fill="none" stroke="${ENCRE}" stroke-width="3" stroke-dasharray="14 10" opacity="0.55"/>
${etoile(x + 110, y + 88, 30, OR_CLAIR)}
${etoile(x + l - 110, y + 88, 30, OR_CLAIR)}
${texte(LARGEUR / 2, y + 112, "TICKET D'OR", { size: 76, weight: 800, spacing: 4 })}
${texte(LARGEUR / 2, y + 168, "des Fortune Bredele", { size: 40, weight: 600 })}
${texte(LARGEUR / 2, y + 268, nomAffiche, { size: tailleNom, weight: 800, largeurMax: 740 })}
${texte(LARGEUR / 2, y + 350, `Ticket n°${numero} · ${dateLongue(jour)}`, { size: 40, weight: 600 })}
</svg>`;
}

/** PNG du ticket ({ buffer, mimeType }). */
export async function getTicketImage(donnees) {
  const fontPaths = await readGameFontPaths();
  const resvg = new Resvg(
    Buffer.from(texteAffichable(buildTicketSvg(donnees)), "utf8"),
    {
      fitTo: { mode: "width", value: LARGEUR },
      font: {
        fontFiles: fontPaths,
        loadSystemFonts: false,
        defaultFontFamily: FONT_FAMILY,
      },
    },
  );
  return { buffer: Buffer.from(resvg.render().asPng()), mimeType: "image/png" };
}
