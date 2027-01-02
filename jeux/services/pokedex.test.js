import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import {
  actionCapturer,
  actionChance,
  actionEchanger,
  actionEchangerJoueur,
  actionFavori,
  actionTransformer,
  actionCadeau,
  actionCadeauSkin,
  loadPokedex,
  readJoueur,
  readState,
  writeState,
  lireJoueursActifs,
  lireEvenements,
  lireClassement,
  enregistrerClassement,
  compteurJour,
  estPerdu,
  resetPokedex,
  lireGalerie,
  noterGalerie,
  reprendreGalerie,
  effacerGalerie,
} from "./pokedex.js";
import {
  postPokedex,
  majCompteur,
  footerJour,
  heureReset,
  ligneCollectif,
  handleChance,
  handlePokeball,
  handleMarche,
  handleEchange,
  handleJouer,
  heurePublication,
  lignesRecap,
  ligneCollectionsPerdues,
  lignesTop,
  buildVitrine,
  buildClassement,
  enV2,
  lignesEvenements,
  lignesBasculeEchanges,
  lignesCadeau,
  lignesDebut,
  cartesCapture,
  handleCapturer,
  handleCadeau,
  handleCadeauSkin,
  ligneSerie,
  ligneRecompenseSerie,
  ligneChance,
  resoudrePokemon,
  choixFavori,
  handleCommande,
  buildGalerie,
  ligneTirage,
  annoncerVictoire,
} from "../discord/handlers/pokedex.js";
import { sousCommandePokemon } from "../discord/routes/jeuxSpeciaux.js";
import { buildCartesSvg, buildGalerieSvg, encodeGalerie, decodeGalerie } from "./pokedexImage.js";
import { nouveauJoueur, indexer, trierGalerie, lireChampGalerie, GALERIE_PAR_IMAGE } from "./pokedexRules.js";

test("pied du jour : légendaires seulement s'il y en a, objectif collectif, heure du reset", () => {
  const hiver = Date.UTC(2026, 11, 3);
  const r = ". Reset journalier vers 8h10";
  assert.equal(footerJour(19, {}, {}, hiver).text, `🎒 19 collectionneurs aujourd'hui${r}`);
  assert.equal(footerJour(19, { legendaires: 1 }, {}, hiver).text, `🎒 19 collectionneurs et 1 légendaire attrapé aujourd'hui${r}`);
  assert.equal(footerJour(19, { legendaires: 3 }, {}, hiver).text, `🎒 19 collectionneurs et 3 légendaires attrapés aujourd'hui${r}`);
  assert.equal(footerJour(19, { skins: 1 }, {}, hiver).text, `🎒 19 collectionneurs et 1 skin trouvé aujourd'hui${r}`);
  assert.equal(footerJour(19, { legendaires: 1, skins: 2 }, {}, hiver).text, `🎒 19 collectionneurs, 1 légendaire attrapé et 2 skins trouvés aujourd'hui${r}`);
  const config = { bonus_collectif: [{ seuil: 20, captures: 1 }, { seuil: 30, captures: 2 }] };
  assert.equal(footerJour(17, {}, config, hiver).text, `🎒 17 collectionneurs aujourd'hui (+1 capture demain à 20)${r}`);
  assert.equal(footerJour(17, { legendaires: 2 }, config, hiver).text, `🎒 17 collectionneurs et 2 légendaires attrapés aujourd'hui (+1 capture demain à 20)${r}`);
  assert.equal(footerJour(23, {}, config, hiver).text, `🎒 23 collectionneurs aujourd'hui (+1 capture demain, +2 à 30)${r}`);
  assert.equal(footerJour(31, {}, config, hiver).text, `🎒 31 collectionneurs aujourd'hui (+2 captures demain)${r}`);
  assert.equal(heureReset(hiver), "8h10");
  assert.equal(heureReset(Date.UTC(2026, 6, 3)), "9h10");
  assert.equal(ligneCollectif({ joueurs: 23, captures: 1 }), "🤝 23 collectionneurs : +1 capture pour tous aujourd'hui !");
  assert.equal(ligneCollectif({ joueurs: 12, captures: 0 }), null);
});

test("événements : annoncés la veille et le jour même sous « Événement du jour ! »", () => {
  const config = {
    poids: { legendaire: 1 },
    chance_sur: 3,
    jour_legendaire: { tous_les: 10, legendaire: 5 },
    jour_chance: { premier: 5, tous_les: 10, chance_sur: 2 },
    rare_garanti: { premier: 8, tous_les: 20 },
    chance_garantie: { jours: [13] },
    skins_augmentes: { jours: [17], multiplicateur: 5 },
    skins: { shiny: 0.3, dore: 0.05 },
  };
  const titre = "### ✨ Événement du jour !";
  assert.deepEqual(lignesEvenements(3, config), { aujourdhui: [], demain: [] });
  assert.deepEqual(lignesEvenements(9, config), { aujourdhui: [], demain: ["🟡 Demain : Jour légendaire (5 % de légendaires au lieu de 1 %) !"] });
  assert.deepEqual(lignesEvenements(10, config).aujourdhui, [titre, "🟡 **Jour légendaire** : 5 % de légendaires au lieu de 1 % !"]);
  assert.deepEqual(lignesEvenements(4, config).demain, ["🍀 Demain : Jour de Chance (le bouton Chance passe à 1 chance sur 2 au lieu de 1 sur 3) !"]);
  assert.deepEqual(lignesEvenements(5, config).aujourdhui, [titre, "🍀 **Jour de Chance** : le bouton Chance passe à 1 chance sur 2 au lieu de 1 sur 3 !"]);
  assert.deepEqual(lignesEvenements(8, config), {
    aujourdhui: [titre, "🔵 **Rare garanti** : un Pokémon rare garanti dans ta capture !"],
    demain: [],
  });
  assert.equal(lignesEvenements(7, config).demain[0], "🔵 Demain : Rare garanti (un Pokémon rare garanti dans ta capture) !");
  assert.deepEqual(lignesEvenements(12, config).demain, ["💯 Demain : Chance 100 % (le bouton Chance donne à coup sûr un Pokémon qui te manque) !"]);
  assert.deepEqual(lignesEvenements(13, config).aujourdhui, [titre, "💯 **Chance 100 %** : le bouton Chance donne à coup sûr un Pokémon qui te manque !"]);
  assert.deepEqual(lignesEvenements(17, config).aujourdhui, [titre, "🌈 **Skins augmentés** : skins 5 fois plus fréquents (Shiny 1,5 %, Doré 0,25 %) !"]);
});

test("Échanges : annoncés la veille et le jour de la bascule", () => {
  const config = { echanges: { premier: 15 } };
  assert.deepEqual(lignesBasculeEchanges(13, config), { aujourdhui: [], demain: [] });
  assert.deepEqual(lignesBasculeEchanges(14, config).demain, ["🤝 Demain : le Marché s'ouvre aux doubles des autres joueurs !"]);
  assert.equal(lignesBasculeEchanges(15, config).aujourdhui[0], "### 🤝 Nouveau : les Échanges !");
  assert.deepEqual(lignesBasculeEchanges(16, config), { aujourdhui: [], demain: [] });
  assert.deepEqual(lignesBasculeEchanges(15, {}), { aujourdhui: [], demain: [] });
});

