import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import {
  MESSAGES,
  AMBIANCES,
  CHOIX,
  JOKER,
  slugRole,
  profilDepuisRoles,
  messagesPersonnels,
  choisirMessage,
  ouvrirBredele,
  lireBredeleDuJour,
  TAILLE_BOITE,
  rangTicket,
  resultatPioche,
  lireResteBoite,
  lireTicketsOr,
} from "./bredele.js";
import {
  messageBoite,
  messagePrediction,
  messageRegles,
  messageAnnonceTicketOr,
  transfererRoleBredeleOr,
} from "../discord/handlers/bredele.js";
import { buildTicketSvg, dateLongue } from "./bredeleImage.js";
import {
  ROLE_BREDELE_OR,
  ROLE_BREDELE_OR_ID,
  SALON_BREDELE_ID,
} from "../serveur.js";

const roleGagnant = ROLE_BREDELE_OR_ID
  ? `<@&${ROLE_BREDELE_OR_ID}>`
  : ROLE_BREDELE_OR;

// Générateur pseudo-aléatoire reproductible
function rngDe(graine) {
  let x = graine;
  return () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
}

const tousLesMessages = () => [
  ...Object.values(MESSAGES.generaux).flat(),
  ...Object.values(MESSAGES.signes).flat(),
  ...Object.values(MESSAGES.zones).flat(),
  ...Object.values(MESSAGES.departements).flat(),
];

test("données : 90 messages par ambiance, identifiants uniques, textes courts", () => {
  assert.deepEqual(AMBIANCES, [
    "chance",
    "amour",
    "avenir",
    "absurde",
    "boulot",
    "idees",
  ]);
  for (const a of AMBIANCES) assert.ok(MESSAGES.generaux[a].length >= 90, a);
  assert.equal(Object.keys(MESSAGES.signes).length, 12);
  assert.equal(Object.keys(MESSAGES.zones).length, 12);
  assert.equal(Object.keys(MESSAGES.departements).length, 11);
  const tous = tousLesMessages();
  assert.equal(
    new Set(tous.map((m) => m.id)).size,
    tous.length,
    "identifiants uniques",
  );
  for (const m of tous) {
    assert.ok(m.texte.length > 10 && m.texte.length < 300, m.id);
    assert.ok(!m.texte.includes("[M]"), m.id);
    assert.ok(
      !/\bune schnoke\b/i.test(m.texte),
      `${m.id} : schnoke est masculin`,
    );
  }
});

test("profil : rôles d'Alsace Commu reconnus malgré émojis, accents et majuscules", () => {
  assert.equal(slugRole("📍zone Strasbourg"), "zone-strasbourg");
  assert.equal(slugRole("🌍 Meurthe-Et-Moselle"), "meurthe-et-moselle");
  assert.equal(slugRole("👽 Venu d'ailleurs"), "venu-d-ailleurs");
  assert.deepEqual(
    profilDepuisRoles([
      "🍻 Majeur(e)",
      "♌lion",
      "📍zone Sélestat",
      "🥨 Bas-Rhin",
      "👥 Membre",
    ]),
    {
      majeur: true,
      signe: "lion",
      zone: "selestat",
      departement: "bas-rhin",
    },
  );
  assert.deepEqual(
    profilDepuisRoles(["🧒 Mineur(e)", "♓poisson", "👽 Venu d'ailleurs"]),
    {
      majeur: false,
      signe: "poisson",
      zone: null,
      departement: "venu-d-ailleurs",
    },
  );
  assert.deepEqual(profilDepuisRoles([]), {
    majeur: false,
    signe: null,
    zone: null,
    departement: null,
  });
});

test("âge : jamais de message réservé aux majeurs sans le rôle Majeur(e)", () => {
  const mineur = {
    majeur: false,
    signe: "lion",
    zone: "colmar",
    departement: "haut-rhin",
  };
  assert.ok(messagesPersonnels(mineur).every((m) => !m.majeur));
  assert.ok(
    messagesPersonnels({ ...mineur, majeur: true }).some((m) => m.majeur),
    "crémant du Haut-Rhin",
  );
  const rng = rngDe(3);
  for (let i = 0; i < 2000; i++)
    assert.ok(!choisirMessage(mineur, i % 3, { rng }).message.majeur);
});

