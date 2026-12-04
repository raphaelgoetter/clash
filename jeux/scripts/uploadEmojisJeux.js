#!/usr/bin/env node
// uploadEmojisJeux.js
// Rend en PNG 128×128, en mémoire, les emojis d'application d'un jeu et les
// uploade sur Discord ; les IDs sont écrits dans la config du jeu (à
// committer : config statique, jamais lue depuis Discord au runtime).
//   blackjack : 53 cartes (coins de carte + dos, jeux/services/cartesEmojis.js),
//               `carte_<rang>_<couleur>`, `carte_dos` → jeux/data/blackjack/cartes.json
//   gobelet   : 6 dés ivoire (jeux/services/desGobelet.js), `gobelet_de_<valeur>`
//               → jeux/data/gobelet/des.json
//
// Usage :
//   node jeux/scripts/uploadEmojisJeux.js <blackjack|gobelet> [--remplacer]
//   node jeux/scripts/uploadEmojisJeux.js <blackjack|gobelet> --dry-run [--out <dossier>]
//
// --remplacer : supprime d'abord les emojis d'application du même nom (sinon
//               l'upload échoue sur un nom déjà pris)
// --dry-run   : aucun appel Discord, écrit les PNG dans --out (défaut temp/<jeu>)

import "../env.js";

import fs from "fs/promises";
import path from "path";
import { Resvg } from "@resvg/resvg-js";
import { readGameFontPaths } from "@clash/commun/blobAssets.js";
import {
  CARTES_CONFIG_PATH,
  buildCarteSvg,
  buildDosSvg,
  loadCartesConfig,
  tousLesEmojisCartes,
} from "../services/cartesEmojis.js";
import {
  DES_GOBELET_CONFIG_PATH,
  buildDeGobeletSvg,
  loadDesGobeletConfig,
  tousLesEmojisDes,
} from "../services/desGobelet.js";

const JEUX = {
  blackjack: {
    emojis: tousLesEmojisCartes,
    svg: (e) => (e.dos ? buildDosSvg() : buildCarteSvg(e.rang, e.couleur)),
    configPath: CARTES_CONFIG_PATH,
    config: loadCartesConfig,
  },
  gobelet: {
    emojis: tousLesEmojisDes,
    svg: (e) => buildDeGobeletSvg(e.valeur),
    configPath: DES_GOBELET_CONFIG_PATH,
    config: loadDesGobeletConfig,
  },
};

const EMOJI_SIZE = 128;

const args = process.argv.slice(2);
const jeu = JEUX[args[0]];
if (!jeu) {
  console.error(`Jeu attendu en premier argument : ${Object.keys(JEUX).join(" ou ")}`);
  process.exit(1);
}
const dryRun = args.includes("--dry-run");
const remplacer = args.includes("--remplacer");
const argValue = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
};

// Police Inter du Blob (celle des images de jeux) ; sans elle, polices système.
let fontFiles = [];
try {
  fontFiles = await readGameFontPaths();
} catch (err) {
  console.warn(`Police Inter indisponible (${err.message}) : polices système.`);
}

function renderPng(emoji) {
  return new Resvg(jeu.svg(emoji), {
    fitTo: { mode: "width", value: EMOJI_SIZE },
    font: fontFiles.length
      ? { fontFiles, loadSystemFonts: true, defaultFontFamily: "Inter" }
      : { loadSystemFonts: true },
  })
    .render()
    .asPng();
}

const emojis = jeu.emojis();

if (dryRun) {
  const outDir = path.resolve(argValue("--out") ?? `temp/${args[0]}`);
  await fs.mkdir(outDir, { recursive: true });
  for (const emoji of emojis) {
    const file = path.join(outDir, `${emoji.nom}.png`);
    await fs.writeFile(file, renderPng(emoji));
  }
  console.log(`✓ ${emojis.length} PNG écrits dans ${outDir}`);
  process.exit(0);
}

const appId = process.env.DISCORD_APP_ID;
const token = process.env.DISCORD_TOKEN;
if (!appId || !token) {
  console.error("DISCORD_APP_ID et DISCORD_TOKEN doivent être définis (voir .env).");
  process.exit(1);
}

const API = `https://discord.com/api/v10/applications/${appId}/emojis`;
const headers = { Authorization: `Bot ${token}`, "Content-Type": "application/json" };

async function discord(url, init) {
  const res = await fetch(url, { headers, ...init });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`${init?.method ?? "GET"} ${url} → ${res.status} ${errText}`);
  }
  return res.status === 204 ? null : res.json();
}

const config = jeu.config();
config.emojis ??= {};
const existing = remplacer ? (await discord(API)).items ?? [] : [];

try {
  for (const emoji of emojis) {
    for (const old of existing.filter((e) => e.name === emoji.nom)) {
      await discord(`${API}/${old.id}`, { method: "DELETE" });
      console.log(`✗ ${emoji.nom} supprimé (id ${old.id})`);
    }
    const image = `data:image/png;base64,${renderPng(emoji).toString("base64")}`;
    const cree = await discord(API, { method: "POST", body: JSON.stringify({ name: emoji.nom, image }) });
    config.emojis[emoji.nom] = cree.id;
    console.log(`✓ ${emoji.nom} (id ${cree.id})`);
  }
} finally {
  // IDs déjà obtenus conservés même si un upload échoue en route.
  await fs.writeFile(jeu.configPath, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`\nIDs écrits dans ${jeu.configPath} : à committer pour le déploiement.`);
}