test("cadeau de Noël : annoncé la veille, le 25 puis rappel le 26", () => {
  const config = { cadeau_noel: { dates: ["2026-12-25", "2026-12-26"], manquants: 25 } };
  assert.deepEqual(lignesCadeau("2026-12-23", "2026-12-24", config), { aujourdhui: [], demain: [] });
  assert.deepEqual(lignesCadeau("2026-12-24", "2026-12-25", config), {
    aujourdhui: [],
    demain: ["🎁 Demain : Cadeau de Noël (25 Pokémon qui te manquent, offerts à chaque collectionneur) !"],
  });
  assert.deepEqual(lignesCadeau("2026-12-25", "2026-12-26", config).aujourdhui, [
    "### 🎁 Joyeux Noël !",
    "Ton cadeau t'attend : 25 Pokémon qui te manquent ! Ouvre-le dans ton Pokédex (bouton 🎒 Jouer), aujourd'hui ou demain.",
  ]);
  assert.deepEqual(lignesCadeau("2026-12-26", "2026-12-27", config).aujourdhui, [
    "### 🎁 Dernier jour pour ton cadeau de Noël !",
    "Pas encore ouvert ? 25 Pokémon qui te manquent t'attendent dans ton Pokédex (bouton 🎒 Jouer) !",
  ]);
  assert.deepEqual(lignesCadeau("2026-12-27", "2026-12-28", config), { aujourdhui: [], demain: [] });
  assert.deepEqual(lignesCadeau("2026-12-25", "2026-12-26", {}), { aujourdhui: [], demain: [] }, "sans config : rien");
});

test("début de partie : bonus du jour en titre, celui de demain après le marché", () => {
  const debut = [20, 15, 10, 10, 5, 5];
  assert.deepEqual(lignesDebut(1, debut), { aujourdhui: ["### 🎉 Début de partie : +20 captures pour tous aujourd'hui !"], demain: ["🎉 Demain : +15 captures pour tous !"] });
  assert.deepEqual(lignesDebut(6, debut), { aujourdhui: ["### 🎉 Début de partie : +5 captures pour tous aujourd'hui (dernier jour) !"], demain: [] });
  assert.deepEqual(lignesDebut(7, debut), { aujourdhui: [], demain: [] });
  assert.deepEqual(lignesDebut(1, null), { aujourdhui: [], demain: [] }, "manche sans début de partie");
});

test("image d'une capture : au-delà de 9 cartes, skins, nouveaux puis les plus rares", async () => {
  const { index } = await loadPokedex();
  const petite = [{ id: 1, nouveau: false }, { id: 150, nouveau: true }];
  assert.deepEqual(cartesCapture(petite, index).map((c) => c.id), [1, 150], "9 cartes ou moins : ordre de capture");
  const prises = [...Array.from({ length: 20 }, (_, i) => ({ id: i + 1, nouveau: i % 2 === 0 })), { id: 150, nouveau: false }, { id: 16, nouveau: false, skin: "shiny" }];
  const cartes = cartesCapture(prises, index);
  assert.equal(cartes.length, 9);
  assert.deepEqual(cartes[0], { id: 16, etat: "double", skin: "shiny" });
  assert.ok(cartes.slice(1).every((c) => c.etat === "nouveau"), "puis les nouveaux");
  assert.ok(!cartes.some((c) => c.id === 150), "un double, même légendaire, passe après les nouveaux");
});

test("top : emoji du titre et favori ; ligne de série", () => {
  const top = lignesTop([{ username: "Sacha", total: 141, legendaires: 3, titre: { emoji: "👑" }, favori: "Mewtwo" }, { username: "Ondine", total: 12, legendaires: 0 }], 5);
  assert.deepEqual(top, ["1\\. 👑 Sacha ⭐ Mewtwo : 141/150 (🟡 3)", "2\\. Ondine : 12/150"]);
  assert.equal(ligneSerie({ j: 9, sr: 5, sm: 5 }, 10), "🔥 Série : 5 jours");
  assert.equal(ligneSerie({ j: 9, sr: 5, sm: 12 }, 10), "🔥 Série : 5 jours (record : 12 jours)");
  assert.equal(ligneSerie({ j: 7, sr: 5, sm: 5 }, 10), "🔥 Série : 0 jour (record : 5 jours)");
  assert.equal(ligneSerie({ j: 0 }, 10), null);
  assert.equal(ligneChance({ ce: 4, cg: 3 }), "🍀 Chance : 3 gains sur 4 essais");
  assert.equal(ligneChance({ ce: 1 }), "🍀 Chance : 0 gain sur 1 essai");
  assert.equal(ligneChance({ k: 0 }), null);
});

test("heure de publication : 8h10 en hiver, 9h10 en été (cron à 7h10 UTC)", () => {
  assert.equal(heurePublication(new Date(Date.UTC(2026, 11, 3))), "8h10");
  assert.equal(heurePublication(new Date(Date.UTC(2026, 6, 3))), "9h10");
});

test("récap : collections perdues depuis la veille (classement figé absent des actifs)", () => {
  const veille = [{ discordId: "1", username: "Sacha" }, { discordId: "2", username: "Ondine" }, { discordId: "3", username: "Pierre" }];
  assert.equal(ligneCollectionsPerdues(veille, [{ discordId: "1" }, { discordId: 2 }]), "💨 Collection perdue : Pierre");
  assert.equal(ligneCollectionsPerdues(veille, [{ discordId: "1" }]), "💨 Collections perdues : Ondine, Pierre");
  assert.equal(ligneCollectionsPerdues(veille, veille), null);
  assert.equal(ligneCollectionsPerdues(undefined, []), null, "sans classement de la veille");
});

test("récap et top : pseudos sans mention, rang au point échappé", () => {
  const index = indexer([{ id: 150, nom: "Mewtwo", rarete: "legendaire" }, { id: 25, nom: "Pikachu", rarete: "commun" }]);
  const lignes = lignesRecap(
    [
      { type: "skin", username: "Bob", id: 25, skin: "shiny" },
      { type: "legendaire", username: "Alice", id: 150 },
      { type: "skin", username: "Eve", id: 150, skin: "dore" },
      { type: "palier", valeur: 100, username: "Bob" },
      { type: "palier", valeur: 140, username: "Dan" },
      { type: "palier", valeur: 50, username: "Eve" },
      { type: "complete", rarete: "legendaire", username: "Alice" },
      { type: "complete", rarete: "rare", username: "Bob" },
      { type: "presque", username: "Chloé", id: 150 },
    ],
    index,
  );
  assert.deepEqual(lignes, [
    "🎨 Nouveaux skins : Eve (Mewtwo 👑), Bob (Pikachu 🌈)",
    "🟡 Nouveaux légendaires : Alice (Mewtwo)",
    "🔵 Collection rare complète : Bob",
    "🟡 Collection légendaire complète : Alice",
    "🎉 50/150 : Eve",
    "💯 100/150 : Bob",
    "🔥 140/150 : Dan",
    "⏳ Plus qu'un Pokémon : Chloé",
  ]);
  const top = lignesTop(
    [
      { username: "A", total: 90, legendaires: 2 },
      { username: "B", total: 90, legendaires: 2 },
      { username: "C", total: 12, legendaires: 0 },
    ],
    5,
  );
  assert.deepEqual(top, ["1\\. A : 90/150 (🟡 2)", "1\\. B : 90/150 (🟡 2)", "3\\. C : 12/150"]);
});