test("tirage : 1er bredele chance, 2e amour (personnel une fois sur trois), 3e autre ambiance", () => {
  const profil = {
    majeur: true,
    signe: "lion",
    zone: "strasbourg",
    departement: "bas-rhin",
  };
  const rng = rngDe(7);
  const general = /^(chance|amour|avenir|absurde|boulot|idees)-/;
  for (const [choix, ambiance] of [
    [0, "chance"],
    [1, "amour"],
  ]) {
    let perso = 0;
    for (let i = 0; i < 3000; i++) {
      const { id } = choisirMessage(profil, choix, { rng }).message;
      if (!general.test(id)) perso++;
      else assert.ok(id.startsWith(`${ambiance}-`), id);
    }
    assert.ok(
      perso > 850 && perso < 1150,
      `${perso} messages personnels sur 3000 (bredele ${choix + 1})`,
    );
  }
  // 3e bredele : jamais personnel, jamais chance ni amour, les 3 autres ambiances
  const vues = new Set();
  for (let i = 0; i < 600; i++) {
    const { id } = choisirMessage(profil, 2, { rng }).message;
    assert.match(id, /^(avenir|absurde|boulot|idees)-/);
    vues.add(id.split("-")[0]);
  }
  assert.deepEqual([...vues].sort(), CHOIX[2].ambiances.slice().sort());
  // Sans rôle reconnu : toujours général
  for (let i = 0; i < 200; i++)
    assert.match(
      choisirMessage({ majeur: false }, i % 3, { rng }).message.id,
      /^(chance|amour|avenir|absurde|boulot|idees)-/,
    );
});

test("anti-répétition : ni déjà vu, ni sorti aujourd'hui ; lot épuisé = il recommence", () => {
  const profil = { majeur: false, signe: null, zone: null, departement: null };
  const rng = rngDe(11);
  const generaux = Object.values(MESSAGES.generaux).flat();
  // Dans chaque ambiance : la moitié déjà vue, un quart sorti aujourd'hui
  const vus = new Set(generaux.filter((_, i) => i % 2 === 0).map((m) => m.id));
  const sortis = new Set(
    generaux.filter((_, i) => i % 4 === 1).map((m) => m.id),
  );
  for (let i = 0; i < 500; i++) {
    const { message, oublier } = choisirMessage(profil, i % 3, {
      vus,
      sortis,
      rng,
    });
    assert.ok(!vus.has(message.id) && !sortis.has(message.id), message.id);
    assert.deepEqual(oublier, []);
  }
  // Tout vu : le lot tiré recommence (oublier = tout le lot), sans les sortis du jour
  const toutVu = new Set(generaux.map((m) => m.id));
  const { message, oublier } = choisirMessage(profil, 2, {
    vus: toutVu,
    sortis,
    rng,
  });
  assert.ok(oublier.length >= 85 && oublier.includes(message.id));
  assert.ok(!sortis.has(message.id));
});

test("repli joker : ambiance du bredele épuisée → joker ; personnels épuisés → ambiance ; tout vu → l'ambiance recommence", () => {
  const ids = (a) => MESSAGES.generaux[a].map((m) => m.id);
  const sansRole = { majeur: true, signe: null, zone: null, departement: null };
  const rng = rngDe(21);
  // Toute la chance vue : le 1er bredele pioche dans le joker, sans rien oublier
  const chanceVue = new Set(ids("chance"));
  for (let i = 0; i < 300; i++) {
    const { message, oublier } = choisirMessage(sansRole, 0, {
      vus: chanceVue,
      rng,
    });
    assert.ok(JOKER.includes(message.id.split("-")[0]), message.id);
    assert.deepEqual(oublier, []);
  }
  // Joker : seules les ambiances où le joueur a du neuf
  const jokerPresqueVu = new Set([
    ...ids("avenir"),
    ...ids("absurde"),
    ...ids("idees"),
  ]);
  for (let i = 0; i < 200; i++)
    assert.match(
      choisirMessage(sansRole, 2, { vus: jokerPresqueVu, rng }).message.id,
      /^boulot-/,
    );
  // Personnels tous vus : l'ambiance du bredele (amour), jamais un personnel
  const profil = {
    majeur: true,
    signe: "lion",
    zone: "colmar",
    departement: "haut-rhin",
  };
  const persoVus = new Set(messagesPersonnels(profil).map((m) => m.id));
  for (let i = 0; i < 300; i++)
    assert.match(
      choisirMessage(profil, 1, { vus: persoVus, rng }).message.id,
      /^amour-/,
    );
  // Chance et joker tout vus : la chance recommence
  const toutVu = new Set([...ids("chance"), ...JOKER.flatMap(ids)]);
  const { message, oublier } = choisirMessage(sansRole, 0, {
    vus: toutVu,
    rng,
  });
  assert.match(message.id, /^chance-/);
  assert.deepEqual(oublier.sort(), ids("chance").sort());
});

