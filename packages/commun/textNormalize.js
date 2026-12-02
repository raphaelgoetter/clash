// ============================================================
// textNormalize.js — Normalisation de texte partagée entre les mini-jeux
// Discord (Frame, Zoom…) pour la comparaison de réponses libres.
// ============================================================

export function normalizeAnswer(str) {
  return String(str ?? "")
    .toLowerCase()
    // Ligatures : « bœuf » = « boeuf » (sinon retirées comme ponctuation)
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