test("galerie des skins : tri Doré puis Shiny, carte la plus rare, n° ; image et encodage", () => {
  const index = indexer([
    { id: 1, nom: "Bulbizarre", rarete: "commun" },
    { id: 25, nom: "Pikachu", rarete: "commun" },
    { id: 6, nom: "Dracaufeu", rarete: "rare" },
    { id: 150, nom: "Mewtwo", rarete: "legendaire" },
  ]);
  const tri = trierGalerie(
    [
      { id: 25, skin: "shiny" },
      { id: 150, skin: "shiny" },
      { id: 1, skin: "dore" },
      { id: 6, skin: "shiny" },
      { id: 1, skin: "shiny" },
    ],
    index,
  );
  assert.deepEqual(
    tri.map((e) => `${e.skin}:${e.id}`),
    ["dore:1", "shiny:150", "shiny:6", "shiny:1", "shiny:25"],
  );
  assert.deepEqual(lireChampGalerie("dore:149"), { skin: "dore", id: 149 });
  assert.equal(lireChampGalerie("cosmos:1"), null);
  assert.equal(lireChampGalerie("shiny:151"), null, "Mew n'est jamais dans la galerie");
  // Encodage : n°, skin et pseudo ; au plus GALERIE_PAR_IMAGE cartes par image
  const cartes = [{ id: 150, skin: "dore", username: "Sacha <3" }, { id: 25, skin: "shiny", username: "Ondine" }];
  assert.deepEqual(decodeGalerie(encodeGalerie(cartes)), cartes);
  assert.equal(decodeGalerie("pas-du-json"), null);
  assert.equal(decodeGalerie(Buffer.from(JSON.stringify([[151, "o", "x"]])).toString("base64url")), null);
  assert.equal(decodeGalerie(encodeGalerie(Array.from({ length: 12 }, () => cartes[0]))).length, GALERIE_PAR_IMAGE);
  const svg = buildGalerieSvg(cartes.map((c) => ({ ...c, nom: index.nom(c.id), rarete: index.rarete(c.id), dataUrl: "" })));
  assert.ok(svg.includes(">Sacha &lt;3<"), "pseudo échappé sous la carte");
  assert.ok(svg.includes(">Ondine<"));
  assert.ok(!/font-size="(1\d|2[0-3])"/.test(svg), "aucun texte de moins de 24 px");
});

test("/pokemon : sous-commandes vitrine (favori), classement et skins", () => {
  const corps = (options) => ({ data: { name: "pokemon", options } });
  assert.deepEqual(sousCommandePokemon(corps([{ type: 1, name: "skins" }])), { vue: "skins", options: [] });
  assert.deepEqual(sousCommandePokemon(corps([{ type: 1, name: "classement" }])), { vue: "classement", options: [] });
  const favori = [{ type: 3, name: "favori", value: "150", focused: true }];
  assert.deepEqual(sousCommandePokemon(corps([{ type: 1, name: "vitrine", options: favori }])), { vue: "vitrine", options: favori });
  assert.deepEqual(sousCommandePokemon(corps(undefined)), { vue: "vitrine", options: [] });
});

test("réponses en Components V2 (image en grand) ; ♀ et ♂ dessinés, jamais écrits", () => {
  const v2 = enV2({ embeds: [{ title: "T", description: "D", image: { url: "https://x/i.png" } }], components: [] });
  assert.equal(v2.flags, 1 << 15);
  assert.equal(v2.content, undefined);
  assert.ok(JSON.stringify(v2).includes('"type":12'), "galerie");
  assert.equal(enV2({ content: "Fini" }).components[0].content, "Fini");
  const svg = buildCartesSvg([{ id: 29, etat: "nouveau", nom: "Nidoran♀", rarete: "commun", dataUrl: "" }]);
  assert.ok(!svg.includes("♀"));
  assert.ok(svg.includes(">Nidoran<"));
});

