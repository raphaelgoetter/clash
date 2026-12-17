// ============================================================
// horairesCrons.js — Source unique des heures de cron (UTC) des jeux
// spéciaux, du Pokédex et du Boss, de leur affichage en heure de Paris
// (été/hiver) et du jour de jeu (8h à 8h). Les crons tournent à heure UTC
// fixe : un texte joueur ne donne jamais d'heure en dur, il la calcule ici.
//
// Règle : de 7h02 à 7h14 UTC, une minute paire distincte par jeu (après
// 7h00 UTC, soit après le décompte de 8h à Paris en hiver). Le test
// horairesCrons.test.js vérifie que chaque `.github/workflows/<jeu>.yml`
// porte bien ces horaires : modifier les deux ensemble.
// ============================================================

import { parisParts } from "./meowRules.js";

// Jeu → workflow et crons quotidiens [heure, minute] UTC, dans l'ordre du
// fichier (Pont du Troll : matin puis ouverture des ponts ; Carte au trésor :
// indice du matin puis indice du soir).
export const CRONS = {
  marioclash: { workflow: "marioclash.yml", crons: [[7, 2]] },
  meow: { workflow: "meow.yml", crons: [[7, 4]] },
  pont: { workflow: "pont.yml", crons: [[7, 6], [13, 4]] },
  coffre: { workflow: "coffre.yml", crons: [[7, 8]] },
  pokedex: { workflow: "pokedex.yml", crons: [[7, 10]] },
  boss: { workflow: "boss.yml", crons: [[7, 12]] },
  tresor: { workflow: "tresor.yml", crons: [[7, 14], [17, 4]] },
};

// Cron n° `i` du jeu : { h, m } UTC
export function cronUtc(jeu, i = 0) {
  const c = CRONS[jeu]?.crons[i];
  if (!c) throw new Error(`Cron inconnu : ${jeu} #${i}`);
  return { h: c[0], m: c[1] };
}

// Instant (ms) du cron le jour UTC de `now`
function instantDuJour(jeu, now, i) {
  const { h, m } = cronUtc(jeu, i);
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m);
}

// Heure de Paris du cron le jour de `now` : { h, min } (8h02 en hiver,
// 9h02 en été pour 7h02 UTC). Pure.
export function heureCronParis(jeu, now = Date.now(), i = 0) {
  const { h, min } = parisParts(instantDuJour(jeu, now, i));
  return { h, min };
}

// Format unique des heures affichées : « 8h » pile, « 8h02 » sinon
export const formatHeure = (h, min = 0) => `${h}h${min ? String(min).padStart(2, "0") : ""}`;

// Heure du cron en texte, heure de Paris (« 8h02 », « 9h02 » l'été). Pure.
export function heureCron(jeu, now = Date.now(), i = 0) {
  const { h, min } = heureCronParis(jeu, now, i);
  return formatHeure(h, min);
}

// Heure ronde de Paris du cron (8 en hiver, 9 en été pour 7h02 UTC), pour
// les plages « de 8h à minuit ». Pure.
export const heureRondeCron = (jeu, now = Date.now(), i = 0) => heureCronParis(jeu, now, i).h;

// Instant (ISO) du cron `jours` jours après `from` : clôture des
// inscriptions, calée sur le passage du cron qui annule la partie ou lance
// le Jour 1 (jamais après lui, sinon le Jour 1 attend 24 h de plus).
export function dateCloture(jeu, jours, from = new Date()) {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() + jours);
  return new Date(instantDuJour(jeu, d, 0)).toISOString();
}

// Instant (ms) du cron le jour de Paris `date` (« AAAA-MM-JJ ») : les crons
// tournent après minuit UTC, donc le même jour de calendrier. Pure.
export function instantCron(jeu, date, i = 0) {
  const [y, mo, d] = date.split("-").map(Number);
  const { h, m } = cronUtc(jeu, i);
  return Date.UTC(y, mo - 1, d, h, m);
}

// Jour de jeu (« AAAA-MM-JJ ») de l'instant, de 8h à 8h heure de Paris :
// celui de la veille avant 8h (décompte du Pont du Troll, du Coffre et de la
// Carte au trésor). Pure.
export function jourDeJeu(now) {
  const t = new Date(now).getTime();
  const { date, h } = parisParts(t);
  if (h >= 8) return date;
  return parisParts(t - (h + 1) * 3_600_000).date;
}