test("boîte : 3 bredele anonymes, boutons réservés au lanceur, aucune notification", () => {
  const boite = messageBoite("123");
  assert.deepEqual(boite.allowed_mentions, { parse: [] });
  const boutons = boite.components[0].components;
  assert.equal(boutons.length, 3);
  assert.ok(
    boutons.every(
      (b, k) =>
        b.custom_id === `bredele_choix:123:${k}` &&
        b.emoji.name === "🍪" &&
        !b.label,
    ),
  );
  // Bouton Règles sous les 3 bredele
  assert.equal(boite.components[1].components[0].custom_id, "bredele_regles");
  const prediction = messagePrediction("123", {
    texte: "Hopla !",
    choix: 1,
    reste: 399,
    ticketOr: false,
  });
  assert.equal(
    prediction.content,
    "## 🍪 Le bredele de <@123>\n> Hopla !\n-# Il reste 399 bredele dans la boîte.",
  );
  assert.equal(
    prediction.components[0].components[0].custom_id,
    "bredele_regles",
  );
});

test("Ticket d'Or : prédiction, annonce et règles avec les gagnants, sans notification", () => {
  const gagne = messagePrediction("123", {
    texte: "Hopla !",
    ticketOr: true,
    reste: TAILLE_BOITE,
  });
  assert.match(
    gagne.content,
    /^## 🎫 <@123> a trouvé le Ticket d'Or des Fortune Bredele !\n> Hopla !\n/,
  );
  assert.match(
    gagne.content,
    new RegExp(`de nouveau pleine : ${TAILLE_BOITE} bredele`),
  );
  assert.deepEqual(gagne.allowed_mentions, { parse: [] });

  const annonce = messageAnnonceTicketOr("123");
  assert.match(
    annonce.content,
    /^# 🎫 Ticket d'Or !\n<@123> a trouvé le Ticket d'Or/,
  );
  assert.ok(annonce.content.includes(`reçoit le rôle ${roleGagnant} !`));
  assert.deepEqual(annonce.allowed_mentions, { parse: [] });

  const vide = messageRegles(TAILLE_BOITE, []);
  assert.match(vide.content, /Aucun Ticket d'Or trouvé/);
  assert.ok(
    vide.content.includes(
      `garde le rôle ${roleGagnant} jusqu'au prochain Ticket d'Or`,
    ),
  );
  assert.ok(
    !/chance|amour|joker/i.test(vide.content),
    "le rôle des 3 bredele reste secret",
  );
  const tickets = Array.from({ length: 20 }, (_, k) => ({
    discordId: `j${k + 1}`,
    nom: "?",
    jour: `2027-01-${String(k + 1).padStart(2, "0")}`,
  }));
  const regles = messageRegles(42, tickets);
  assert.match(regles.content, /Il reste 42 bredele/);
  // Plus récent en premier, numéros d'origine, 15 au plus
  assert.match(
    regles.content,
    /🎫 Tickets d'Or\n20\. <@j20> \(20\/01\/2027\)\n19\. <@j19>/,
  );
  assert.ok(!regles.content.includes("<@j5>"));
  assert.deepEqual(regles.allowed_mentions, { parse: [] });
  assert.ok(regles.content.length <= 2000);
});

test("boîte : rang secret dans la boîte, Ticket d'Or au rang secret ou au dernier bredele", () => {
  for (const g of [1, 2, 3, 4, 5]) {
    const r = rangTicket(rngDe(g));
    assert.ok(Number.isInteger(r) && r >= 1 && r <= TAILLE_BOITE);
  }
  assert.equal(
    rangTicket(() => 0),
    1,
  );
  assert.equal(
    rangTicket(() => 0.9999),
    TAILLE_BOITE,
  );
  assert.deepEqual(resultatPioche(1, 250), {
    ticketOr: false,
    reste: TAILLE_BOITE - 1,
  });
  assert.deepEqual(resultatPioche(250, 250), {
    ticketOr: true,
    reste: TAILLE_BOITE,
  });
  assert.deepEqual(resultatPioche(TAILLE_BOITE, 250), {
    ticketOr: true,
    reste: TAILLE_BOITE,
  });
});

test("image du Ticket d'Or : nom échappé, date en toutes lettres, noms trop larges comprimés", () => {
  assert.equal(dateLongue("2027-01-12"), "12 janvier 2027");
  const svg = buildTicketSvg({
    nom: "Hans & <Greta>",
    numero: 3,
    jour: "2027-01-12",
  });
  assert.match(svg, /Hans &amp; &lt;Greta&gt;/);
  assert.match(svg, /Ticket n°3 · 12 janvier 2027/);
  assert.ok(!svg.includes("textLength"));
  assert.match(
    buildTicketSvg({ nom: "M".repeat(30), numero: 1, jour: "2027-01-12" }),
    /textLength/,
  );
});

if (Redis.isFake) {
  test("ouverture : une fois par jour, puis le même bredele ; illimité dans le salon de test (faux Redis)", async () => {
    const now = Date.UTC(2027, 0, 10, 12);
    const profil = {
      majeur: false,
      signe: "lion",
      zone: null,
      departement: null,
    };
    const premier = await ouvrirBredele("joueur-test", profil, 2, { now });
    assert.ok(premier.bredele && !premier.deja);
    assert.equal(premier.bredele.choix, 2);
    assert.deepEqual(
      await lireBredeleDuJour("joueur-test", { now }),
      premier.bredele,
    );
    const second = await ouvrirBredele("joueur-test", profil, 0, { now });
    assert.equal(second.deja, true);
    assert.deepEqual(second.bredele, premier.bredele);
    // Lendemain : nouveau bredele, jamais le même message
    const lendemain = await ouvrirBredele("joueur-test", profil, 0, {
      now: now + 24 * 3600 * 1000,
    });
    assert.ok(!lendemain.deja && lendemain.bredele.id !== premier.bredele.id);
    // Un autre joueur le même jour : pas le message du premier
    const autre = await ouvrirBredele("joueur-test-2", profil, 1, { now });
    assert.notEqual(autre.bredele.id, premier.bredele.id);
    // Salon de test : rien d'écrit, la boîte ne bouge pas
    const resteAvant = await lireResteBoite();
    const essai = await ouvrirBredele("joueur-test-3", profil, 0, {
      now,
      test: true,
    });
    assert.equal(essai.bredele.reste, resteAvant);
    assert.equal(essai.bredele.ticketOr, false);
    assert.equal(await lireBredeleDuJour("joueur-test-3", { now }), null);
    assert.equal(await lireResteBoite(), resteAvant);
  });

  test("Ticket d'Or : un seul par boîte, gagnant gardé, puis boîte pleine (faux Redis)", async () => {
    const now = Date.UTC(2027, 0, 12, 12);
    const profil = { majeur: true, signe: null, zone: null, departement: null };
    const rng = rngDe(7);
    const avant = (await lireTicketsOr()).length;
    // Boîte neuve, Ticket d'Or au 37e bredele
    const redis = new Redis({});
    await redis.set("bredele:boite:ouverts", "0");
    await redis.set("bredele:boite:ticket", "37");
    let reste = await lireResteBoite();
    let gagnant = null;
    for (let k = 0; k < TAILLE_BOITE && !gagnant; k++) {
      const { bredele } = await ouvrirBredele(`boite-${k}`, profil, k % 3, {
        now,
        rng,
        nom: `Joueur ${k}`,
      });
      if (bredele.ticketOr) gagnant = { k, bredele };
      else {
        // Un bredele de moins à chaque ouverture
        assert.equal(bredele.reste, reste - 1);
        reste = bredele.reste;
      }
    }
    assert.ok(gagnant, "Ticket d'Or trouvé avant la fin de la boîte");
    const { k, bredele } = gagnant;
    assert.equal(k, 36);
    assert.equal(bredele.reste, TAILLE_BOITE);
    assert.equal(bredele.numero, avant + 1);
    assert.equal(bredele.nom, `Joueur ${k}`);
    assert.equal(bredele.jour, "2027-01-12");
    // Gagnant précédent : l'avant-dernier de l'historique, ou personne
    const historique = await lireTicketsOr();
    assert.equal(
      bredele.precedent,
      historique.length > 1 ? historique.at(-2).discordId : null,
    );
    // Gardé pour la journée (double clic) et dans l'historique
    assert.deepEqual(await lireBredeleDuJour(`boite-${k}`, { now }), bredele);
    assert.deepEqual((await lireTicketsOr()).at(-1), {
      discordId: `boite-${k}`,
      nom: `Joueur ${k}`,
      jour: "2027-01-12",
    });
    assert.equal(await lireResteBoite(), TAILLE_BOITE);
    // Boîte suivante : on recommence à 399
    const suivant = await ouvrirBredele("boite-suivant", profil, 0, {
      now,
      rng,
    });
    assert.ok(
      suivant.bredele.ticketOr || suivant.bredele.reste === TAILLE_BOITE - 1,
    );
  });
}

if (Redis.isFake) {
  test("route et handler : boîte publique, refus privés, prédiction, une fois par jour (faux Redis, Discord simulé)", async () => {
    const { routeBredele } = await import("../discord/routes/bredele.js");
    const vraiFetch = globalThis.fetch;
    const appAvant = process.env.DISCORD_APP_ID;
    process.env.DISCORD_APP_ID = "app";
    const appels = [];
    globalThis.fetch = async (url, opts = {}) => {
      appels.push({
        url: String(url),
        method: opts.method ?? "GET",
        body: opts.body ? JSON.parse(opts.body) : null,
      });
      return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
    };
    const reponse = () => {
      const res = {
        envoye: null,
        status: () => res,
        json: (d) => ((res.envoye = d), res),
      };
      return res;
    };
    const attendre = () => new Promise((r) => setTimeout(r, 50));
    const membre = { user: { id: "joueur-route" }, roles: [] };
    // Boîte neuve, Ticket d'Or au dernier rang : pas d'annonce dans ce test
    const redis = new Redis({});
    await redis.set("bredele:boite:ouverts", "0");
    await redis.set("bredele:boite:ticket", String(TAILLE_BOITE));
    try {
      // /bredele : réponse différée publique, puis la boîte
      let res = reponse();
      await routeBredele(
        {
          type: 2,
          token: "t0",
          channel_id: "ailleurs",
          member: membre,
          data: { name: "bredele" },
        },
        res,
      );
      if (SALON_BREDELE_ID) {
        // Hors du salon permis : refus privé immédiat qui nomme le salon
        assert.equal(res.envoye.type, 4);
        assert.equal(res.envoye.data.flags, 64);
        assert.match(
          res.envoye.data.content,
          new RegExp(`<#${SALON_BREDELE_ID}>`),
        );
      }

      res = reponse();
      await routeBredele(
        {
          type: 2,
          token: "t1",
          channel_id: SALON_BREDELE_ID ?? "c",
          member: membre,
          data: { name: "bredele" },
        },
        res,
      );
      assert.deepEqual(res.envoye, { type: 5 });
      await attendre();
      const boite = appels.at(-1);
      assert.equal(boite.method, "PATCH");
      const bouton = boite.body.components[0].components[0];
      assert.match(bouton.custom_id, /^bredele_choix:joueur-route:\d$/);

      // Bouton cliqué par un autre : refus privé immédiat
      res = reponse();
      await routeBredele(
        {
          type: 3,
          token: "t2",
          member: { user: { id: "intrus" } },
          data: { custom_id: bouton.custom_id },
        },
        res,
      );
      assert.equal(res.envoye.type, 4);
      assert.equal(res.envoye.data.flags, 64);
      assert.match(
        res.envoye.data.content,
        /Cette boîte est à <@joueur-route>/,
      );

      // Le lanceur choisit : la prédiction remplace la boîte
      res = reponse();
      await routeBredele(
        {
          type: 3,
          token: "t2",
          member: membre,
          data: { custom_id: bouton.custom_id },
        },
        res,
      );
      assert.deepEqual(res.envoye, { type: 6 });
      await attendre();
      const prediction = appels.at(-1);
      assert.equal(prediction.method, "PATCH");
      assert.match(
        prediction.body.content,
        /^## 🍪 Le bredele de <@joueur-route>\n> .+\n-# Il reste 399 bredele dans la boîte\.$/,
      );
      assert.equal(
        prediction.body.components[0].components[0].custom_id,
        "bredele_regles",
      );

      // Règles : ouvertes à tous, en éphémère, avec les gagnants
      res = reponse();
      await routeBredele(
        {
          type: 3,
          token: "t4",
          member: { user: { id: "intrus" } },
          data: { custom_id: "bredele_regles" },
        },
        res,
      );
      assert.deepEqual(res.envoye, { type: 5, data: { flags: 64 } });
      await attendre();
      const regles = appels.at(-1);
      assert.equal(regles.method, "PATCH");
      assert.match(regles.body.content, /^## 📖 Fortune Bredele\n/);
      assert.match(regles.body.content, /## 🎫 Tickets d'Or/);

      // Deuxième /bredele le même jour : réponse publique supprimée, refus privé
      res = reponse();
      await routeBredele(
        {
          type: 2,
          token: "t3",
          channel_id: SALON_BREDELE_ID ?? "c",
          member: membre,
          data: { name: "bredele" },
        },
        res,
      );
      await attendre();
      const [suppression, refus] = appels.slice(-2);
      assert.equal(suppression.method, "DELETE");
      assert.equal(refus.method, "POST");
      assert.equal(refus.body.flags, 64);
      assert.match(refus.body.content, /déjà ouvert ton bredele/);
    } finally {
      globalThis.fetch = vraiFetch;
      if (appAvant === undefined) delete process.env.DISCORD_APP_ID;
      else process.env.DISCORD_APP_ID = appAvant;
    }
  });
}

test("rôle du Ticket d'Or : retiré au gagnant précédent, donné au nouveau, échec sans blocage", async () => {
  if (!ROLE_BREDELE_OR_ID) return;
  const vraiFetch = globalThis.fetch;
  const tokenAvant = process.env.DISCORD_TOKEN;
  process.env.DISCORD_TOKEN = "jeton";
  const appels = [];
  let statut = 204;
  globalThis.fetch = async (url, opts = {}) => {
    appels.push({ url: String(url), method: opts.method });
    return new Response(statut === 204 ? null : "{}", { status: statut });
  };
  const erreurAvant = console.error;
  console.error = () => {};
  try {
    const role = (id) =>
      `https://discord.com/api/v10/guilds/g/members/${id}/roles/${ROLE_BREDELE_OR_ID}`;
    await transfererRoleBredeleOr("g", "222222222222222222", "111111111111111111");
    assert.deepEqual(appels, [
      { url: role("111111111111111111"), method: "DELETE" },
      { url: role("222222222222222222"), method: "PUT" },
    ]);
    // Premier ticket, ou même gagnant : rien à retirer
    appels.length = 0;
    await transfererRoleBredeleOr("g", "222222222222222222", null);
    await transfererRoleBredeleOr("g", "222222222222222222", "222222222222222222");
    assert.deepEqual(
      appels.map((a) => a.method),
      ["PUT", "PUT"],
    );
    // Droits manquants : loggé, jamais d'exception
    statut = 403;
    await transfererRoleBredeleOr("g", "222222222222222222", "111111111111111111");
  } finally {
    globalThis.fetch = vraiFetch;
    console.error = erreurAvant;
    if (tokenAvant === undefined) delete process.env.DISCORD_TOKEN;
    else process.env.DISCORD_TOKEN = tokenAvant;
  }
});