if (Redis.isFake) {
  // Remplace fetch (Discord) le temps d'un test
  async function avecDiscord(fn) {
    const vraiFetch = globalThis.fetch;
    const tokenAvant = process.env.DISCORD_TOKEN;
    process.env.DISCORD_TOKEN = "test";
    const appels = [];
    globalThis.fetch = async (url, opts = {}) => {
      appels.push({ url: String(url), method: opts.method ?? "GET", body: opts.body ? JSON.parse(opts.body) : null });
      return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
    };
    try {
      await fn(appels);
    } finally {
      globalThis.fetch = vraiFetch;
      if (tokenAvant === undefined) delete process.env.DISCORD_TOKEN;
      else process.env.DISCORD_TOKEN = tokenAvant;
    }
  }

  test("capture : une par jour, compteur du jour, pseudo enregistré (faux Redis)", async () => {
    await resetPokedex("test");
    const r = await actionCapturer("test", "u1", "Sacha", 1);
    assert.equal(r.statut, "ok");
    assert.equal(r.prises.length, 3);
    assert.equal((await actionCapturer("test", "u1", "Sacha", 1)).statut, "deja");
    assert.equal((await readJoueur("test", "u1")).n, "Sacha");
    assert.equal(await compteurJour("test", 1), 1);
    assert.equal((await actionCapturer("test", "u1", "Sacha", 2)).prises.length, 4);
    // Bonus collectif : en plus de la série
    assert.equal((await actionCapturer("test", "u1", "Sacha", 3, Math.random, 2)).prises.length, 7);
    // Rien dans l'espace public
    assert.equal(await readJoueur("public", "u1"), null);
    await resetPokedex("test");
  });

  test("palier de série : un Pokémon manquant en plus au 10e jour d'affilée (faux Redis)", async () => {
    await resetPokedex("test");
    for (let jour = 1; jour <= 9; jour++) assert.equal((await actionCapturer("test", "u1", "Sacha", jour)).serie, null);
    const avant = await readJoueur("test", "u1");
    const r = await actionCapturer("test", "u1", "Sacha", 10);
    assert.ok(r.serie && !avant.c[r.serie.id - 1], "un Pokémon qui manquait");
    assert.ok(r.nouveaux.includes(r.serie.id));
    assert.ok((await readJoueur("test", "u1")).c[r.serie.id - 1] > 0);
    const { index } = await loadPokedex();
    assert.equal(ligneRecompenseSerie(10, 1, index), `🔥 **Série de 10 jours : tu reçois ${index.nom(1)}, qui te manquait !**`);
    await resetPokedex("test");
  });

  test("skins : tirés à la capture, enregistrés, annoncés au récap (faux Redis)", async () => {
    await resetPokedex("test");
    // rng 0 : toujours le même commun, Doré au premier tirage, puis rien de neuf
    const r = await actionCapturer("test", "u1", "Sacha", 1, () => 0);
    assert.equal(r.prises[0].skin, "dore");
    assert.ok(r.prises.slice(1).every((p) => !p.skin), "un skin déjà Doré ne se regagne pas");
    assert.deepEqual(r.skins, [{ id: r.prises[0].id, skin: "dore" }]);
    assert.ok(r.moments.lignes.some((l) => l.startsWith("👑 **Skin Doré")));
    assert.ok(r.moments.lignes.some((l) => l.includes("« Premier skin »")));
    assert.equal((await readJoueur("test", "u1")).s[r.prises[0].id], "dore");
    assert.ok((await lireEvenements("test", 1)).some((e) => e.type === "skin" && e.username === "Sacha"));
    // Chance gagnante : tirage de skin sur le Pokémon gagné
    const c = await actionChance("test", "u2", "Ondine", 1, () => 0);
    assert.ok(c.gagne);
    assert.deepEqual(c.skins, [{ id: c.id, skin: "dore" }]);
    await resetPokedex("test");
  });

  test("cadeau de skin : mis de côté au skin gagné, bouton et ligne au panneau, ouvert comme une capture (faux Redis)", async () => {
    await resetPokedex("test");
    await writeState("test", { jour: 3, channelId: "c", messageId: "m", publishedAt: "2026-12-10T07:18:00.000Z", marche: [1, 2, 3, 4, 150], termine: null });
    // rng 0 : un commun Doré à la première carte → cadeau de 15 Pokémon
    const r = await actionCapturer("test", "u1", "Sacha", 3, () => 0);
    assert.deepEqual(r.skins, [{ id: r.prises[0].id, skin: "dore" }]);
    assert.deepEqual((await readJoueur("test", "u1")).ks, [{ id: r.prises[0].id, skin: "dore" }]);
    await avecDiscord(async (appels) => {
      await handleJouer("https://w", "test", "u1");
      const panneau = JSON.stringify(appels.at(-1).body);
      assert.ok(panneau.includes("pokedex_skin:t"), "bouton du cadeau");
      assert.ok(panneau.includes("Cadeau Doré : 15 Pokémon t'attendent !"));
      const avant = (await readJoueur("test", "u1")).c.reduce((a, b) => a + b, 0);
      await handleCadeauSkin("https://w", "test", "u1", "Sacha");
      const vue = JSON.stringify(appels.filter((a) => a.url.startsWith("https://w")).at(-1).body);
      assert.ok(vue.includes("👑 **Cadeau Doré : 15 Pokémon !"));
      assert.ok(vue.includes("/api/pokedex/cartes"));
      assert.ok(!vue.includes("pokedex_skin:t"), "bouton retiré une fois ouvert");
      const apres = await readJoueur("test", "u1");
      assert.equal(apres.c.reduce((a, b) => a + b, 0), avant + 15);
      assert.equal(apres.ks, undefined);
      // Plus rien à ouvrir
      assert.equal((await actionCadeauSkin("test", "u1", "Sacha", 3)).statut, "aucun");
    });
    await resetPokedex("test");
  });

  test("galerie des skins : premier détenteur seulement, permanente, sans annonce, /pokemon skins (faux Redis)", async () => {
    await resetPokedex("test");
    await effacerGalerie("test");
    // rng 0 : un commun Doré à la première carte
    const r = await actionCapturer("test", "u1", "Sacha", 1, () => 0);
    const id = r.prises[0].id;
    assert.ok(!r.moments.lignes.some((l) => l.includes("galerie")), "aucune annonce au joueur");
    assert.ok(!(await lireEvenements("test", 1)).some((e) => "galerie" in e), "rien de plus au récap");
    // Un second détenteur du même skin n'y entre pas
    const r2 = await actionCapturer("test", "u2", "Ondine", 1, () => 0);
    assert.deepEqual(r2.skins, [{ id, skin: "dore" }]);
    assert.deepEqual(await noterGalerie("test", "u3", "Pierre", [{ id, skin: "dore" }]), []);
    const galerie = await lireGalerie("test");
    assert.equal(galerie.length, 1);
    assert.equal(galerie[0].username, "Sacha");
    assert.equal(galerie[0].discordId, "u1");
    // Survit à la remise à zéro de la manche
    await resetPokedex("test");
    assert.equal((await lireGalerie("test")).length, 1, "permanente");
    // /pokemon skins : un seul bloc V2, une image par tranche de GALERIE_PAR_IMAGE
    await noterGalerie("test", "u4", "Brock", Array.from({ length: 10 }, (_, i) => ({ id: i + 30, skin: "shiny" })));
    const v2 = await buildGalerie("test");
    const bloc = v2.components[0];
    assert.equal(v2.components.length, 1);
    const images = bloc.components.filter((c) => c.type === 12);
    assert.equal(images.length, 2, "11 skins : 9 + 2");
    assert.ok(images.every((c) => c.items.length === 1), "une image par galerie, jamais en mosaïque");
    assert.ok(bloc.components[0].content.includes("👑 Doré : 1/150 · 🌈 Shiny : 10/150"));
    const premiere = decodeGalerie(new URL(images[0].items[0].media.url).searchParams.get("d"));
    assert.deepEqual(premiere[0], { id, skin: "dore", username: "Sacha" }, "Doré en tête");
    await avecDiscord(async (appels) => {
      await handleCommande("https://w", "test", "u1", "Sacha", null, "skins");
      const reponse = JSON.stringify(appels.at(-1).body);
      assert.ok(reponse.includes("Galerie des skins"), "sous-commande skins");
    });
    await effacerGalerie("test");
    assert.ok(JSON.stringify(await buildGalerie("test")).includes("Aucun skin pour l'instant"));
  });

  test("galerie des skins : reprise des collections actives, conflits signalés, dry-run sans écriture (faux Redis)", async () => {
    await resetPokedex("test");
    await effacerGalerie("test");
    await actionCapturer("test", "u1", "Sacha", 1, () => 0);
    const id = (await lireGalerie("test"))[0].id;
    await effacerGalerie("test");
    await actionCapturer("test", "u2", "Ondine", 1, () => 0);
    await effacerGalerie("test");
    const essai = await reprendreGalerie("test", { dryRun: true });
    assert.equal(essai.ajoutes.length, 1);
    assert.equal(essai.conflits.length, 1, "deux détenteurs du même skin");
    assert.equal((await lireGalerie("test")).length, 0, "dry-run : rien d'écrit");
    await reprendreGalerie("test");
    const [entree] = await lireGalerie("test");
    assert.equal(entree.id, id);
    assert.equal(entree.at, null, "date d'obtention inconnue");
    assert.equal((await reprendreGalerie("test")).ajoutes.length, 0, "déjà repris");
    await resetPokedex("test");
    await effacerGalerie("test");
  });

  test("Chance : une par jour, nouveau Pokémon enregistré, victoire possible (faux Redis)", async () => {
    await resetPokedex("test");
    const perdu = await actionChance("test", "u1", "Sacha", 1, () => 0.99);
    assert.equal(perdu.statut, "ok");
    assert.equal(perdu.gagne, false);
    assert.equal((await readJoueur("test", "u1")).k, 1);
    assert.equal((await actionChance("test", "u1", "Sacha", 1, () => 0)).statut, "deja");
    // Il ne manque que Mewtwo : la Chance gagnante complète le Pokédex
    const { Redis: R } = await import("@upstash/redis");
    const j = nouveauJoueur("Ondine");
    for (let n = 1; n <= 149; n++) j.c[n - 1] = 1;
    await new R({ url: "x", token: "x" }).set("pokedex:test:joueur:u2", JSON.stringify(j));
    const r = await actionChance("test", "u2", "Ondine", 2, () => 0);
    assert.ok(r.gagne);
    assert.equal(r.id, 150);
    assert.ok(r.victoire);
    await resetPokedex("test");
  });

  test("cadeau de Noël : une fois par joueur, seulement les jours du cadeau, victoire possible (faux Redis)", async () => {
    await resetPokedex("test");
    assert.equal((await actionCadeau("test", "u1", "Sacha", 20, "2026-12-24")).statut, "indisponible");
    const r = await actionCadeau("test", "u1", "Sacha", 20, "2026-12-25");
    assert.equal(r.statut, "ok");
    assert.equal(r.apres.total, 25);
    assert.equal((await readJoueur("test", "u1")).cn, "2026-12-25");
    assert.equal((await actionCadeau("test", "u1", "Sacha", 21, "2026-12-26")).statut, "deja");
    // Il manque moins de 25 Pokémon : le cadeau complète le Pokédex
    const { Redis: R } = await import("@upstash/redis");
    const j = nouveauJoueur("Ondine");
    for (let n = 1; n <= 140; n++) j.c[n - 1] = 1;
    await new R({ url: "x", token: "x" }).set("pokedex:test:joueur:u2", JSON.stringify(j));
    const v = await actionCadeau("test", "u2", "Ondine", 21, "2026-12-26");
    assert.equal(v.ids.length, 10);
    assert.ok(v.victoire);
    await resetPokedex("test");
  });

  test("début de partie : figé au lancement, captures en plus de J1 à J6, rien pour une manche lancée sans (faux Redis)", async () => {
    await resetPokedex("test");
    const { config } = await loadPokedex();
    await avecDiscord(async (appels) => {
      // Dernière réponse du panneau (webhook), après l'édition éventuelle du compteur public
      const panneau = () => JSON.stringify(appels.filter((a) => a.url.startsWith("https://w")).at(-1).body);
      await postPokedex("salon-test", { force: true, isPublic: false });
      assert.deepEqual((await readState("test")).debut, config.debut_riche, "copie au lancement");
      assert.ok(JSON.stringify(appels.at(-1).body).includes("Début de partie : +20 captures pour tous aujourd'hui !"));
      await handleJouer("https://w", "test", "u1");
      assert.ok(panneau().includes("Capturer (23)"));
      await handleCapturer("https://w", "test", "u1", "Sacha");
      const texte = panneau();
      assert.ok(texte.includes("23 captures"));
      assert.ok(texte.includes("Demain : 19 captures."), "série + début de partie de demain");
      assert.equal((await readJoueur("test", "u1")).b, 1, "hors série");
      await postPokedex("salon-test", { force: true, isPublic: false });
      assert.deepEqual((await readState("test")).debut, config.debut_riche, "gardé d'un jour à l'autre");
      // Manche lancée avant le début de partie (état sans `debut`) : rien, même au jour 2
      const st = await readState("test");
      await writeState("test", { ...st, debut: undefined });
      await postPokedex("salon-test", { force: true, isPublic: false });
      assert.equal((await readState("test")).debut ?? null, null);
      assert.ok(!JSON.stringify(appels.at(-1).body).includes("Début de partie"));
      await handleJouer("https://w", "test", "u2");
      assert.ok(panneau().includes("Capturer (3)"));
    });
    await resetPokedex("test");
  });

  test("cadeau de Noël dans Discord : bouton en tête du panneau, résultat par rareté, puis absent (faux Redis)", async () => {
    await resetPokedex("test");
    await writeState("test", { jour: 20, channelId: "c", messageId: "m", publishedAt: "2026-12-25T07:18:00.000Z", marche: [1, 2, 3, 4, 150], termine: null });
    await avecDiscord(async (appels) => {
      await handleJouer("https://w", "test", "u1");
      const boutons = (corps) => corps.components.flatMap((c) => c.components ?? []).flatMap((c) => (c.type === 1 ? c.components : [c]));
      const panneau = appels.at(-1).body;
      assert.equal(boutons(panneau).find((b) => b.custom_id?.startsWith("pokedex_"))?.custom_id, "pokedex_cadeau:t", "Cadeau en premier");
      assert.ok(JSON.stringify(panneau).includes("🎁 Cadeau de Noël : 25 Pokémon qui te manquent t'attendent !"));
      await handleCadeau("https://w", "test", "u1", "Sacha");
      const apres = appels.at(-1).body;
      const texte = JSON.stringify(apres);
      assert.ok(texte.includes("🎁 **Cadeau de Noël : 25 Pokémon ! 25/150 (+25)**"));
      assert.ok(texte.includes("/api/pokedex/cartes?d="), "les plus rares en image");
      assert.ok(!boutons(apres).some((b) => b.custom_id === "pokedex_cadeau:t"), "bouton retiré une fois ouvert");
      assert.ok(!texte.includes("t'attendent"));
      assert.ok(apres.components.flatMap((c) => c.components ?? []).filter((c) => c.type === 1).every((row) => row.components.length <= 5));
    });
    // Hors des dates du cadeau : ni bouton ni ligne
    await writeState("test", { jour: 22, channelId: "c", messageId: "m", publishedAt: "2026-12-27T07:18:00.000Z", marche: [1, 2, 3, 4, 150], termine: null });
    await avecDiscord(async (appels) => {
      await handleJouer("https://w", "test", "u3");
      assert.ok(!JSON.stringify(appels.at(-1).body).includes("pokedex_cadeau"));
    });
    await resetPokedex("test");
  });

  test("tirage au sort : pas au lancement, élu parmi les joueurs de la veille, bonus à l'ouverture du panneau, le jour même (faux Redis)", async () => {
    await resetPokedex("test");
    await avecDiscord(async (appels) => {
      await postPokedex("salon-test", { force: true, isPublic: false });
      assert.equal((await readState("test")).tirage, null, "jour 1 : pas de tirage");
      await actionCapturer("test", "u1", "Sacha", 1);
      await actionCapturer("test", "u2", "Ondine", 1);
      // Jour 2 : rng 0 → premier des joueurs de la veille
      await postPokedex("salon-test", { force: true, isPublic: false, rng: () => 0 });
      const state = await readState("test");
      assert.ok(["u1", "u2"].includes(state.tirage.discordId));
      const elu = state.tirage.discordId;
      const autre = elu === "u1" ? "u2" : "u1";
      assert.ok(JSON.stringify(state.embeds).includes(JSON.stringify(ligneTirage(state.tirage)).slice(1, -1)), "annoncé dans le message du jour");
      assert.ok(!JSON.stringify(state.embeds).includes("<@"), "sans mention");
      // L'élu ouvre son panneau : bonus reçu, carte affichée
      const avant = (await readJoueur("test", elu)).c.reduce((a, b) => a + b, 0);
      await handleJouer("https://w", "test", elu);
      const panneau = JSON.stringify(appels.filter((a) => a.url.startsWith("https://w")).at(-1).body);
      assert.ok(panneau.includes("🎲 **Tirage au sort : tu gagnes"));
      assert.ok(panneau.includes("/api/pokedex/cartes"));
      const apres = await readJoueur("test", elu);
      assert.equal(apres.c.reduce((a, b) => a + b, 0), avant + 1);
      assert.equal(apres.tb, 2);
      // Une seule fois ; rien pour les autres
      await handleJouer("https://w", "test", elu);
      assert.ok(!JSON.stringify(appels.filter((a) => a.url.startsWith("https://w")).at(-1).body).includes("Tirage au sort"));
      await handleJouer("https://w", "test", autre);
      assert.ok(!JSON.stringify(appels.filter((a) => a.url.startsWith("https://w")).at(-1).body).includes("Tirage au sort"));
      // Jour 3 : personne n'a capturé au jour 2 → pas de tirage ; le bonus d'hier est perdu
      await postPokedex("salon-test", { force: true, isPublic: false });
      assert.equal((await readState("test")).tirage, null);
    });
    await resetPokedex("test");
  });

  test("Chance dans Discord : bouton du panneau, 3 Poké Balls, puis grisé (faux Redis)", async () => {
    await resetPokedex("test");
    await writeState("test", { jour: 1, channelId: "c", messageId: "m", marche: [1, 2, 3, 4, 150], termine: null });
    await avecDiscord(async (appels) => {
      await handleChance("https://w", "test", "u1");
      const vue = JSON.stringify(appels.at(-1).body);
      assert.ok(vue.includes("/api/pokedex/pokeballs?n=3"));
      for (const n of [1, 2, 3]) assert.ok(vue.includes(`"pokedex_ball:t:${n}"`));
      await handlePokeball("https://w", "test", "u1", "Sacha");
      const apres = appels.at(-1).body;
      const texte = JSON.stringify(apres);
      assert.ok(texte.includes("Pas de chance") || texte.includes("Félicitations"));
      const boutons = apres.components.flatMap((c) => c.components ?? []).flatMap((c) => (c.type === 1 ? c.components : [c]));
      const chance = boutons.find((b) => b.custom_id === "pokedex_chance:t");
      assert.ok(chance?.disabled, "Chance grisée une fois tentée");
      const marche = boutons.find((b) => b.custom_id === "pokedex_marche:t");
      assert.ok(marche?.disabled, "Marché grisé sans double à échanger");
      assert.ok(apres.components.flatMap((c) => c.components ?? []).filter((c) => c.type === 1).every((row) => row.components.length <= 5));
    });
    await resetPokedex("test");
  });

  test("Chance 100 % dans Discord : une seule Poké Ball, toujours gagnante (faux Redis)", async () => {
    await resetPokedex("test");
    await writeState("test", { jour: 13, channelId: "c", messageId: "m", marche: [1, 2, 3, 4, 150], termine: null });
    await avecDiscord(async (appels) => {
      await handleChance("https://w", "test", "u1");
      const vue = JSON.stringify(appels.at(-1).body);
      assert.ok(vue.includes("/api/pokedex/pokeballs?n=1"));
      assert.ok(vue.includes("Chance 100 %"));
      assert.ok(vue.includes(`"pokedex_ball:t:1"`) && !vue.includes(`"pokedex_ball:t:2"`));
      await handlePokeball("https://w", "test", "u1", "Sacha");
      assert.ok(JSON.stringify(appels.at(-1).body).includes("Félicitations"));
    });
    await resetPokedex("test");
  });

  test("Jour de Chance dans Discord : 2 Poké Balls et image à 2 balles (faux Redis)", async () => {
    await resetPokedex("test");
    await writeState("test", { jour: 5, channelId: "c", messageId: "m", marche: [1, 2, 3, 4, 150], termine: null });
    await avecDiscord(async (appels) => {
      await handleChance("https://w", "test", "u1");
      const vue = JSON.stringify(appels.at(-1).body);
      assert.ok(vue.includes("/api/pokedex/pokeballs?n=2"));
      assert.ok(vue.includes("Jour de Chance"));
      assert.ok(vue.includes(`"pokedex_ball:t:2"`) && !vue.includes(`"pokedex_ball:t:3"`));
    });
    await resetPokedex("test");
  });

  test("compteur : l'édition du message garde la mention du lancement (faux Redis)", async () => {
    await resetPokedex("test");
    const state = { jour: 1, channelId: "c", messageId: "m", marche: [], termine: null, embeds: [{ title: "T", description: "D" }], components: [], roleId: "r1" };
    await avecDiscord(async (appels) => {
      await majCompteur("test", state, { force: true });
      const patch = appels.find((a) => a.method === "PATCH");
      assert.ok(JSON.stringify(patch.body).includes("<@&r1>"), "mention conservée");
      assert.deepEqual(patch.body.allowed_mentions, { parse: [], roles: ["r1"] });
    });
    await resetPokedex("test");
  });

  test("compteur : une action édite le pied malgré le limiteur, un rattrapage l'attend (faux Redis)", async () => {
    await resetPokedex("test");
    const state = { jour: 1, channelId: "c", messageId: "m", marche: [], termine: null, embeds: [{ title: "T", description: "D" }], components: [] };
    await avecDiscord(async (appels) => {
      await actionCapturer("test", "u1", "Sacha", 1);
      assert.ok(await majCompteur("test", state), "rattrapage (ouverture du panneau) : réserve le limiteur");
      await actionCapturer("test", "u2", "Ondine", 1);
      assert.equal(await majCompteur("test", state), false, "rattrapage dans les 30 s : attend");
      assert.ok(await majCompteur("test", state, { limiter: false }), "capture : édite sans attendre");
      const patchs = appels.filter((a) => a.method === "PATCH");
      assert.ok(JSON.stringify(patchs.at(-1).body).includes("2 collectionneurs"));
      assert.equal(await majCompteur("test", state, { limiter: false }), false, "pied déjà à jour : pas de PATCH");
    });
    await resetPokedex("test");
  });

  test("Échanges entre joueurs : menu sans image, notification, un échange subi par jour, récap (faux Redis)", async () => {
    await resetPokedex("test");
    const { index } = await loadPokedex();
    const [c1, c2, c3, c4] = index.parRarete.commun;
    const redis = new Redis({ url: "x", token: "x" });
    const ecrire = async (id, pseudo, exemplairesParId) => {
      const j = nouveauJoueur(pseudo);
      for (const [n, k] of exemplairesParId) j.c[n - 1] = k;
      await redis.set(`pokedex:test:joueur:${id}`, JSON.stringify(j));
      await redis.sadd("pokedex:test:inscrits", id);
    };
    await ecrire("u1", "Sacha", [[c1, 3]]);
    await ecrire("u2", "Ondine", [[c2, 2], [c3, 2]]);
    await ecrire("u3", "Pierre", [[c4, 2]]);
    await writeState("test", { jour: 15, channelId: "c", messageId: "m", marche: [c4], termine: null });
    await avecDiscord(async (appels) => {
      await handleMarche("https://w", "test", "u1");
      const vue = appels.at(-1).body;
      const texte = JSON.stringify(vue);
      assert.ok(texte.includes("Échanges du jour 15"));
      assert.ok(texte.includes(`"value":"${c2}:u2"`) && texte.includes("double de Ondine"));
      assert.ok(texte.includes(`"value":"${c4}:u3"`), "le Pokémon d'un joueur passe avant le même au marché");
      assert.ok(!texte.includes("/api/pokedex/cartes"), "menu sans image");
      await handleEchange("https://w", "test", "u1", "Sacha", "15", `${c2}:u2`);
      assert.ok(JSON.stringify(appels.at(-1).body).includes("Tu donnes"));
    });
    const sacha = await readJoueur("test", "u1");
    const ondine = await readJoueur("test", "u2");
    assert.deepEqual([sacha.c[c1 - 1], sacha.c[c2 - 1], sacha.m], [2, 1, 15]);
    assert.deepEqual([ondine.c[c1 - 1], ondine.c[c2 - 1], ondine.r], [1, 1, 15]);
    assert.deepEqual(ondine.e, [{ n: "Sacha", d: c2, r: c1, j: 15 }]);
    // Ondine a déjà subi un échange aujourd'hui : Pierre ne peut pas prendre son c3
    assert.equal((await actionEchangerJoueur("test", "u3", "Pierre", 15, c3, "u2")).statut, "indisponible");
    const evenements = await lireEvenements("test", 15);
    assert.ok(lignesRecap(evenements, index).includes("🤝 Échanges : Sacha ⇄ Ondine"));
    // Récap avec top : seuls les échanges du top sont détaillés
    assert.ok(lignesRecap(evenements, index, new Set(["Ondine"])).includes("🤝 Échanges : Sacha ⇄ Ondine"));
    assert.ok(lignesRecap(evenements, index, new Set(["Pierre"])).includes("🤝 1 échange"));
    // Ondine voit l'échange à chaque visite du jour, puis il est effacé le lendemain
    const panneauOndine = async () => {
      let panneau = null;
      await avecDiscord(async (appels) => {
        await handleJouer("https://w", "test", "u2");
        panneau = appels.map((a) => JSON.stringify(a.body)).find((t) => t.includes("Mon Pokédex"));
      });
      return panneau;
    };
    for (let visite = 0; visite < 2; visite++) assert.ok((await panneauOndine()).includes(`Sacha a échangé ton double de ${index.nom(c2)}`));
    assert.equal((await readJoueur("test", "u2")).e.length, 1);
    await writeState("test", { jour: 16, channelId: "c", messageId: "m", marche: [c4], termine: null });
    assert.ok(!(await panneauOndine()).includes("a échangé ton double"));
    assert.equal((await readJoueur("test", "u2")).e, undefined);
    // Ancien format sans jour : affiché une fois, puis effacé
    await redis.set("pokedex:test:joueur:u2", JSON.stringify({ ...(await readJoueur("test", "u2")), e: [{ n: "Sacha", d: c2, r: c1 }] }));
    assert.ok((await panneauOndine()).includes("Sacha a échangé ton double"));
    assert.equal((await readJoueur("test", "u2")).e, undefined);
    await resetPokedex("test");
  });

  test("série reconstituée et favori par /pokemon, autocomplétion (faux Redis)", async () => {
    await resetPokedex("test");
    const { index } = await loadPokedex();
    const redis = new Redis({ url: "x", token: "x" });
    // Joueur d'avant le suivi de la série : a capturé les jours 2, 3 et 4
    const j = nouveauJoueur("Sacha");
    j.c[0] = 1; // Bulbizarre
    j.c[149] = 1; // Mewtwo
    j.j = 4;
    await redis.set("pokedex:test:joueur:u1", JSON.stringify(j));
    await redis.sadd("pokedex:test:inscrits", "u1");
    for (const d of [2, 3, 4]) await redis.sadd(`pokedex:test:joueurs:${d}`, "u1");
    await writeState("test", { jour: 5, channelId: "c", messageId: "m", marche: [1], termine: null });
    const lu = await readJoueur("test", "u1");
    assert.deepEqual([lu.sr, lu.sm], [3, 3]);
    // Favori : nom sans accent ni majuscule, Pokémon non possédé refusé
    assert.equal(resoudrePokemon("mewtwo", index), 150);
    assert.equal(resoudrePokemon("150", index), 150);
    assert.equal(resoudrePokemon("151", index), null, "Mew n'est pas un favori possible");
    assert.equal((await actionFavori("test", "u1", "Sacha", 5, 25)).statut, "absent");
    assert.deepEqual(await choixFavori("test", "u1", "mew"), [{ name: "Mewtwo", value: "150" }]);
    assert.deepEqual(
      (await choixFavori("test", "u1", "")).map((c) => c.name),
      ["Mewtwo", "Bulbizarre"],
      "les plus rares d'abord",
    );
    await avecDiscord(async (appels) => {
      await handleCommande("https://w", "test", "u1", "Sacha", "150");
      const vue = JSON.stringify(appels.find((a) => JSON.stringify(a.body).includes("Pokédex de"))?.body);
      assert.ok(vue.includes("⭐ Mewtwo est ton nouveau favori !"));
      assert.ok(vue.includes("/api/pokedex/vitrine?d=f150"), "favori en tête de la vitrine, avec son étoile");
      assert.ok(vue.includes("🌱 Dresseur en herbe"));
      assert.ok(vue.includes("🔥 Série : 3 jours"));
    });
    assert.equal((await readJoueur("test", "u1")).f, 150);
    await resetPokedex("test");
  });

  test("victoire : Mew au premier complet, un seul gagnant, événements du récap (faux Redis)", async () => {
    await resetPokedex("test");
    const { Redis: R } = await import("@upstash/redis");
    const redis = new R({ url: "x", token: "x" });
    // u1 : tout sauf Mewtwo, un double de légendaire ; u2 : pareil
    for (const id of ["u1", "u2"]) {
      const j = nouveauJoueur(id === "u1" ? "Sacha" : "Ondine");
      for (let n = 1; n <= 149; n++) j.c[n - 1] = 1;
      j.c[143] = 2; // Artikodin ×2
      await redis.set(`pokedex:test:joueur:${id}`, JSON.stringify(j));
      await redis.sadd("pokedex:test:inscrits", id);
    }
    const r1 = await actionEchanger("test", "u1", "Sacha", 3, [150], 150);
    assert.equal(r1.statut, "ok");
    assert.ok(r1.victoire);
    assert.ok(r1.apres.special, "Mew offert");
    assert.ok(r1.moments.lignes.some((l) => l.includes("Légendaire n°5/5 : Mewtwo")));
    const r2 = await actionEchanger("test", "u2", "Ondine", 3, [150], 150);
    assert.equal(r2.victoire, false, "un seul gagnant");
    assert.ok(!r2.apres.special);
    const evenements = await lireEvenements("test", 3);
    assert.equal(evenements.filter((e) => e.type === "legendaire").length, 2);
    assert.equal((await actionTransformer("test", "u1", "Sacha", 3, "legendaire")).statut, "interdit");
    await resetPokedex("test");
  });

  test("annonce de victoire : récap du jour avant le classement final (faux Redis)", async () => {
    await resetPokedex("test");
    await writeState("test", { jour: 3, channelId: "c", messageId: "m", publishedAt: "2026-12-10T07:18:00.000Z", marche: [150], termine: null, embeds: [{ title: "T", description: "D" }] });
    const { Redis: R } = await import("@upstash/redis");
    const j = nouveauJoueur("Sacha");
    for (let n = 1; n <= 149; n++) j.c[n - 1] = 1;
    j.c[143] = 2; // Artikodin ×2
    await new R({ url: "x", token: "x" }).set("pokedex:test:joueur:u1", JSON.stringify(j));
    const r = await actionEchanger("test", "u1", "Sacha", 3, [150], 150);
    assert.ok(r.victoire);
    await avecDiscord(async (appels) => {
      assert.ok(await annoncerVictoire("test", "u1", r.joueur));
      const texte = JSON.stringify(appels.find((a) => a.method === "POST").body);
      assert.ok(texte.includes("📊 Aujourd'hui"));
      assert.ok(texte.includes("🟡 Nouveaux légendaires : Sacha (Mewtwo)"));
      assert.ok(texte.indexOf("📊 Aujourd'hui") < texte.indexOf("Classement final"), "récap avant le classement");
    });
    assert.equal((await readState("test")).termine.username, "Sacha");
    await resetPokedex("test");
  });

  test("collection expirée : sortie des actifs, marquée perdue, puis nouveau départ (faux Redis)", async () => {
    await resetPokedex("test");
    await actionCapturer("test", "u1", "Sacha", 1);
    await actionCapturer("test", "u2", "Ondine", 1);
    const { Redis: R } = await import("@upstash/redis");
    await new R({ url: "x", token: "x" }).del("pokedex:test:joueur:u2"); // TTL écoulé
    const actifs = await lireJoueursActifs("test");
    assert.deepEqual(actifs.map((a) => a.discordId), ["u1"]);
    assert.ok(await estPerdu("test", "u2"));
    const r = await actionCapturer("test", "u2", "Ondine", 40);
    assert.ok(r.perdu);
    assert.equal(r.prises.length, 3, "nouveau départ sans bonus");
    assert.deepEqual((await lireJoueursActifs("test")).map((a) => a.discordId).sort(), ["u1", "u2"]);
    await resetPokedex("test");
  });

  test("récap du lendemain : collection expirée annoncée une fois (faux Redis)", async () => {
    await resetPokedex("test");
    await avecDiscord(async (appels) => {
      await postPokedex("salon-test", { force: true, isPublic: false, pnj: true });
      await postPokedex("salon-test", { force: true, isPublic: false, pnj: true });
      const { Redis: R } = await import("@upstash/redis");
      await new R({ url: "x", token: "x" }).del("pokedex:test:joueur:pnj-1"); // TTL écoulé
      await postPokedex("salon-test", { force: true, isPublic: false });
      await postPokedex("salon-test", { force: true, isPublic: false });
      const posts = appels.filter((a) => a.method === "POST").map((p) => JSON.stringify(p.body));
      assert.ok(!posts[1].includes("Collection perdue"));
      assert.ok(posts[2].includes("💨 Collection perdue : Josette"));
      assert.ok(!posts[3].includes("Collection perdue"), "annoncée une seule fois");
    });
    await resetPokedex("test");
  });

  test("salon de test : jamais de ping, Components V2, 5 PNJ, récap et top du lendemain, /pokemon (faux Redis)", async () => {
    await resetPokedex("test");
    await resetPokedex("public");
    await avecDiscord(async (appels) => {
      // noPing: false volontaire : le verrou interne doit suffire hors public
      await postPokedex("salon-test", { force: true, noPing: false, isPublic: false, pnj: true });
      await postPokedex("salon-test", { force: true, noPing: false, isPublic: false, pnj: true });
      const posts = appels.filter((a) => a.method === "POST");
      assert.equal(posts.length, 2);
      for (const p of posts) {
        assert.equal(p.body.content, undefined);
        assert.equal(p.body.allowed_mentions, undefined);
        assert.ok(!JSON.stringify(p.body).includes("<@"), "aucune mention");
        assert.equal(p.body.flags, 1 << 15, "Components V2");
      }
      assert.ok(appels.every((a) => !a.url.includes("/roles")), "aucune lecture des rôles");
      assert.equal((await lireJoueursActifs("test")).length, 5);
      const texte = JSON.stringify(posts[1].body);
      assert.ok(texte.includes("Pokédex : jour 2"));
      assert.ok(texte.includes("🏆 Classement général"));
      // 5 PNJ la veille : sous le premier palier, pas de bonus
      assert.deepEqual((await readState("test")).collectif, { joueurs: 5, captures: 0 });
      assert.ok(texte.includes("0 collectionneur aujourd'hui (+1 capture demain à 20)"), "objectif dans le pied");
      const patchs = appels.filter((a) => a.method === "PATCH");
      assert.ok(JSON.stringify(patchs.at(-1).body).includes("5 collectionneurs"), "compteur des PNJ");
      assert.ok(texte.includes("Marché du jour"));
      const state = await readState("test");
      assert.equal(state.jour, 2);
      assert.equal(state.marche.length, 6);
      const vitrine = JSON.stringify(await buildVitrine("test", "pnj-1"));
      assert.ok(vitrine.includes("Pokédex de Josette"));
      assert.ok(vitrine.includes("sur 5 collectionneurs"));
      // Total du 1er rappelé aux autres, jamais au 1er
      const vitrines = await Promise.all([1, 2, 3, 4, 5].map(async (n) => JSON.stringify(await buildVitrine("test", `pnj-${n}`))));
      const premier = vitrines.filter((v) => v.includes("🏆 1er sur"));
      assert.ok(premier.length && premier.every((v) => !v.includes("le 1er en a")));
      assert.ok(vitrines.filter((v) => !v.includes("🏆 1er sur")).every((v) => /\(le 1er en a \d+\)/.test(v)));
      assert.ok(vitrine.includes("/api/pokedex/vitrine?d="));
      assert.ok(!vitrine.includes("pokedex_jouer"), "pas de bouton Jouer dans /pokemon");
      assert.ok(!vitrine.includes("<#salon-test>") && !vitrine.includes("♻️"), "ni renvoi vers le salon ni doubles");
      const absent = JSON.stringify(await buildVitrine("test", "inconnu"));
      assert.ok(absent.includes("Tu n'as encore aucun Pokémon") && absent.includes("<#salon-test>"));
      assert.equal(await readState("public"), null);

      // 20 collectionneurs au jour 2 : +1 capture pour tous au jour 3, annoncée dans le récap
      for (let i = 0; i < 15; i++) await actionCapturer("test", `u${i}`, `Dresseur ${i}`, 2);
      await postPokedex("salon-test", { force: true, isPublic: false });
      assert.deepEqual((await readState("test")).collectif, { joueurs: 20, captures: 1 });
      assert.ok(JSON.stringify(appels.at(-1).body).includes("🤝 20 collectionneurs : +1 capture pour tous aujourd'hui !"));
      assert.equal((await actionCapturer("test", "nouveau", "Pierre", 3, Math.random, (await readState("test")).collectif.captures)).prises.length, 4);

      // Salon public : jamais de PNJ, même demandés
      await postPokedex("salon-public", { force: true, noPing: true, isPublic: true, pnj: true });
      assert.equal((await lireJoueursActifs("public")).length, 0);
      // Partie terminée ou en pause : le cron ne publie plus
      const pub = await readState("public");
      await writeState("public", { ...pub, pause: true });
      assert.equal((await postPokedex("salon-public", { isPublic: true, requireActiveState: true })).reason, "pause");
      await writeState("public", { ...pub, termine: { username: "Sacha", jour: 1 } });
      assert.equal((await postPokedex("salon-public", { isPublic: true, force: true })).reason, "termine");
    });
    await resetPokedex("test");
    await resetPokedex("public");
  });

  test("classement complet figé à la clôture du jour, avant les captures du lendemain, effacé par le reset (faux Redis)", async () => {
    await resetPokedex("test");
    await avecDiscord(async (appels) => {
      await postPokedex("salon-test", { force: true, isPublic: false, pnj: true });
      assert.equal(await lireClassement("test", 0), null, "rien au lancement");
      assert.ok(JSON.stringify(enV2(await buildClassement("test"))).includes("Aucun classement pour l'instant"));
      // Le dry-run n'enregistre rien
      await postPokedex("salon-test", { dryRun: true, isPublic: false });
      assert.equal(await lireClassement("test", 1), null);
      const avant = (await lireJoueursActifs("test")).length;
      await postPokedex("salon-test", { force: true, isPublic: false, now: new Date("2026-12-14T07:18:00Z") });
      const fige = await lireClassement("test", 1);
      assert.equal(fige.jour, 1);
      assert.equal(fige.at, "2026-12-14T07:18:00.000Z");
      assert.equal(fige.classement.length, avant, "tous les joueurs, pas seulement le top");
      const top = JSON.stringify((await readState("test")).embeds);
      for (const ligne of lignesTop(fige.classement, 5)) assert.ok(top.includes(JSON.stringify(ligne).slice(1, -1)), "même classement que le top publié");
      // Une capture du jour 2 ne change pas le classement figé du jour 1
      await actionCapturer("test", "u-tard", "Retardataire", 2);
      assert.equal((await lireClassement("test", 1)).classement.length, avant);
      // /pokemon classement : tout le classement figé, sans mention, en V2
      await handleCommande("https://w", "test", "pnj1", null, null, "classement");
      const reponse = JSON.stringify(appels.filter((a) => a.url.startsWith("https://w")).at(-1).body);
      assert.ok(reponse.includes("classement à la fin du jour 1"));
      for (const r of fige.classement) assert.ok(reponse.includes(r.username));
      assert.ok(!reponse.includes("Retardataire"), "pas les captures du jour en cours");
      assert.ok(!reponse.includes("<@"), "aucune mention");
      // Trop de joueurs pour un message : coupé, « et N autres »
      const foule = Array.from({ length: 200 }, (_, i) => ({ discordId: `f${i}`, username: `Collectionneur ${i}`, total: 200 - i, legendaires: 0, titre: { emoji: "🌱", nom: "Dresseur en herbe" }, favori: null }));
      await enregistrerClassement("test", 1, foule);
      const v2 = enV2(await buildClassement("test"));
      const texte = JSON.stringify(v2);
      assert.ok(/et \d+ autres/.test(texte));
      assert.ok(v2.components.flatMap((c) => c.components ?? [c]).reduce((n, c) => n + (c.content?.length ?? 0), 0) <= 4000, "limite de Discord");
    });
    await resetPokedex("test");
    assert.equal(await lireClassement("test", 1), null, "effacé par le reset");
  });
}
