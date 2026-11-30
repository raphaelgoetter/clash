// Test de bout en bout du handler de Bang! (contre Kévina et 1v1), sur Redis
// en mémoire ; TOUS les appels Discord sont interceptés (aucun message
// réel). Vérifie les limites Discord des vues et affiche des exemples.
// Usage : node --import @clash/commun/testing/registerFakeRedis.js jeux/outils/grille/e2eDuel.mjs
import { Redis } from "@upstash/redis";

if (!Redis.isFake) throw new Error("À lancer avec registerFakeRedis.js (voir l'en-tête)");

const vues = [];
// Éditions d'une vue renvoyée en followup (vue du lanceur en 1v1)
let editionsFollowup = 0;
const salon = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith("https://discord.test")) {
    // DELETE : vue éphémère supprimée (fin de partie)
    if (init.body) vues.push(JSON.parse(init.body));
    if (init.method === "PATCH" && u.includes("/messages/vue-")) editionsFollowup++;
    // Followup (vue renvoyée sous le message public) : son id
    if (init.method === "POST") return new Response(JSON.stringify({ id: `vue-${vues.length}` }));
  }
  else if (u.startsWith("https://discord.com")) {
    if (init.body) salon.push({ method: init.method, ...JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: `msg-${salon.length}` }));
  } else throw new Error(`Appel réseau inattendu : ${u}`);
  return new Response("{}");
};
process.env.DISCORD_TOKEN = "faux";
// Pauses instantanées : la surveillance du délai 1v1 (surveillerDelai)
// attendrait sinon l'échéance réelle après chaque coup
const setTimeoutReel = globalThis.setTimeout;
globalThis.setTimeout = (fn, _ms, ...args) => setTimeoutReel(fn, 0, ...args);

const h = await import("../../discord/handlers/grilleDuel.js");
const { readDuel, readPvp } = await import("../../services/grilleDuel.js");
const { colonnesLibres } = await import("../../services/grilleRules.js");

function verifier(v) {
  for (const e of v.embeds || []) {
    if ((e.description || "").length > 4096) throw new Error("description > 4096");
    if ((e.title || "").length > 256) throw new Error("titre > 256");
  }
  for (const row of v.components || []) {
    if (row.components.length > 5) throw new Error("> 5 composants");
    for (const c of row.components) if (c.custom_id.length > 100) throw new Error("custom_id > 100");
  }
}

// ── Contre Kévina ──
const ID = "joueur-e2e";
const W = "https://discord.test/webhook";
const lancement = { member: { user: { id: ID, username: "Testeur" } }, channel_id: "salon" };
const resultats = {};
for (let g = 0; g < 5; g++) {
  await h.handleGrilleCommand(W, lancement);
  for (let k = 0; ; k++) {
    if (k > 40) throw new Error("partie bloquée");
    const d = await readDuel(ID);
    if (d.termine) {
      resultats[d.gagnant] = (resultats[d.gagnant] || 0) + 1;
      break;
    }
    const libres = colonnesLibres(d.grilles.joueur);
    await h.handleGrillePoser(W, ID, libres[Math.floor(Math.random() * libres.length)], { channelId: "salon", pseudo: "Testeur" });
  }
}
// Colonne pleine refusée
await h.handleGrilleCommand(W, lancement);
// Par partie : plateau public (lancement) puis récapitulatif ; la 6ᵉ
// partie, lancée seulement, a son plateau public
const posts = salon.filter((m) => m.method === "POST");
console.log(`Contre Kévina : 5 parties ${JSON.stringify(resultats)}, ${posts.length} messages publiés`);
if (posts.length !== 11) throw new Error("plateau public et résultat attendus pour chaque partie");
if (!salon.some((m) => m.method === "PATCH" && m.embeds?.[0]?.description.includes("Kévina réfléchit"))) {
  throw new Error("plateau public non suivi");
}

// ── Délai contre Kévina : coup trop tard = défaite publiée ──
{
  await h.handleGrilleCommand(W, lancement);
  const d = await readDuel(ID);
  if (!d.tourDepuis) throw new Error("chrono contre Kévina absent");
  await new Redis({}).set(`grilleduel:${ID}`, JSON.stringify({ ...d, tourDepuis: Date.now() - 3 * 60_000 }));
  await h.handleGrillePoser(W, ID, 0, { channelId: "salon", pseudo: "Testeur" });
  const fin = await readDuel(ID);
  if (!fin.delai || fin.gagnant !== "bot") throw new Error("délai contre Kévina non appliqué");
  if (!salon.at(-1).embeds?.[0]?.description?.includes("n'a pas joué à temps")) throw new Error("fin au délai non publiée");
  console.log("Délai contre Kévina : défaite publiée");
}

// ── Abandon contre Kévina : confirmation, défaite et série perdue ──
{
  await h.handleGrilleCommand(W, lancement);
  if (!salon.filter((m) => m.method === "POST").at(-1).embeds[0].description.includes("(2 minutes), dé à poser")) {
    throw new Error("limite absente du plateau public");
  }
  await h.handleGrilleAbandon(W, ID, "demande");
  const ids = vues.at(-1).components.flatMap((r) => r.components.map((c) => c.custom_id));
  if (ids.join() !== "grilleduel_abandon_ok,grilleduel_abandon_non") throw new Error("confirmation d'abandon absente");
  await h.handleGrilleAbandon(W, ID, "non");
  if (!vues.at(-1).components[0].components.some((c) => c.custom_id === "grilleduel_abandon")) throw new Error("🏳️ absent de la vue");
  await h.handleGrilleAbandon(W, ID, "ok", { channelId: "salon", pseudo: "Testeur" });
  const fin = await readDuel(ID);
  if (fin.abandon !== "joueur" || fin.gagnant !== "bot" || fin.series?.serie !== 0) throw new Error("abandon contre Kévina non appliqué");
  if (!salon.at(-1).embeds?.[0]?.description?.includes("🏳️ Testeur abandonne face à Kévina.")) throw new Error("abandon non publié");
  console.log("Abandon contre Kévina : défaite publiée");
}

// ── 1v1 ──
const body = (id, nom) => ({ member: { user: { id, username: nom } }, channel_id: "salon" });
await h.handleGrillePvpCommand("https://discord.test/a", body("A", "Alice"));
await h.handleGrilleOuvrir("https://discord.test/b", body("B", "Bob"));
await h.handleGrilleOuvrir("https://discord.test/c", body("C", "Chloé"));
if (!vues.at(-1).content?.includes("Ce duel oppose")) throw new Error("3e joueur non refusé");
for (let k = 0; ; k++) {
  if (k > 40) throw new Error("1v1 bloqué");
  const p = await readPvp();
  if (p.statut === "fini") {
    console.log(`1v1 : fini (${p.raisonFin}), gagnant ${p.duel.gagnant}`);
    if (p.duel.gagnant !== "nul" && !salon.filter((m) => m.method === "POST").at(-1).embeds[0].description.includes("🔥 Série")) {
      throw new Error("série absente du récapitulatif 1v1");
    }
    if (!editionsFollowup) throw new Error("vue du lanceur (followup) jamais mise à jour");
    break;
  }
  const actif = p.sieges[p.duel.actif];
  const libres = colonnesLibres(p.duel.grilles[p.duel.actif]);
  // Clic hors tour : refusé sans effet
  await h.handleGrillePoser(`https://discord.test/${actif === "A" ? "b" : "a"}`, actif === "A" ? "B" : "A", 0, { pvp: true });
  await h.handleGrillePoser(`https://discord.test/${actif === "A" ? "a" : "b"}`, actif, libres[0], { pvp: true });
}

// ── Abandon en 1v1 : l'adversaire remporte le duel ──
{
  await h.handleGrillePvpCommand("https://discord.test/a", body("A", "Alice"));
  await h.handleGrilleOuvrir("https://discord.test/b", body("B", "Bob"));
  const p = await readPvp();
  const attente = p.sieges[p.duel.actif === "joueur" ? "bot" : "joueur"];
  // Hors de son tour, 🏳️ reste proposé
  await h.handleGrilleAbandon(`https://discord.test/${attente}`, attente, "demande", { pvp: true });
  if (!vues.at(-1).components[0].components.some((c) => c.custom_id === "grilleduel_abandon_ok:pvp")) throw new Error("confirmation 1v1 absente");
  await h.handleGrilleAbandon(`https://discord.test/${attente}`, attente, "ok", { pvp: true });
  const fin = await readPvp();
  if (fin.raisonFin !== "abandon" || fin.sieges[fin.duel.gagnant] === attente) throw new Error("abandon 1v1 non appliqué");
  if (!salon.filter((m) => m.method === "POST").at(-1).embeds[0].description.includes("abandonne : ")) throw new Error("abandon 1v1 non publié");
  console.log("Abandon 1v1 : récapitulatif publié");
}

for (const m of [...vues, ...salon]) if (JSON.stringify(m).includes("<t:")) throw new Error("horodatage relatif <t:…> affiché");
vues.forEach(verifier);
salon.forEach(verifier);
await h.handleGrilleRegles(W);
verifier(vues.at(-1));
console.log(`${vues.length} vues et ${salon.length} messages de salon conformes`);

const exemple = vues.find((v) => v.components?.[0]?.components?.length === 4 && v.embeds?.[0]?.description?.includes("Kévina pose"));
console.log("\n--- Vue contre Kévina ---\n" + exemple.embeds[0].title + "\n" + exemple.embeds[0].description);
console.log("Boutons :", exemple.components.map((r) => r.components.map((c) => `${c.label ?? c.emoji?.name}${c.disabled ? " (grisé)" : ""}`).join(" | ")).join(" / "));
console.log("\n--- Récap 1v1 ---\n" + salon.filter((m) => m.method === "POST").at(-1).embeds[0].description);
